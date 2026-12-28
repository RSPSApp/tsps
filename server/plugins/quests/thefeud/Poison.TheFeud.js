/**
 * Traitorous Ali's poison: the snake charmer's kit, catching a snake with it, and the drink outside the Asp & Snake
 * (recording 243/930113, revision 243: t3760-3813, t4100-4146, t4487-4492). The camel dung is UgthankiDung's.
 */
const { ownsAnywhere } = require("../OwnedItems.Quests");
const { STAGE } = require("./State.TheFeud");
const S = require("./Script.TheFeud");

const { npcSays, playerSays, statement, box, pick } = S;

const RATCATCHERS_CHARMER_STAGE = 19; // Ratcatchers' STAGE_STORY_HEARD: its own coin on the same bowl
const TABLE_TILE = Object.freeze({ x: 3356, y: 2957 });
const CHARMED_TICKS = 10; // t4106 to t4116
const CAUGHT_TICKS = 13; // t4119
/** From the step up to a snake that won't have it to the box (rsprox.com 32902c15, t32121 to 32123; 9a73aee7, t1786 to 1788). */
const REFUSED_TICKS = 2;
const SNAKE_RESPAWN_TICKS = 30; // t4119 to t4149
const POISONED_TICKS = 4; // t4488 to t4492
/** The Wiki's chart (from Jagex): by Agility level, 100/230 out of 256. */
const CHARM_CHART = [100, 230];

