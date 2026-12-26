/**
 * Hooknosed Jack's warehouse: the upper floor as the player's own copy, its four rat holes, and the King Rat.
 *
 * Sources: the user's revision 243 recordings (local 1003249 ticks 3419-3526 and 4015-4262, 1003250 ticks 4669-4760 and
 * 5131-5352).
 *
 * - **Upstairs:** live rebuilds the floor as an instance while the job is on: seven rats and Pox hunting them until Jack
 *   hears of it, and the King Rat alone behind the broken wall while he lives.
 * - **Holes:** the player's reach and "You place..." at once, "You hear the scuttling..." after 2 ticks, and the hole
 *   counted with the player's line after 5.
 * - **The fight:** the rat strikes first and then every 4 ticks, the cat 2 ticks after it. The two fights had the rat
 *   miss a cat 44 times in 63 and the cat miss the rat 38 times in 61. Ours, from that: a blow lands as the Rat Pits'
 *   accuracy does (attack against defence) and then rolls 0 to its maximum. The levels are the Wiki's (King rat; Cat,
 *   Combat stats, after Mod Ash). Food heals the cat before the next blow. The rat got one hitpoint
 *   back in one fight; ours: one every 100 ticks, for both.
 * - **Its end:** killed, "The rat is dead!" 2 ticks later and the cat back 3 after that. A cat told to be careful flees
 *   on its last hitpoint and one told not to hold back dies (Transcript:Ratcatchers; Wiki, Ratcatchers); the player can
 *   withdraw by the ladder or with Call follower (Wiki). Not recorded, so ours: their timing, taken from the win's.
 */
const { died } = require("../../world/Landing");
const { STAGE, ATTRIBUTE, VARBIT } = require("./State.Ratcatchers");

const LADDER = { up: 11794, down: 11795, foot: [3267, 3379, 0], head: [3269, 3379, 1] };
const FLOOR = [[3262, 3275, 3374, 3388, 1]];
const SOURCE_CHUNK = [402, 416];
const HOLES = [10346, 10347, 10348, 10349]; // ratcatchers_rathole1..4
const ALL_HOLES = (1 << HOLES.length) - 1;
const WALL_HOLE = 10320; // vc_blank_walldecor
const NPC = Object.freeze({ RAT: 4594, POX: 4575, KING: 4595 });
const RATS = [[3270, 3379], [3270, 3377], [3267, 3377], [3265, 3376], [3272, 3382], [3272, 3379], [3273, 3384]];
const POX_TILE = [3271, 3378, 1];
const KING_TILE = [3270, 3382, 1];
const KING_ARENA = [3270, 3380, 1];
const CAT_TILE = [3270, 3381, 1];

const SOUND = Object.freeze({ putDown: 2739, catHiss: 335, ratHiss: 708, catAttack: 333, catHit: 336, purr: 340, poison: 1223 });
const TRACK_NOBLE_RODENT = 485;
const JINGLE_KING_DEAD = 123;

const KING = { hitpoints: 10, attack: 4, defence: 1, maxHit: 1 };
const CATS = {
  kitten: { hitpoints: 4, attack: 1, defence: 0, maxHit: 1 },
  cat: { hitpoints: 6, attack: 4, defence: 0, maxHit: 1 },
  overgrown: { hitpoints: 10, attack: 3, defence: 0, maxHit: 1 },
  lazy: { hitpoints: 14, attack: 6, defence: 2, maxHit: 1 },
  wily: { hitpoints: 12, attack: 12, defence: 2, maxHit: 2 },
};
const statsOf = (stage) => CATS[stage === "hellkitten" ? "kitten" : stage === "hellcat" ? "cat" : String(stage).replace("_hellcat", "")];
const ROUND_TICKS = 4;
const REGENERATION_TICKS = 100;

const PLACE = "You place the poisoned cheese near the rat hole.";
const SCUTTLE = "You hear the scuttling of little animal feet, followed quickly by the sounds of something devouring the cheese.";
const FIGHT = "hooknosed-jack-fighting-the-king-rat-using-the-cat-on-the-hole-in-wall";
const DEAD = "The rat is dead!";
const FED = "You drop some supplies through the broken wall to help your cat.";

/** How often a blow gets through: the game's accuracy roll for these levels. */
function accuracy(attack, defence) {
  return attack < defence ? attack / (2 * defence + 2) : 1 - (defence + 2) / (2 * attack + 2);
}

