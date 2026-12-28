// Run from server/: node --test tests/player-sdk-walk-braindeath-island.test.cjs
//
// Rum Deal: the stagnant water lies north of the brewery on Braindeath Island, down its north stairs (10137) and through the gate 50% Luke
// watches (10172), which opens as his lines are read. The planner had neither, so there was "No route" to the water from the brewery.
"use strict";
const assert = require("node:assert/strict");
const { test } = require("node:test");
const { scenario } = require("./helpers/scenario.cjs");

const BREWERY = [2145, 5107, 1], WATER = { x: 2135, y: 5160 }, FETCH_WATER = 8;

test("walkTo goes from the brewery to the stagnant water and back, past 50% Luke's gate", async (t) => {
  const bot = await scenario(t, { at: BREWERY, quests: { "Rum Deal": FETCH_WATER } });
  const { result, why } = await bot.run(async (sdk) => {
    const there = await sdk.client.actions.walkTo(WATER.x, WATER.y, 3, { z: 0, timeoutTicks: 300 });
    const back = there.success ? await sdk.client.actions.walkTo(BREWERY[0], BREWERY[1], 2, { z: 1, timeoutTicks: 300 }) : null;
    return { there, back };
  }, { maxTicks: 700 });
  assert.ok(result, why);
  assert.equal(result.there.success, true, JSON.stringify(result.there).slice(0, 700));
  assert.equal(result.back.success, true, JSON.stringify(result.back).slice(0, 700));
});

test("the gate is no way through before the captain asks for the water", async (t) => {
  const bot = await scenario(t, { at: BREWERY, quests: { "Rum Deal": FETCH_WATER - 1 } });
  assert.notEqual(bot.sdk.client.queries.planTravel(WATER.x, WATER.y, 0).result, "planned");
  assert.equal(bot.sdk.client.queries.planTravel(2150, 5109, 0).result, "planned", "the stairs are");
});
