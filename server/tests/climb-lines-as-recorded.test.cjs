// What stairs and ladders say as they are climbed, and when and where the climb lands, from rsprox captures (docs/climbing.md,
// "What a climb says" and "Animation and timing"). Each climb here is a recorded one: the tile it began on, the option, the landing and the line.
// Run after `yarn build`: node --test tests/climb-lines-as-recorded.test.cjs
"use strict";
const assert = require("node:assert/strict");
const { test } = require("node:test");
const { scenario } = require("./helpers/scenario.cjs");

const SPAM = 105, GAME = 0;
const UP = 828, DOWN = 827;
const LINE = /climb|stairs|ladder/i;

/** Clicks a loc's option from `from`; what the client is sent until the player has stood still a while. */
async function climb(t, { from, id, at, op = 1 }) {
  const s = await scenario(t, { at: from });
  const sender = s.player.getPacketSender();
  const lines = [], animations = [];
  let tick = 0, landed = null, arrived = null;
  const { sendMessage, sendTypedMessage } = sender;
  sender.sendMessage = function (text) { lines.push([GAME, text, tick]); return sendMessage.apply(this, arguments); };
  sender.sendTypedMessage = function (type, text) { lines.push([type, text, tick]); return sendTypedMessage.apply(this, arguments); };
  const { performAnimation } = s.player;
  s.player.performAnimation = function (animation) { animations.push([animation.getId(), tick]); return performAnimation.apply(this, arguments); };
  const where = () => { const l = s.player.getLocation(); return [l.getX(), l.getY(), l.getZ()]; };
  const step = async () => {
    tick += 1;
    const [x, y, z] = where();
    await s.ticks();
    const now = where();
    if (landed !== null || String(now) === String([x, y, z])) return;
    // A step is two tiles at most; anything else is the climb.
    if (now[2] === z && Math.abs(now[0] - x) <= 2 && Math.abs(now[1] - y) <= 2) arrived = tick;
    else landed = tick;
  };
  await s.run(`return sdk.client.write.interactLoc(${at[0]}, ${at[1]}, ${id}, ${op})`, { maxTicks: 1 });
  while (tick < 12) await step();
  return { s, where, step, lines: () => lines.filter(([, text]) => LINE.test(text)), animations, landed: () => landed, arrived: () => arrived };
}

/** [from, loc id, its tile, option, landing] */
const LIBRARY_UP = [
  [[2581, 6201, 0], 35387, [2580, 6202], 1, [2581, 6201, 1]], // 1001293 tick 6010
  [[2580, 6201, 0], 35387, [2580, 6202], 1, [2580, 6201, 1]], // 6423
  [[2624, 6152, 0], 35387, [2625, 6152], 1, [2624, 6152, 1]], // 7028
  [[2582, 6138, 0], 35387, [2583, 6136], 1, [2582, 6138, 1]], // 7115
  [[2680, 6143, 1], 35387, [2681, 6143], 1, [2680, 6143, 2]], // 7275
  [[2582, 6122, 0], 35387, [2583, 6122], 1, [2582, 6122, 1]], // 1001294 tick 2174
  [[2672, 6107, 1], 35387, [2673, 6107], 1, [2672, 6107, 2]], // 2320
  [[2664, 6167, 0], 35387, [2661, 6165], 1, [2664, 6167, 1]], // 3172
  [[2666, 6167, 1], 35387, [2667, 6165], 1, [2670, 6164, 2]], // 3413, slanted
  [[2581, 6201, 1], 35389, [2580, 6202], 2, [2581, 6201, 2]], // 1001293 tick 6023
  [[2582, 6138, 1], 35389, [2583, 6136], 2, [2582, 6138, 2]], // 7127
  [[2582, 6122, 1], 35389, [2583, 6122], 2, [2582, 6122, 2]], // 1001294 tick 2179
];
const LIBRARY_DOWN = [
  [[2624, 6154, 1], 35388, [2625, 6152], 1, [2624, 6154, 0]], // 1001293 tick 5669
  [[2582, 6201, 2], 35388, [2580, 6202], 1, [2582, 6201, 1]], // 6107
  [[2582, 6138, 2], 35388, [2583, 6136], 1, [2582, 6138, 1]], // 7150
  [[2680, 6145, 2], 35388, [2681, 6143], 1, [2680, 6145, 1]], // 7362
  [[2582, 6124, 2], 35388, [2583, 6122], 1, [2582, 6124, 1]], // 1001294 tick 2228
  [[2672, 6109, 2], 35388, [2673, 6107], 1, [2672, 6109, 1]], // 2608
  [[2638, 6167, 1], 35388, [2639, 6165], 1, [2638, 6167, 0]], // 2998
  [[2632, 6167, 2], 35388, [2633, 6165], 1, [2636, 6166, 1]], // 3638, slanted
  [[2582, 6201, 1], 35389, [2580, 6202], 3, [2582, 6201, 0]], // 1001293 tick 5966
  [[2582, 6124, 1], 35389, [2583, 6122], 3, [2582, 6124, 0]], // 7077
];

