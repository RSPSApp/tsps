// Run from server/: node --test tests/player-sdk-walk-sewer-web.test.cjs
//
// Varrock Sewers: a web (733) closes the way north to the moss giants, and a blade cuts it (Wiki, Varrock Sewers and Web). The route tables
// list the Wilderness' webs only, so the planner knew no way there but the Agility shortcuts.
"use strict";
const assert = require("node:assert/strict");
const { test } = require("node:test");
const { scenario } = require("./helpers/scenario.cjs");

const ENTRANCE = [3237, 9858, 0];
const GIANTS = { x: 3164, y: 9881 };

// First: a web once cut stays open for a minute.
test("without a blade it is not sent through", async (t) => {
  const bot = await scenario(t, { at: ENTRANCE });
  assert.notEqual(bot.sdk.client.queries.planTravel(GIANTS.x, GIANTS.y, 0).result, "planned");
});

test("walkTo cuts the web in Varrock Sewers on the way to the moss giants", async (t) => {
  const bot = await scenario(t, { at: ENTRANCE, inventory: ["Knife"] });
  const { result, why } = await bot.run(async (sdk) => {
    const walked = await sdk.client.actions.walkTo(GIANTS.x, GIANTS.y, 3, { timeoutTicks: 500 });
    const me = sdk.client.read.getPlayer();
    return { walked, at: [me.x, me.y] };
  }, { maxTicks: 700 });
  assert.ok(result, why);
  assert.equal(result.walked.success, true, JSON.stringify(result.walked).slice(0, 500));
});

// Temple of Ikov: the web (733) on the south of (2654, 9766) shuts the corner with the boots of lightness; the knife beside them is no help inside.
test("walkTo cuts the web before the boots of lightness", async (t) => {
  const bot = await scenario(t, { at: [2652, 9764, 0], inventory: ["Knife"] });
  const { result, why } = await bot.run(async (sdk) => {
    const walked = await sdk.client.actions.walkTo(2654, 9767, 0, { timeoutTicks: 100 });
    const me = sdk.client.read.getPlayer();
    return { walked, at: [me.x, me.y] };
  }, { maxTicks: 200 });
  assert.ok(result, why);
  assert.deepEqual([result.walked.success, result.at], [true, [2654, 9767]], JSON.stringify(result.walked).slice(0, 500));
});
