"use strict";
// actions.planRoute: queries.planTravel's answer, spread over game ticks so a long or failing search never holds one tick
// (live 2026-12-17: a bot proving 81 non-routes at about 2 s each froze a server for 172 s). And planTravel's maxExpansions.
const assert = require("node:assert/strict");
const { test } = require("node:test");
const { scenario } = require("./helpers/scenario.cjs");

// Lumbridge Castle's roof to a floor-2 tile in the desert with no way up: no route, proven by a long search.
const ROOF = [3209, 3220, 2], NOWHERE = [3360, 2996, 2];

test("planRoute gives planTravel's answer, and a search that finds nothing is spread over several ticks", async (t) => {
  const bot = await scenario(t, { at: ROOF });
  const { result } = await bot.run(async (sdk) => {
    const sync = Date.now(), plain = sdk.client.queries.planTravel(...NOWHERE), syncMs = Date.now() - sync;
    const from = sdk.client.read.tick(), sliced = await sdk.client.actions.planRoute(NOWHERE[0] + 1, NOWHERE[1], NOWHERE[2]);
    const near = await sdk.client.actions.planRoute(3222, 3218, 0);
    return { plain, syncMs, sliced, ticks: sdk.client.read.tick() - from, near, nearSync: sdk.client.queries.planTravel(3222, 3218, 0) };
  }, { maxTicks: 400 });
  assert.equal(result.plain.result, "no-route");
  assert.equal(result.sliced.result, "no-route");
  assert.ok(result.ticks > 1, `searched over ${result.ticks} ticks (the plain search took ${result.syncMs} ms in one)`);
  assert.equal(result.near.result, "planned");
  assert.deepEqual(result.near.legs.map((leg) => leg.kind), result.nearSync.legs.map((leg) => leg.kind));
  assert.equal(result.near.cost, result.nearSync.cost);
});

test("planTravel's maxExpansions: a bounded search that cannot tell says so (search-limit) and is not remembered", async (t) => {
  const bot = await scenario(t, { at: ROOF });
  const { result } = await bot.run(async (sdk) => {
    const started = Date.now(), quick = sdk.client.queries.planTravel(NOWHERE[0], NOWHERE[1] + 1, NOWHERE[2], { maxExpansions: 2000 }), quickMs = Date.now() - started;
    const full = sdk.client.queries.planTravel(NOWHERE[0], NOWHERE[1] + 1, NOWHERE[2]);
    const close = sdk.client.queries.planTravel(3207, 3222, 2, { maxExpansions: 2000 });
    return { quick, quickMs, full, close };
  }, { maxTicks: 20 });
  assert.deepEqual(result.quick, { result: "no-route", reason: "search-limit" });
  assert.ok(result.quickMs < 500, `${result.quickMs} ms`);
  assert.equal(result.full.result, "no-route", "the full search after it still runs (the limited answer was not remembered)");
  assert.equal(result.full.reason, undefined);
  assert.equal(result.close.result, "planned", "a near tile is found within the bound");
});

test("the synchronous plan (the MCP's travel_to reads it) answers null, not { limited }, when the search reaches its bound", async (t) => {
  const Travel = require("../plugins/player-sdk/client/navigation/Travel.PlayerSdk");
  const s = await scenario(t, { at: ROOF });
  const [x, y, z] = NOWHERE;
  for (const ignoreRequirements of [false, true]) {
    const route = Travel.createTravel(s.core).plan(s.player, { x, y, z }, { failed: new Set(), ignoreRequirements });
    assert.equal(route, null, "no route, so travel_to answers no-route instead of reading legs of { limited }");
  }
});
