"use strict";
process.env.SCENARIO_CLOCK = "machine"; // it measures how long the search itself takes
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

// Review #10803: each of these has a transport that lands on a blocked tile, or starts on one; "no way" was the map of areas' answer.
test("a way over a blocked landing is found, and where it asks for more than the player has, that is named", async (t) => {
  const { scenario } = require("./helpers/scenario.cjs");
  const Travel = require("../plugins/player-sdk/client/navigation/Travel.PlayerSdk");
  const LUMBRIDGE = [3222, 3218, 0];
  for (const [at, goal, results] of [
    [[3598, 3277, 0], [3600, 3282, 1], ["planned"]], // Slepe, at the foot of the stairs
    [[2560, 2850, 0], [2594, 2853, 1], ["planned"]], // Corsair Cove, to the ship's deck
    [[2932, 2938, 0], LUMBRIDGE, ["planned", "needs-requirements"]], // the Kharazi Jungle
    [[3605, 3161, 1], LUMBRIDGE, ["planned", "needs-requirements"]], // a rock on the way to Meiyerditch
  ]) {
    const bot = await scenario(t, { at });
    const answer = Travel.drive(bot.sdk[Travel.PLANNING](...goal, { reach: 1, slice: 2000 }));
    assert.ok(results.includes(answer.result), `${at} to ${goal}: ${JSON.stringify(answer).slice(0, 200)}`);
  }
});

test("a \"no way\" is given again only to a player whose ground it holds on", async (t) => {
  const { scenario } = require("./helpers/scenario.cjs");
  const at = [3270, 3166, 0], goal = [3267, 3166, 0]; // Al Kharid's bank, over the counter
  const one = await scenario(t, { at }), other = await scenario(t, { at });
  const { MapObjects } = require("../dist/game/entity/impl/object/MapObjects"), { ObjectManager } = require("../dist/game/entity/impl/object/ObjectManager");
  const { core } = one.sdk, ask = (bot) => bot.sdk.client.queries.planTravel(...goal, { exact: true }).result;
  const counter = [3268, 3269].flatMap((x) => (MapObjects.mapObjects.get(MapObjects.getHash(x, 3166, 0)) ?? []).filter((object) => object.getType() >= 9 && object.getType() <= 11));
  assert.ok(counter.length, "the counter is there");
  assert.equal(ask(one), "no-route");
  assert.equal(ask(other), "no-route");
  for (const object of counter) assert.ok(ObjectManager.hideMapObjectFor(one.player, object.getId(), new core.Location(object.getLocation().getX(), 3166, 0)));
  await one.ticks(2);
  assert.equal(ask(one), "planned", "gone for this player only, who asked while it was there");
  assert.equal(ask(other), "no-route");
});

for (const early of [true, false]) test(`missing requirements are not cached when the gate reopens ${early ? "during" : "after"} the restricted search`, async (t) => {
  // The two leaves of the gate round the King Black Dragon's ladder change for this player alone.
  const { scenario } = require("./helpers/scenario.cjs");
  const Travel = require("../plugins/player-sdk/client/navigation/Travel.PlayerSdk");
  const { MapObjects } = require("../dist/game/entity/impl/object/MapObjects"), { ObjectManager } = require("../dist/game/entity/impl/object/ObjectManager");
  const { sdk, player, ticks } = await scenario(t, { at: [3009, 3849, 0] });
  const goal = [3094, 3492, 0], options = { avoid: [3849, 3850].map((y) => `map-door:3008,${y},0>3007,${y},0:Open Gate`), reach: 1 };
  const leaves = [3849, 3850].map((y) => MapObjects.mapObjects.get(MapObjects.getHash(3008, y, 0)).find((object) => object.getType() === 0));
  const gate = async (open) => {
    for (const leaf of leaves) ObjectManager[open ? "hideMapObjectFor" : "showMapObjectFor"](player, leaf.getId(), leaf.getLocation());
    await ticks(2);
  };
  await gate(true);
  const travel = require("../plugins/player-sdk/runtime/Sdk.PlayerSdk").shared.travelFor(sdk.core);
  const planning = t.mock.method(travel, "planning");
  const search = sdk[Travel.PLANNING](...goal, { ...options, slice: 1 });
  assert.ok(!search.next().done, "the unrestricted search started with the gate open");
  await gate(false);
  // Pause at the first yield of the restricted search, after it took its own snapshot of the shut gate.
  while (planning.mock.callCount() < 2) assert.ok(!search.next().done, "the restricted search yields");
  if (early) await gate(true);
  assert.equal(Travel.drive(search).result, "needs-requirements", "the search saw the shut gate");
  if (!early) await gate(true);
  assert.equal(sdk.client.queries.planTravel(...goal, options).result, "planned", "the next query sees the open gate");
});

test("a gate a route avoids is no proof that there is no way: not its other leaf, and not once it stands open", async (t) => {
  // The gate of the pen round the King Black Dragon's ladder, on the border of two areas. A way out planned down in the lair has it shut, as
  // the map does; a bot that found it open could not open it, avoided it, and was told "No route" to the bank beside the open gate.
  const { scenario } = require("./helpers/scenario.cjs");
  const { sdk, ticks } = await scenario(t, { at: [3009, 3849, 0] });
  const leaves = [3849, 3850].map((y) => `map-door:3008,${y},0>3007,${y},0:Open Gate`);
  const ask = (avoid) => sdk.client.queries.planTravel(3094, 3492, 0, { avoid }).result;
  assert.equal(ask(leaves.slice(0, 1)), "planned", "shut, by the other leaf");
  assert.equal(ask(leaves), "no-route", "shut, neither leaf");
  const gate = sdk.client.read.findNearbyLoc("Gate", { option: "Open" });
  sdk.client.write.interactLoc(gate.x, gate.y, gate.id, "Open");
  await ticks(4);
  assert.ok(!sdk.client.read.findNearbyLoc("Gate", { option: "Open" }), "the gate stands open");
  assert.equal(ask(leaves), "planned", "open");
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
