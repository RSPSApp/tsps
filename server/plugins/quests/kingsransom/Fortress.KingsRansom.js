/**
 * King's Ransom: under the Black Knights' Fortress (recording local 1003265, ticks 3560-3712): the wall that only opens
 * for a Black Knight's armour, the cellar ladder, and the King's return to flesh.
 */
const { STAGE } = require("./State.KingsRansom");
const { says, playerSays } = require("./Script.KingsRansom");
const { BASEMENT, within } = require("./Talk.KingsRansom");
const { questDefenceWaived } = require("../QuestRuntime");

const SCENE = "kings-ransom-arthur";
/** bksecretdoor (2341) is pushed from this row on the way out, and from the row south of it on the way in. */
const WALL_Y = 3517;
const COPY = { sourceChunk: [232, 528], size: [3, 4] };
const BOUNDS = [[1856, 1879, 4224, 4255, 0]];
const ARRIVE = [1863, 4235, 0];
const STATUE = { x: 1867, y: 4233 };
const OUT = [1867, 4234, 0];
const SECRET_ROOM = [3016, 3518, 0];
const REVEAL = { seq: 6921, spell: 1724, jingle: 271 };
const STATUE_IDS = new Set([25942, 25943]);
const VIEW = [[1867, 4237, 325], [1867, 4232, 275], { rate: 232, rate2: 100 }];
const GUARD_REACH = 8;

module.exports = function createFortress(api, state, script, Scenes, blackArmour) {
  const { Equipment, ItemIdentifiers: I, Location, NpcIdentifiers: N, ObjectIdentifiers: O, World } = api.core;
  const GRANITE = [I.GRANITE_500G_, I.GRANITE_2KG_, I.GRANITE_5KG_, I.GRANITE_500G__2, I.GRANITE_2KG__2, I.GRANITE_5KG__2];
  const say = (player, ...steps) => script.alone(player, N.KING_ARTHUR, steps);
  const carries = (player, id) => player.getInventory().getAmount(id) > 0;
  const wearsRingOfStone = (player) => player.getEquipment().getItems().some((item) => item?.getId?.() === I.RING_OF_STONE);
  /** Where quests need no Defence, a black wizard hat and priest gown pass for the armour (Wiki, Deadman Mode, 27 August 2025). */
  const ROBES = [[Equipment.HEAD_SLOT, I.WIZARD_HAT], [Equipment.BODY_SLOT, I.PRIEST_GOWN], [Equipment.LEG_SLOT, I.PRIEST_GOWN_3]];
  const blackRobes = (player) => questDefenceWaived(api, player)
    && ROBES.every(([slot, id]) => player.getEquipment().get(slot)?.getId?.() === id);
  const granite = (player) => GRANITE.find((id) => carries(player, id)) ?? null;

  /**
   * "black-knights-fortress:push-wall" { player, handled }: a King's Ransom player goes behind the wall as a Black Knight
   * or not at all. The knight standing by calls out, or a guard when he is dead (Wiki transcript).
   */
  function pushWall(request) {
    const { player } = request;
    const stage = state.stage(player);
    if (player.getLocation().getY() >= WALL_Y) return; // the way out is anybody's
    if (request.handled || stage < STAGE.CROMPERTY || stage >= STAGE.ARTHUR_FREED || blackArmour(player) || blackRobes(player)) return;
    request.handled = true;
    const knight = World.getNpcsNear(player.getLocation(), GUARD_REACH, player.getPrivateArea())
      .find((npc) => npc.getId() === N.BLACK_KNIGHT_4 && npc.getHitpoints() > 0);
    if (knight) {
      knight.forceChat("Die intruder!");
      knight.getCombat().attack(player);
    } else script.alone(player, N.GUARD, [says("Guard", N.FORTRESS_GUARD_2, "Hey, what are you doing? You can't go in there.")]);
  }

  function ladder(request) {
    const { player, objectId } = request;
    if (objectId === O.LADDER_333) {
      request.handled = true;
      Scenes.animate(player, 828);
      Scenes.later(player, 1, () => player.moveTo(new Location(...SECRET_ROOM)));
      return true;
    }
    // The cellar is only empty once the King walked out in his disguise.
    if (objectId !== O.LADDER_332 || !state.disguised(player) || state.stage(player) !== STAGE.ARTHUR_FREED) return false;
    request.handled = true;
    say(player, playerSays("I should go meet King Arthur at Camelot. He should have escaped by now."));
    return true;
  }

  function free(player) {
    const stage = state.stage(player);
    if (stage < STAGE.CROMPERTY || stage >= STAGE.ARTHUR_FREED) return false;
    if (Scenes.held(player)) return true;
    const stone = granite(player);
    const ring = wearsRingOfStone(player) || carries(player, I.RING_OF_STONE); // Wiki, Ring of stone: it stands in for the granite and is kept
    if (!carries(player, I.ANIMATE_ROCK_SCROLL) || !carries(player, I.HOLY_GRAIL) || (stone === null && !ring)) {
      say(player, playerSays("I don't have everything necessary to cast the spell."));
      return true;
    }
    Scenes.hold(player);
    Scenes.later(player, 3, () => Scenes.fade(player, true));
    Scenes.later(player, 5, () => reveal(player, ring ? null : stone));
    return true;
  }

  function reveal(player, stone) {
    if (!Scenes.alive(player)) return;
    const inventory = player.getInventory();
    if (!carries(player, I.ANIMATE_ROCK_SCROLL) || !carries(player, I.HOLY_GRAIL) || (stone !== null && !carries(player, stone))) {
      Scenes.closeFade(player);
      Scenes.release(player);
      return;
    }
    const scene = Scenes.open(player, SCENE, BOUNDS, { canTeleport: false, npcAggression: false, allowSummonPet: false, barsFollowers: true },
      { instance: COPY, at: ARRIVE, exit: OUT });
    Scenes.controls(player, true, true);
    for (const id of [I.ANIMATE_ROCK_SCROLL, I.HOLY_GRAIL, ...(stone === null ? [] : [stone])]) inventory.deleteNumber(id, 1);
    // Paid for: a logout from here on finds the King freed.
    state.advance(player, STAGE.ARTHUR_FREED);
    Scenes.later(scene, 1, () => { Scenes.camera(player, ...VIEW); Scenes.fade(player, false); });
    Scenes.later(scene, 2, () => Scenes.sound(player, REVEAL.spell));
    Scenes.later(scene, 3, () => {
      const king = Scenes.actor(scene, N.KING_ARTHUR_2, [STATUE.x, STATUE.y, 0], [STATUE.x, STATUE.y + 1]);
      Scenes.animate(king, REVEAL.seq);
      player.getPacketSender().sendJingle(REVEAL.jingle);
    });
    Scenes.later(scene, 23, () => Scenes.fade(player, true));
    Scenes.later(player, 25, () => {
      Scenes.end(player, false);
      player.moveTo(new Location(...OUT));
    });
    Scenes.later(player, 26, () => { Scenes.fade(player, false); Scenes.release(player); });
  }

  function object(event, option) {
    if (!STATUE_IDS.has(event.objectId) || !within(event.location, BASEMENT) || option !== "Free") return false;
    return free(event.player);
  }

  function useOnStatue(event) {
    if (!STATUE_IDS.has(event.objectId) || event.itemId !== I.ANIMATE_ROCK_SCROLL || !free(event.player)) return false;
    event.handled = true;
    return true;
  }

  return { object, useOnStatue, ladder, pushWall };
};
