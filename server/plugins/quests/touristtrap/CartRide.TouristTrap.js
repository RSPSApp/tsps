"use strict";

const ObstacleRunner = require("../../skills/agility/ObstacleRunner.Agility");
const { createQuestScenes } = require("../QuestScenes");

/**
 * The player's ride in the mine cart, along the track in a private copy of the mine.
 *
 * Recorded there (rsprox 243/923978 ticks 6267-6304, the same in 243/923641, 243/970705 and 243/970707) and back
 * (243/923978 ticks 6483-6520), counted from the jump: black, the copy at 2 with both carts gone from it, the minimap off
 * at 4, the player's look changed at 6, the screen back at 7, two squares every other tick from 8 to 34, black again, and out
 * at 37. The recordings don't say what the look changes to: the empty cart of the quest's own scenes, as both of the map's are gone.
 */
const CART_NPC_ID = 4676; // tourtrap_qip_minecart_empty
const CART_LOC_ID = 2684; // touristtrap_minecart
const JUMP_ANIMATION = 5049; // tourtrap_qip_cart_success
const CART_SOUND = 3214; // tt_cart_loop
/** The mine round the track: four chunks each way from (3296, 9408). */
const MINE_COPY = { sourceChunk: [412, 1176], size: 4 };
const MINE_BOUNDS = [[3296, 3327, 9408, 9439, 0]];
/** From the west cart to the east one, each a move of the ride. */
const TRACK = [
  [3303, 9417], [3305, 9417], [3307, 9417], [3309, 9417], [3311, 9417], [3313, 9417], [3315, 9417], [3317, 9417],
  [3318, 9418], [3318, 9420], [3318, 9422], [3318, 9424], [3318, 9426], [3318, 9428], [3318, 9430],
];
/** The slaves in the copy (243/923978 ticks 6269-6300: the two at the east end walk up to four squares away). */
const SLAVES = [[4673, 3309, 9422], [4673, 3306, 9424], [4672, 3306, 9412], [4631, 3322, 9426], [4632, 3320, 9432]];

function createCartRide(api) {
  const { MapObjects, ObjectManager } = api.core;
  const Scenes = createQuestScenes(api, {
    recoveryAttribute: "the-tourist-trap:cart-landing",
    ownHold: true,
    onEnd: (player) => player.setNpcTransformationId(-1),
  });

  function board(player, start, landing) {
    const scene = Scenes.open(player, "mine cart", MINE_BOUNDS, {}, { instance: MINE_COPY, at: [...start, 0], exit: landing });
    for (const [x, y] of [TRACK[0], TRACK.at(-1)]) {
      const cart = MapObjects.get(CART_LOC_ID, Scenes.tileFor(player, [x, y, 0]), scene.area);
      if (cart) ObjectManager.deregister(cart, true);
    }
    for (const [id, x, y] of SLAVES) Scenes.actor(scene, id, [x, y, 0], null, { wanderRadius: 4 });
  }

  /** `landing` is the real tile it ends on, `text` the box there. A logout on the way lands the player too. */
  function ride(player, landing, text) {
    const track = landing[0] > TRACK[0][0] ? TRACK : [...TRACK].reverse();
    /** A move's tile lies in the copy, so it is only worked out once the player is there. */
    const move = (tile) => ({
      get walk() {
        const at = Scenes.tileFor(player, [...tile, 0]);
        return [[at.getX(), at.getY()]];
      },
      tilesPerTick: 2, traversalType: 1, arrive: true,
    });
    const moves = track.slice(1).flatMap((tile, i) => i === 0 ? [move(tile)] : [{ wait: 2 }, move(tile)]);
    ObstacleRunner.run({ player }, [
      { anim: JUMP_ANIMATION, delay: 25 }, { fade: "out" }, { wait: 2 },
      { run: () => board(player, track[0], landing) }, { wait: 2 },
      { run: () => Scenes.controls(player, true) }, { wait: 2 },
      { run: () => player.setNpcTransformationId(CART_NPC_ID) }, { wait: 1 },
      { run: () => Scenes.face(player, track[1]) }, { fade: "in" }, { wait: 1 },
      { sound: CART_SOUND, loops: 21, delay: 30 }, ...moves, { fade: "out" }, { wait: 3 },
      { run: () => Scenes.end(player, false) },
      { tele: landing }, { msg: { mesbox: text } }, { fade: "in" }, { wait: 2 },
    ]); // no busy varbit: no recorded ride changes it
  }

  return { ride };
}

module.exports = { createCartRide };