module.exports = function createPoison(api, ids, state, script, scenes, stay) {
  const { core } = api;
  const { ITEM, LOC, NPC, SEQ, SOUND, SPOTANIM, JINGLE } = ids;
  let random = Math.random;
  /** Snakes somebody is playing to. */
  const charmed = new Set();
  /** Players whose poison is being poured, its vial not empty yet. */
  const pouring = new Set();

  const carries = (player, id) => player.getInventory().getAmount(id) > 0;
  const owns = (player, id) => ownsAnywhere(api, player, id);
  const free = (player) => player.getInventory().getFreeSlots();
  const sound = (player, id) => player.getPacketSender().sendSound(id, 1, 0);
  const animate = (actor, id) => actor.performAnimation(new core.Animation(id));

  // ------------------------------------------------------------------------------------------ The snake charmer

  const GO = "Wow, a snake charmer! Can I have a go? Can I have a go? Please?";
  function charmer(event) {
    return script.play(event, [playerSays(GO),
      statement("The snake charmer is focusing intently on his music and doesn't seem to notice you.")]);
  }

  function kit(player) {
    const flute = owns(player, ITEM.SNAKE_CHARM);
    const basket = owns(player, ITEM.BASKET) || owns(player, ITEM.BASKET_FULL);
    if (flute && basket) return [npcSays("I'm not stopping you! You have your own snake charming flute.")];
    if (free(player) < (flute || basket ? 1 : 2)) {
      return [npcSays("If it means that you'll leave me alone, I will happily give you my snake charming super starter kit, complete with flute and basket. But you're clearly over burdened as it is.")];
    }
    if (!flute) player.getInventory().adds(ITEM.SNAKE_CHARM, 1); // the flute first (rsprox.com 32902c15, t32076)
    if (!basket) player.getInventory().adds(ITEM.BASKET, 1);
    if (flute) return [npcSays("Ah, I see you've lost your basket. Here you are, now leave me alone! You're ruining the show.")];
    if (basket) return [npcSays("Ah, I see you've lost your snake charming flute. Here you go, now leave me alone! You're distracting my punters... er, I mean, crowd.")];
    return [
      npcSays("If you're that desperate to try, have my patented snake charming starter kit. It comes with a special snake charming flute and a basket to keep your charmed snakes in. Now, leave me alone!"),
      statement("The snake charmer gives you a snake charming flute and a basket."),
    ];
  }

  function coinOnBowl(event) {
    const { player, objectId } = event;
    if (objectId !== LOC.MONEY_POT) return false;
    const ratcatchers = { player, key: "ratcatchers", stage: 0 };
    api.emitCustomEvent("quest:get-stage", ratcatchers);
    if (ratcatchers.stage === RATCATCHERS_CHARMER_STAGE) return false;
    event.handled = true;
    if (!carries(player, ITEM.COINS)) return;
    player.getInventory().deleteNumber(ITEM.COINS, 1);
    const npc = [...api.getWorld().getNpcs()].find((other) => other?.getId?.() === NPC.SNAKE_CHARMER) ?? null;
    script.play({ player, npc, npcId: npc?.getContentId?.(player) ?? NPC.SNAKE_CHARMER }, [
      statement("The snake charmer snaps out of his trance and directs his full attention to you."), playerSays(GO), pick(kit)]);
  }

  // -------------------------------------------------------------------------------------------- The snakes

  function fluteOnSnake(event) {
    const { player, itemId } = event;
    const npc = event.npc ?? event.target;
    if (itemId !== ITEM.SNAKE_CHARM || !npc || !NPC.SNAKES.has(npc.getId())) return false;
    event.handled = true;
    if (charmed.has(npc) || npc.getHitpoints() <= 0) return;
    if (carries(player, ITEM.BASKET) && !charms(player)) return refused(player, npc);
    charmed.add(npc);
    player.getMovementQueue().reset();
    player.setPositionToFace(npc.getLocation());
    npc.getCombat().reset();
    npc.getMovementQueue().reset();
    npc.getMovementQueue().setBlockMovement(true);
    npc.setPositionToFace(player.getLocation());
    animate(player, SEQ.CHARM);
    npc.performGraphic(new core.Graphic(SPOTANIM.CHARM, 0, 1));
    animate(npc, SEQ.SNAKE_CHARMED);
    player.getPacketSender().sendJingle(JINGLE.CHARM);
    const there = stay.act(player);
    // On the snake, not the player: it is let go whatever becomes of its charmer.
    core.TaskManager.submit(new core.CountdownTask(npc, CHARMED_TICKS, () => endCharm(player, npc, there)));
  }

  const open = (player, from, to) => core.RegionManager.canMove(from.getX(), from.getY(), to.getX(), to.getY(), to.getZ(), 1, 1, player.getPrivateArea());

  /** Up to the tile south of it, and then the box; the snake is held but never notices (rsprox.com 32902c15, t32120-32123, t32176, t32231). */
  function refused(player, npc) {
    const at = player.getLocation(), snake = npc.getLocation();
    const south = new core.Location(snake.getX(), snake.getY() - 1, snake.getZ());
    const steps = Math.max(Math.abs(south.getX() - at.getX()), Math.abs(south.getY() - at.getY()));
    const walks = steps > 0 && open(player, snake, south) && open(player, at, south);
    const goal = walks ? south : at.clone();
    charmed.add(npc);
    npc.getMovementQueue().reset();
    npc.getMovementQueue().setBlockMovement(true);
    player.getMovementQueue().reset();
    player.setPositionToFace(snake);
    const there = stay.act(player); // a step already asked for is the player's own way out
    const arrived = stay.act(player, { tile: goal });
    if (walks) core.TaskManager.submit(new core.CountdownTask(npc, 1, () => { if (there()) player.getMovementQueue().reset().addSteps(south); }));
    core.TaskManager.submit(new core.CountdownTask(npc, (walks ? steps : 1) + REFUSED_TICKS, () => {
      release(npc);
      if (!npc.isRegistered() || !arrived()) return;
      player.setPositionToFace(npc.getLocation());
      script.alone(player, npc.getId(), [statement("Your snake charming skills are insufficient to pacify the creature.")]);
    }));
  }

  function release(npc) {
    charmed.delete(npc);
    npc.getMovementQueue().setBlockMovement(false);
  }

  /** Its charmer has gone, or is busy with something else: the snake is itself again. */
  function leave(npc) {
    release(npc);
    if (npc.isRegistered()) animate(npc, -1);
  }

  function charms(player) {
    const [low, high] = CHARM_CHART;
    const level = player.getSkillManager().getCurrentLevel(core.Skill.AGILITY);
    return random() * 256 < 1 + Math.floor((low * (99 - level) + high * (level - 1)) / 98 + 0.5);
  }

  function endCharm(player, npc, there) {
    if (!npc.isRegistered() || !there()) return leave(npc);
    if (!carries(player, ITEM.BASKET)) return escape(player, npc, "You have nowhere to put the snake.");
    animate(npc, SEQ.SNAKE_CAUGHT);
    const walks = open(player, player.getLocation(), npc.getLocation());
    if (walks) player.getMovementQueue().reset().addSteps(npc.getLocation()); // onto its tile (rsprox.com 32902c15, t32319; 286705da, t735)
    const over = stay.act(player, { tile: walks ? npc.getLocation() : player.getLocation() });
    core.TaskManager.submit(new core.CountdownTask(npc, CAUGHT_TICKS - CHARMED_TICKS, () => {
      release(npc);
      const inventory = player.getInventory(), slot = inventory.getSlotForItemId(ITEM.BASKET);
      if (!npc.isRegistered() || !over() || slot < 0) return leave(npc);
      animate(player, SEQ.SCOOP);
      inventory.setItem(slot, new core.Item(ITEM.BASKET_FULL, 1)).refreshItems(); // in its slot (rsprox.com 32902c15, t32322; 286705da, t738)
      script.alone(player, npc.getId(), [statement("You successfully charm and capture the snake!")]);
      api.removeNpc(npc);
      core.TaskManager.submit(new core.NPCRespawnTask(npc, SNAKE_RESPAWN_TICKS));
    }));
  }

  function escape(player, npc, text) {
    release(npc);
    animate(npc, -1);
    player.sendMessage(text);
    sound(player, SOUND.SNAKE_HISS);
    npc.getCombat().attack(player);
  }

  // ---------------------------------------------------------------------------------------------- The drink

  const xOf = (location) => location.x ?? location.getX();
  const yOf = (location) => location.y ?? location.getY();
  function isBeerTable(event) {
    const location = event.location ?? event.object?.getLocation?.();
    return event.objectId === LOC.BEER_TABLE && location && xOf(location) === TABLE_TILE.x && yOf(location) === TABLE_TILE.y;
  }

  function itemOnTable(event) {
    const { player, itemId, object } = event;
    if (!isBeerTable(event)) return false;
    const stage = state.getStage(player);
    if (stage >= STAGE.POISONED) {
      event.handled = true;
      return void script.alone(player, NPC.OPERATOR,
        [playerSays("I've poisoned the drink. I'd better leave it alone now in case someone notices.")]);
    }
    if (itemId === ITEM.RED_HOT_SAUCE) {
      event.handled = true;
      return void script.alone(player, NPC.OPERATOR, [playerSays("You know what? This is childish. I'm not doing it.")]); // the Wiki, Red hot sauce
    }
    if (itemId !== ITEM.POISON || stage !== STAGE.POISON_MADE) return false;
    event.handled = true;
    const packets = player.getPacketSender();
    animate(player, SEQ.POUR_POISON);
    packets.sendObjectAnimation(object, new core.Animation(SEQ.TABLE_POURING));
    sound(player, SOUND.POUR_POISON);
    state.advance(player, STAGE.POISON_MADE, STAGE.POISONED);
    const there = stay.act(player, { reach: 3, boxes: false });
    pouring.add(player);
    scenes.later(player, POISONED_TICKS, () => {
      emptied(player); // the beer has it, wherever they are now
      if (!there()) return;
      player.sendMessage("You poison the drink.");
      packets.sendObjectAnimation(object, new core.Animation(SEQ.TABLE_POURED));
    });
  }

  /** The poison is in the beer from the first tick on (the stage says so): its vial is empty, if they still have it. */
  function emptied(player) {
    if (!pouring.delete(player)) return;
    const inventory = player.getInventory(), slot = inventory.getSlotForItemId(ITEM.POISON);
    if (slot >= 0) inventory.setItem(slot, new core.Item(ITEM.VIAL, 1)).refreshItems();
  }

  /** Dropped while it is poured (ours): only the vial is left, and stays in the pack. */
  function dropPoison(event) {
    if (event.itemId !== ITEM.POISON || !pouring.has(event.player)) return;
    event.handled = true;
    emptied(event.player);
  }

  function takeBeer(event) {
    if (!isBeerTable(event)) return false;
    event.handled = true;
    event.player.sendMessage("I'm not going to rob a stranger's beer, I don't want their germs!"); // t4499
  }

  function register() {
    api.onItemDropPolicy(dropPoison);
    api.onPlayerLogout(({ player }) => emptied(player)); // before the save
  }

  return { register, charmer, coinOnBowl, fluteOnSnake, itemOnTable, takeBeer, _test: { setRandom: (fn) => { random = fn ?? Math.random; } } };
};
