"use strict";
// A goal nobody can get to (behind a bank counter, on Tutorial Island) is proven closed off from its own side, instead of by searching
// everything on the player's: that search ran to its 600 000 tile bound, about 2 s of the bots' shared planning time each, and answered
// only "search-limit", so nothing remembered it and it was asked again (live 2026-12-23, 120 bots: 82% of all planning time in 32
// failing searches, and every bot waited about 65 s for its route).
const test = require("node:test");
const assert = require("node:assert/strict");
const { goalSealed, key } = require("../plugins/agent/mcp/TravelRoutes.AgentMcp");

const LOC = 0x100, BLOCK_WALK = 0x200000;
const FROM = { x: 0, y: 0, z: 0 }, TO = { x: 100, y: 100, z: 0 };
/** Open ground with a closed ring of blocked tiles round TO, but for what `at` says of a tile. */
const ringed = (at = {}) => (x, y) => at[`${x},${y}`] ?? (Math.max(Math.abs(x - TO.x), Math.abs(y - TO.y)) === 4 ? BLOCK_WALK : 0);
const ask = (options) => {
  const rows = options.rows ?? [];
  const search = goalSealed({ from: FROM, to: TO, goalReach: 1, getFlag: ringed(), doorAt: () => null, usable: () => true,
    transportsAt: (x, y, z) => rows.filter((r) => key(...r.from) === key(x, y, z)), arrivalsAt: (x, y, z) => rows.filter((r) => key(...r.to) === key(x, y, z)), ...options });
  for (;;) { const next = search.next(); if (next.done) return next.value; }
};

test("a goal with a closed ring round it is sealed; open ground is not", () => {
  assert.equal(ask({}), true);
  assert.equal(ask({ getFlag: () => 0, maxTiles: 5000 }), false, "its bound reached: not known");
  assert.equal(ask({ getFlag: ringed({ "104,100": 0 }), maxTiles: 5000 }), false, "a gap in the ring");
});

test("the player inside the ring with it is a way", () => {
  assert.equal(ask({ from: { x: 98, y: 97, z: 0 } }), false);
});

test("a door in the ring is a way, for one who may open it", () => {
  const getFlag = ringed({ "104,100": LOC });
  const doorAt = (x, y) => (x === 104 && y === 100 ? { type: "map-door", menu: "Open Door", id: 1, object: { x, y, z: 0 } } : null);
  assert.equal(ask({ getFlag, doorAt, maxTiles: 5000 }), false);
  assert.equal(ask({ getFlag, doorAt, usable: (t) => t.type !== "map-door" }), true);
});

test("a transport into the ring is a way, for one who may take it, and only if its own start can be reached", () => {
  const ladder = { type: "transport", menu: "Climb-down Ladder", from: [300, 300, 0], to: [100, 102, 0], id: 2 };
  assert.equal(ask({ rows: [ladder], maxTiles: 5000 }), false);
  assert.equal(ask({ rows: [ladder], usable: () => false }), true);
  const shut = (x, y) => (Math.max(Math.abs(x - 300), Math.abs(y - 300)) === 1 ? BLOCK_WALK : ringed()(x, y));
  assert.equal(ask({ rows: [ladder], getFlag: shut }), true, "the ladder's top is closed off too");
});

test("a transport that starts on a blocked loc (a trapdoor opened first) is taken from the tiles beside it", () => {
  const trapdoor = { type: "transport", menu: "Open Trapdoor", from: [300, 300, 0], to: [100, 102, 0], id: 3 };
  assert.equal(ask({ rows: [trapdoor], getFlag: ringed({ "300,300": LOC }), maxTiles: 5000 }), false);
});

test("planTravel proves a banker's tile and Tutorial Island closed off", async (t) => {
  const { scenario } = require("./helpers/scenario.cjs");
  const bot = await scenario(t, { at: [3239, 3154, 0] });
  const queries = bot.sdk.client.queries;
  for (const goal of [[3267, 3166, 0], [3122, 3124, 0]]) {
    const answer = queries.planTravel(...goal);
    assert.deepEqual(answer, { result: "no-route" }, `${goal}: proven, not "search-limit"`);
  }
  // The banker is reached from his counter, by a walk that may end two tiles away.
  assert.equal(queries.planTravel(3267, 3166, 0, { reach: 2 }).result, "planned");
});

test("a spot at sea is proven out of reach by the map of areas, and the next player is answered from what the first one's search covered", async (t) => {
  const { scenario } = require("./helpers/scenario.cjs");
  const Travel = require("../plugins/player-sdk/client/navigation/Travel.PlayerSdk");
  const bot = await scenario(t, { at: [3270, 3166, 0] });
  const other = await scenario(t, { at: [3222, 3218, 0] });
  // As actions.planRoute plans, but at once; the coarse map's areas are built by the first.
  const plan = ({ sdk }, goal, reach) => { const started = Date.now(); const answer = Travel.drive(sdk[Travel.PLANNING](...goal, { reach, slice: 2000 })); return { answer, ms: Date.now() - started }; };
  for (const [goal, reach] of [[[3097, 3192, 0], 3]]) {
    assert.deepEqual(plan(bot, goal, reach).answer, { result: "no-route" }, `${goal}: proven`);
    const again = plan(other, goal, reach);
    assert.deepEqual(again.answer, { result: "no-route" });
    assert.ok(again.ms < 100, `${goal} asked by another player elsewhere took ${again.ms} ms`);
  }
  // The way asks for a quest or a level (a guild's door, a hideout in Morytania): what is missing is named, not "search-limit", and the
  // same player asking again is answered from memory.
  for (const goal of [[3030, 9746, 0], [3598, 9613, 0]]) {
    const first = plan(other, goal, 2);
    assert.equal(first.answer.result, "needs-requirements", JSON.stringify(first.answer).slice(0, 300));
    assert.ok(first.answer.needs.length > 0, String(goal));
    const again = plan(other, goal, 2);
    assert.deepEqual(again.answer, first.answer);
    assert.ok(again.ms < 100, `${goal} asked again took ${again.ms} ms`);
  }
});