test("the Grand Library's stairs say which way they took the player, on the spam channel, and land where recorded", async (t) => {
  for (const [climbs, line] of [[LIBRARY_UP, "You climb up a level."], [LIBRARY_DOWN, "You climb down a level."]]) {
    for (const [from, id, at, op, to] of climbs) {
      const f = await climb(t, { from, id, at, op });
      const name = `${id} op ${op} from ${from}`;
      assert.deepEqual(f.where(), to, name);
      assert.deepEqual(f.lines(), [[SPAM, line, f.landed()]], `${name}: once, as the player lands`);
      assert.deepEqual(f.animations, [], `${name}: stairs are walked`);
    }
  }
});

test("a plain Climb in the middle of the library's flight asks, and says the way that was chosen", async (t) => {
  for (const [option, z, line] of [[0, 2, "You climb up a level."], [1, 0, "You climb down a level."]]) {
    const f = await climb(t, { from: [2581, 6201, 1], id: 35389, at: [2580, 6202], op: 1 });
    assert.deepEqual([f.where(), f.lines()], [[2581, 6201, 1], []], "nothing before the answer");
    await f.s.run(`return sdk.client.write.clickDialog(${option})`, { maxTicks: 1 });
    for (let i = 0; i < 4; i++) await f.step();
    assert.deepEqual(f.where(), [2581, 6201, z]);
    assert.deepEqual(f.lines(), [[SPAM, line, f.landed()]]);
  }
});

// How a climb goes: the animation, and the ticks from it to the landing. Without one, `after` a walk the landing is that
// many ticks past the arrival; the usual ladder starts its animation 2 ticks past it.
const climbing = (animation, landAfter = 1) => ({ animation, landAfter });
const AT_ONCE = { animation: null };