/** One blow: 0 when it misses, otherwise 0 to the attacker's maximum. */
function blow(attacker, defender, random = Math.random) {
  if (random() >= accuracy(attacker.attack, defender.defence)) return 0;
  return Math.floor(random() * (attacker.maxHit + 1));
}

module.exports = function attachWarehouse(api, { state, talk, cats, Scenes }) {
  const { Animation, CacheDefinitions, Item, ItemIdentifiers, Location, NpcIdentifiers } = api.core;
  const JACK = NpcIdentifiers.HOOKNOSED_JACK, KING_ID = NpcIdentifiers.KING_RAT;
  /** player -> the fight under way */
  const fights = new Map();
  const busy = new WeakSet();

  const seq = (name, delay = 0) => new Animation(CacheDefinitions.getSeqId(name), delay);
  const sound = (player, id, delay = 0) => player.getPacketSender().sendSoundEffect(id, 1, delay);
  const upstairs = (player) => Scenes.get(player)?.name === "warehouse";

  // ---- upstairs ----

  function climbUp(player) {
    const stage = state.stage(player);
    const hunting = stage === STAGE.JACK_TASK || stage === STAGE.HOLES_POISONED;
    if (!hunting && stage !== STAGE.JACK_TOLD) return false;
    const scene = Scenes.open(player, "warehouse", FLOOR, { canTeleport: () => null, canAttack: () => false, beforeEnd: withdraw },
      { instance: { sourceChunk: SOURCE_CHUNK }, at: LADDER.head, exit: LADDER.foot });
    if (hunting) {
      for (const [x, y] of RATS) Scenes.actor(scene, NPC.RAT, [x, y, 1], null, { wanderRadius: 2 });
      Scenes.actor(scene, NPC.POX, POX_TILE, null, { wanderRadius: 3 });
    } else scene.king = Scenes.actor(scene, NPC.KING, KING_TILE, null, { wanderRadius: 2 });
    return true;
  }

  function climb(request) {
    const { player, object, objectId } = request;
    const at = object?.getLocation?.();
    if (!at || !player) return;
    if (objectId === LADDER.up && at.getX() === LADDER.foot[0] + 1 && at.getY() === LADDER.foot[1]) request.handled = climbUp(player);
    if (objectId !== LADDER.down || !upstairs(player)) return;
    request.handled = true;
    player.performAnimation(seq("human_pickupfloor"));
    Scenes.later(player, 1, () => {
      if (died(player) || !upstairs(player)) return;
      Scenes.end(player, false);
      player.moveTo(new Location(...LADDER.foot));
    });
  }

  // ---- the rat holes ----

  function poisonCheese(event) {
    const { player } = event;
    if (!player) return;
    event.handled = true;
    const slot = event.usedItemId === ItemIdentifiers.CHEESE ? event.usedItemSlot : event.usedWithItemSlot;
    const inventory = player.getInventory();
    if (inventory.getItems()[slot]?.getId() !== ItemIdentifiers.CHEESE) return;
    inventory.setItem(slot, new Item(ItemIdentifiers.POISONED_CHEESE, 1)).refreshItems();
    player.sendMessage("You pour a tiny drop of rat poison on the cheese.");
    sound(player, SOUND.poison);
  }

  function useOnHole(event) {
    const { player, itemId, objectId } = event;
    const index = HOLES.indexOf(objectId);
    const stage = state.stage(player);
    if (index < 0 || stage < STAGE.JACK_TASK) return;
    event.handled = true;
    if (busy.has(player)) return;
    const poisoned = ((state.holes(player) >> index) & 1) === 1 || stage > STAGE.JACK_TASK;
    if (poisoned) return talk.talk(player, JACK, "hooknosed-jack-using-any-item-on-the-poisoned-rat-holes");
    if (itemId === ItemIdentifiers.CHEESE) {
      return talk.talk(player, JACK, "hooknosed-jack-before-poisoning-the-rat-holes-putting-unpoisoned-cheese-in-the-rat-hole");
    }
    if (itemId !== ItemIdentifiers.POISONED_CHEESE) {
      return talk.talk(player, JACK, "hooknosed-jack-before-poisoning-the-rat-holes-putting-anything-but-cheese-in-the-rat-hole");
    }
    const inventory = player.getInventory();
    if (inventory.getItems()[event.itemSlot]?.getId() !== itemId) return;
    busy.add(player);
    inventory.deleteAtSlot(event.itemSlot, 1);
    player.performAnimation(seq("human_pickupfloor"));
    player.sendMessage(PLACE);
    // Saved with the cheese it cost; the client hears of it with the player's line.
    player.setAttribute(ATTRIBUTE.HOLES, state.holes(player) | (1 << index));
    Scenes.later(player, 2, () => player.sendMessage(SCUTTLE));
    Scenes.later(player, 5, () => {
      busy.delete(player);
      if (state.stage(player) !== STAGE.JACK_TASK) return;
      const mask = state.holes(player);
      state.syncTask(player);
      const last = mask === ALL_HOLES;
      if (last) state.setStage(player, STAGE.HOLES_POISONED);
      talk.speak(player, JACK, "hooknosed-jack-poisoning-the-rat-holes", last ? "Hmm, that should" : "Well that's one");
    });
  }

  // ---- the King Rat ----

  function challenge(player, itemId) {
    const [warning, menu] = talk.variant(FIGHT);
    const [yes, no] = menu.options;
    state.varbit(player, VARBIT.WITHDRAW, 1);
    const orders = yes.steps.find((step) => step.type === "choice");
    const [hiss, spit] = yes.steps.filter((step) => step.type === "line");
    const order = (option, careful) => ({ ...option, steps: [
      talk.run((who) => { if (!careful) state.varbit(who, VARBIT.WITHDRAW, 0); }),
      option.steps[0],
      talk.run((who) => begin(who, careful)),
      hiss, spit,
      talk.run(cheer),
    ] });
    talk.play(player, KING_ID, [warning, { ...menu, options: [
      { ...yes, steps: [
        talk.run((who) => sendIn(who, itemId)),
        ...yes.steps.slice(0, 2),
        { ...orders, options: [order(orders.options[0], true), order(orders.options[1], false)] },
      ] },
      no,
    ] }]);
  }

  /** The cat squeezes through: it leaves the backpack and waits by the rat. A conversation dropped here takes it back out. */
  function sendIn(player, itemId) {
    const scene = Scenes.get(player);
    const carried = cats.cats(player).find((cat) => cat.itemId === itemId);
    if (!scene?.king?.isRegistered?.() || !carried || fights.has(player)) return;
    player.getInventory().deleteNumber(itemId, 1);
    player.setAttribute(ATTRIBUTE.FIGHTING_CAT, itemId);
    const stats = statsOf(carried.stage);
    const cat = Scenes.actor(scene, carried.npcId, CAT_TILE);
    scene.king.setScriptedMovement(true);
    scene.king.getMovementQueue().reset();
    const fight = { scene, cat, king: scene.king, itemId, stats, catHp: stats.hitpoints, kingHp: KING.hitpoints, tick: 0, careful: true, on: false };
    fights.set(player, fight);
    cat.forceChat(cats.mew(carried.stage));
    sound(player, SOUND.putDown);
    Scenes.later(scene, 1, () => waitForOrders(player, fight));
  }

  function waitForOrders(player, fight) {
    if (fights.get(player) !== fight || fight.on) return;
    if (!Scenes.chatOpen(player)) return comeBack(player, fight);
    Scenes.later(fight.scene, 1, () => waitForOrders(player, fight));
  }

  /** "Go get him, kitty!": the hisses through the wall, then the first blow 3 ticks on. */
  function begin(player, careful) {
    const fight = fights.get(player);
    if (!fight || fight.on) return;
    Object.assign(fight, { careful, on: true });
    fight.king.telejump(Scenes.tileFor(player, KING_ARENA));
    fight.king.setMobileInteraction(fight.cat);
    fight.cat.setMobileInteraction(fight.king);
    api.emitCustomEvent("music:unlock-track", { player, trackId: TRACK_NOBLE_RODENT });
    player.getPacketSender().sendSong(TRACK_NOBLE_RODENT);
    sound(player, SOUND.catHiss);
    sound(player, SOUND.ratHiss, 10);
    Scenes.later(fight.scene, 1, () => startAnyway(player, fight));
  }

  function cheer(player) {
    const fight = fights.get(player);
    if (!fight?.on || fight.started) return;
    player.forceChat("Go get him, kitty!");
    Scenes.later(fight.scene, 3, () => round(player, fight));
  }

  /** Walking off from the hisses does not hold the fight up. */
  function startAnyway(player, fight) {
    if (fights.get(player) !== fight || fight.started) return;
    if (Scenes.chatOpen(player)) return Scenes.later(fight.scene, 1, () => startAnyway(player, fight));
    Scenes.later(fight.scene, 4, () => round(player, fight));
  }

  function strike(victim, damage, health, splat) {
    victim.showHitsplat(damage, damage > 0 ? splat.hit : splat.miss, health);
  }
  // The recorded splats: the cat's blows are the player's own, the rat's someone else's.
  const ON_KING = { hit: { mine: 16, others: 17 }, miss: { mine: 12, others: 13 } };
  const ON_CAT = { hit: { mine: 17, others: 17 }, miss: { mine: 13, others: 13 } };

  function round(player, fight) {
    if (fights.get(player) !== fight || fight.started) return;
    fight.started = true;
    const step = () => {
      if (fights.get(player) !== fight) return;
      const beat = fight.tick++ % ROUND_TICKS;
      if (beat === 0) {
        fight.king.performAnimation(seq("mouse_attack"));
        fight.cat.performAnimation(seq("cat_block"));
      } else if (beat === 1) {
        const damage = Math.min(fight.catHp, blow(KING, fight.stats));
        fight.catHp -= damage;
        strike(fight.cat, damage, { current: fight.catHp, max: fight.stats.hitpoints }, ON_CAT);
        sound(player, SOUND.catHit);
        if (fight.careful && fight.catHp === 1) return over(player, fight, "fled");
        if (fight.catHp <= 0) return over(player, fight, "died");
      } else if (beat === 2) {
        fight.cat.performAnimation(seq("cat_attack"));
        fight.king.performAnimation(seq("mouse_defend"));
        sound(player, SOUND.catAttack);
      } else {
        const damage = Math.min(fight.kingHp, blow(fight.stats, KING));
        fight.kingHp -= damage;
        strike(fight.king, damage, { current: fight.kingHp, max: KING.hitpoints }, ON_KING);
        if (fight.kingHp <= 0) return over(player, fight, "won");
      }
      if (fight.tick % REGENERATION_TICKS === 0) {
        fight.catHp = Math.min(fight.stats.hitpoints, fight.catHp + 1);
        fight.kingHp = Math.min(KING.hitpoints, fight.kingHp + 1);
      }
      Scenes.later(fight.scene, 1, step);
    };
    step();
  }

  function over(player, fight, outcome) {
    fight.outcome = outcome;
    fight.finished = true;
    if (outcome === "won") {
      fight.king.performAnimation(seq("mouse_death"));
      Scenes.later(fight.scene, 2, () => {
        Scenes.removeActor(fight.scene, fight.king);
        fight.scene.king = null;
        state.advance(player, STAGE.JACK_TOLD, STAGE.KING_RAT_KILLED);
        player.sendMessage(DEAD);
        player.getPacketSender().sendJingle(JINGLE_KING_DEAD, 9333);
        sound(player, SOUND.purr);
        talk.speak(player, fight.cat.getId(), "hooknosed-jack-fighting-the-king-rat-after-defeating-the-king-rat", "Come here");
      });
      Scenes.later(fight.scene, 5, () => comeBack(player, fight));
      return;
    }
    if (outcome === "died") {
      Scenes.later(fight.scene, 2, () => {
        fights.delete(player);
        player.setAttribute(ATTRIBUTE.FIGHTING_CAT, 0);
        Scenes.removeActor(fight.scene, fight.cat);
        calm(fight);
        api.emitCustomEvent("pets:cat-lost", { player, itemId: fight.itemId });
        talk.talk(player, KING_ID, "hooknosed-jack-fighting-the-king-rat-if-your-cat-dies-to-the-king-rat");
      });
      return;
    }
    Scenes.later(fight.scene, 2, () => {
      comeBack(player, fight);
      talk.talk(player, KING_ID, "hooknosed-jack-fighting-the-king-rat-if-your-cat-reaches-1-health-during-the-fight-after-telling-it-to-be-careful");
    });
  }

  function calm({ king }) {
    if (!king?.isRegistered?.()) return;
    king.setMobileInteraction(null);
    king.setScriptedMovement(false);
  }

  /** The cat back at the player's heels; one that finds another pet there goes into the backpack. */
  function comeBack(player, fight, { logout = false } = {}) {
    if (fights.get(player) !== fight) return;
    fights.delete(player);
    Scenes.removeActor(fight.scene, fight.cat);
    calm(fight);
    giveBack(player, logout);
  }

  function giveBack(player, logout = false) {
    const itemId = Number(player.getAttribute(ATTRIBUTE.FIGHTING_CAT)) || 0;
    if (!itemId) return;
    player.setAttribute(ATTRIBUTE.FIGHTING_CAT, 0);
    if (!logout) {
      const before = cats.follower(player);
      const request = { player, itemId, summoned: false, following: false, pet: null };
      api.emitCustomEvent("pets:summon", request);
      if (request.pet && request.pet !== before) request.pet.forceChat(cats.mew(cats.cats(player).find((cat) => cat.npc)?.stage));
      // At the player's heels, or in the backpack or on the floor when another pet is there: either way it is back.
      if (request.summoned) return;
    }
    player.getInventory().forceAdd(player, new Item(itemId, 1));
  }

  /** Leaving the floor however it happens; a logout keeps the cat in `FIGHTING_CAT` for the next login. */
  function withdraw(player) {
    const fight = fights.get(player);
    if (!fight) return;
    // A cat already killed is not called back by leaving before the box says so.
    if (fight.outcome === "died") {
      fights.delete(player);
      player.setAttribute(ATTRIBUTE.FIGHTING_CAT, 0);
      api.emitCustomEvent("pets:cat-lost", { player, itemId: fight.itemId });
      return;
    }
    if (fight.outcome === "won") state.advance(player, STAGE.JACK_TOLD, STAGE.KING_RAT_KILLED);
    fights.delete(player);
    // Asked once the tick's work is done: a player logging out is still registered here.
    queueMicrotask(() => { if (player.isRegistered?.() !== false) giveBack(player); });
  }

  function feed(player, itemId, slot) {
    const fight = fights.get(player);
    const request = { itemId, food: false };
    api.emitCustomEvent("pets:is-cat-food", request);
    const milk = itemId === ItemIdentifiers.BUCKET_OF_MILK;
    const bottomless = itemId === ItemIdentifiers.BOTTOMLESS_MILK_BUCKET;
    if (!fight?.started || fight.finished || (!request.food && !milk && !bottomless)) return false;
    if (bottomless) {
      const use = { player, type: ItemIdentifiers.BUCKET_OF_MILK, spent: false };
      api.emitCustomEvent("bottomless-milk:spend", use);
      if (!use.spent) return false;
    } else player.getInventory().deleteNumber(itemId, 1);
    if (milk) player.getInventory().adds(ItemIdentifiers.BUCKET, 1);
    player.sendMessage(FED);
    // 75de82ea56fc48e0b32bb926a1108aaa t4225-4226: the cat answers now, already healed for the next hit.
    // Waiting a tick lets the queued strike kill the cat or make it flee first.
    fight.catHp = fight.stats.hitpoints;
    fight.cat.forceChat("Meoow!");
    Scenes.later(fight.scene, 1, () => {
      if (fights.get(player) !== fight || fight.finished) return;
      sound(player, SOUND.purr);
    });
    return true;
  }

  function useOnWall(event) {
    const { player, itemId, objectId } = event;
    if (objectId !== WALL_HOLE) return;
    const stage = state.stage(player);
    if (fights.has(player)) { event.handled = feed(player, itemId); return; }
    if (stage !== STAGE.JACK_TOLD || !upstairs(player)) return;
    if (!cats.cats(player).some((cat) => cat.itemId === itemId)) return;
    event.handled = true;
    challenge(player, itemId);
  }

  function callBack(request) {
    const fight = fights.get(request.player);
    if (!fight || fight.finished) return;
    request.handled = true;
    comeBack(request.player, fight);
  }

  function eatCheese(event) {
    event.handled = true;
    talk.talk(event.player, JACK, "hooknosed-jack-before-poisoning-the-rat-holes-attempting-to-eat-poisoned-cheese");
  }

  api.onCustomEvent("ladders:climb", climb);
  api.onCustomEvent("follower:call", callBack);
  api.onPlayerLogin(({ player }) => {
    giveBack(player);
    if (state.holes(player) === ALL_HOLES) state.advance(player, STAGE.JACK_TASK, STAGE.HOLES_POISONED);
  });
  api.onItemOnObject((event) => { useOnHole(event); if (!event.handled) useOnWall(event); });
  api.onItemOnItem("Rat poison", "Cheese", poisonCheese);
  api.onItemAction("Poisoned cheese", { Eat: eatCheese });
  return { climbUp, fighter: (player) => fights.get(player)?.cat ?? null };
};
Object.assign(module.exports, { accuracy, blow, KING, CATS, HOLES, WALL_HOLE });
