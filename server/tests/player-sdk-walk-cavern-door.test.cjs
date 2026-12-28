// Run from server/: node --test tests/player-sdk-walk-cavern-door.test.cjs
//
// Creature of Fenkenstrain: the way out of the Experiment cave is an "Entrance" the Cavern key opens each time it is crossed
// (Graves.CreatureOfFenkenstrain mausoleumDoor). By its name it is no door to the planner, so there was no route to the ladder behind it.
"use strict";
const assert = require("node:assert/strict");
const { test } = require("node:test");
const { scenario } = require("./helpers/scenario.cjs");

const CAVE = [3516, 9957, 0];
const LADDER = { x: 3504, y: 9969 };

test("walkTo goes through the cave's door with the Cavern key, which it uses up", async (t) => {
  const bot = await scenario(t, { at: CAVE, quests: { "Creature of Fenkenstrain": 2 }, inventory: ["Cavern key"] });
  const { result, why } = await bot.run(async (sdk) => {
    const walked = await sdk.client.actions.walkTo(LADDER.x, LADDER.y, 1, { timeoutTicks: 120 });
    const me = sdk.client.read.getPlayer();
    return { walked, at: [me.x, me.y], keys: sdk.client.read.getInventory().filter((item) => item.name === "Cavern key").length };
  }, { maxTicks: 300 });
  assert.ok(result, why);
  assert.equal(result.walked.success, true, JSON.stringify(result.walked).slice(0, 500));
  assert.ok(result.at[0] < 3510, String(result.at));
  assert.equal(result.keys, 0);
});

test("without the key it is not sent through", async (t) => {
  const bot = await scenario(t, { at: CAVE, quests: { "Creature of Fenkenstrain": 2 } });
  assert.notEqual(bot.sdk.client.queries.planTravel(LADDER.x, LADDER.y, 0).result, "planned");
});