const LADDERS = [
  // Rum Deal's brewery (rsprox 3031, 3034, local 1002279): the way down plays 828 as well.
  [[2138, 5105, 0], 10167, [2139, 5105], [2138, 5105, 1], GAME, "You climb up the ladder.", climbing(UP)],
  [[2162, 5092, 1], 10167, [2163, 5092], [2162, 5092, 2], GAME, "You climb up the ladder.", climbing(UP)],
  [[2138, 5105, 1], 10168, [2139, 5105], [2138, 5105, 0], GAME, "You climb down the ladder.", climbing(UP)],
  [[2162, 5092, 2], 10168, [2163, 5092], [2162, 5092, 1], GAME, "You climb down the ladder.", climbing(UP)],
  // The Temple of Light (2009861, local 1003244).
  [[1898, 4667, 1], 9978, [1898, 4668], [1898, 4666, 2], GAME, "You climb up the ladder.", climbing(UP)],
  [[1898, 4666, 2], 9979, [1898, 4667], [1898, 4667, 1], GAME, "You climb down the ladder.", climbing(DOWN)],
  // Ape Atoll's bamboo ladders land 2 ticks after the animation (local 1003132, 2003534, 2010214; the dungeon's way out
  // local 1002449).
  [[2793, 2773, 0], 4772, [2794, 2773], [2793, 2773, 1], GAME, "You climb up the ladder.", climbing(UP, 2)],
  [[2806, 2785, 1], 4778, [2805, 2785], [2806, 2785, 0], GAME, "You climb down the ladder.", climbing(DOWN, 2)],
  [[2764, 2703, 0], 4780, [2763, 2703], [2764, 9103, 0], GAME, "You climb down the ladder.", climbing(DOWN, 2)],
  [[2764, 9103, 0], 4781, [2763, 9103], [2764, 2703, 0], GAME, "You climb up the ladder.", climbing(UP, 2)],
  // Melzar's Maze (local 1003023; 1003051), under the player's own tile. Live's line has no full stop, and
  // the player lands at once, without an animation (1003023 tick 3543, 1003068 tick 4118).
  [[2932, 3241, 0], 2605, [2932, 3240], [2932, 9641, 0], GAME, "You climb down the ladder", AT_ONCE],
  [[2933, 3240, 0], 2605, [2932, 3240], [2933, 9640, 0], GAME, "You climb down the ladder", AT_ONCE],
  // Port Sarim's trapdoor: no animation in any of its 124 climbs (362, 678, 2283).
  [[3009, 3150, 0], 1738, [3008, 3150], [3009, 9550, 0], SPAM, "You climb down through the trapdoor.", AT_ONCE],
  // Fossil Island's tall ladders (2010484, local 1000230).
  [[3728, 3831, 0], 30938, [3729, 3831], [3730, 3831, 1], SPAM, "You climb up the ladder.", climbing(UP)],
  [[3730, 3831, 1], 30939, [3729, 3831], [3728, 3831, 0], SPAM, "You climb down the ladder.", climbing(DOWN)],
  [[3747, 3831, 0], 30940, [3746, 3831], [3745, 3831, 1], SPAM, "You climb up the ladder.", climbing(UP)],
  [[3745, 3831, 1], 30941, [3746, 3831], [3747, 3831, 0], SPAM, "You climb down the ladder.", climbing(DOWN)],
];

test("the ladders and the trapdoor live has a line for send it once, as the player lands", async (t) => {
  for (const [from, id, at, to, channel, line, { animation, landAfter }] of LADDERS) {
    const f = await climb(t, { from, id, at });
    const name = `${id} from ${from}`;
    assert.deepEqual(f.where(), to, name);
    assert.deepEqual(f.lines(), [[channel, line, f.landed()]], name);
    if (animation === null) {
      assert.deepEqual([f.animations, f.landed()], [[], 1], `${name}: at once`);
    } else {
      assert.deepEqual(f.animations, [[animation, f.landed() - landAfter]], name);
    }
  }
});

// Walked climbs: [from, loc id, its tile, landing, ticks from the arrival to the animation (null: none), to the landing].
const WALKED = [
  [[2938, 3240, 0], 2605, [2932, 3240], [2933, 9640, 0], null, 1], // local 1003051 tick 12048
  [[3006, 3152, 0], 1738, [3008, 3150], [3009, 9550, 0], null, 1], // 2010213
  [[2771, 9100, 0], 4781, [2763, 9103], [2764, 2703, 0], 2, 4], // local 1002449 tick 2145
  [[2764, 2706, 0], 4780, [2763, 2703], [2764, 9103, 0], 2, 4], // 2010214
  [[2136, 5103, 1], 10168, [2139, 5105], [2138, 5105, 0], 2, 3], // as 3031 tick 2792 and 11 more
];

test("after a walk, the climb starts and lands as many ticks past the arrival as live", async (t) => {
  for (const [from, id, at, to, start, land] of WALKED) {
    const f = await climb(t, { from, id, at });
    const name = `${id} from ${from}`;
    assert.deepEqual(f.where(), to, name);
    assert.notEqual(f.arrived(), null, `${name}: walked`);
    assert.deepEqual(f.animations.map(([, tick]) => tick - f.arrived()), start === null ? [] : [start], name);
    assert.equal(f.landed() - f.arrived(), land, name);
  }
});

test("a ladder without a recorded line stays silent", async (t) => {
  const f = await climb(t, { from: [3209, 9617, 0], id: 17385, at: [3209, 9616] }); // Lumbridge castle's cellar
  assert.equal(f.where()[1] < 6400, true, `climbed out: ${f.where()}`);
  assert.deepEqual(f.lines(), []);
});
