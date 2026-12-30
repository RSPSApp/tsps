"use strict";
// Once the feast has frozen, Lumbridge's large dining room doors lead into the other dining room, also when a walk only meant to pass them.
// The way out is known, so a walk that ends there goes on. Run after `yarn build`.
const test = require("node:test");
const assert = require("node:assert/strict");
const { scenario } = require("./helpers/scenario.cjs");

test("a walk out of the frozen dining room gets back to Lumbridge", async (t) => {
  const bot = await scenario(t, { at: [1859, 5340, 0], quests: { all: "complete" } });
  let result = null;
  await bot.run(async (sdk) => { result = await sdk.client.actions.walkTo(3222, 3218, 2, { z: 0 }); }, { maxTicks: 200 });
  assert.equal(result.success, true, result.message);
});
