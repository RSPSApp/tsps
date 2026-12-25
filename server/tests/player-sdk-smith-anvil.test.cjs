// sdk.client.actions.smithAtAnvil on a TSPS anvil, which opens the smithing grid (interface "smithing"), not a make-X menu
// (plugins/player-sdk/runtime/PlayerActions.PlayerSdk.js, plugins/skills/smithing/Anvil.Smithing.js).
// Run after `yarn build`: node --test tests/player-sdk-smith-anvil.test.cjs

const assert = require("node:assert/strict");
const { test } = require("node:test");
const { scenario } = require("./helpers/scenario.cjs");

const VARROCK_ANVILS = [3187, 3424, 0];
const count = (bot, name) => bot.sdk.client.read.getInventory().filter((item) => item.name === name).reduce((sum, item) => sum + item.count, 0);

test("smithAtAnvil clicks the product on the smithing grid and smiths All of them", async (t) => {
  const bot = await scenario(t, { at: VARROCK_ANVILS, skills: { smithing: 10 }, inventory: [["Hammer", 1], ["Bronze bar", 3]] });
  const run = await bot.run(async (sdk) => sdk.client.actions.smithAtAnvil("Bronze dagger"), { maxTicks: 120 });
  assert.equal(run.error ?? null, null, run.why);
  assert.equal(run.result.success, true, JSON.stringify(run.result));
  assert.equal(count(bot, "Bronze bar"), 0, "All: every bar");
  assert.equal(count(bot, "Bronze dagger"), 3);
});

test("a product named by pattern, and one not on the grid is refused with the grid's products", async (t) => {
  const bot = await scenario(t, { at: VARROCK_ANVILS, skills: { smithing: 10 }, inventory: [["Hammer", 1], ["Bronze bar", 1]] });
  const helm = await bot.run(async (sdk) => sdk.client.actions.smithAtAnvil(/med helm/i), { maxTicks: 120 });
  assert.equal(helm.result.success, true, JSON.stringify(helm.result));
  assert.equal(count(bot, "Bronze med helm"), 1);
  const other = await scenario(t, { at: VARROCK_ANVILS, skills: { smithing: 10 }, inventory: [["Hammer", 1], ["Bronze bar", 1]] });
  const none = await other.run(async (sdk) => sdk.client.actions.smithAtAnvil("Rune platebody"), { maxTicks: 60 });
  assert.deepEqual([none.result.success, none.result.reason], [false, "no_product"]);
  assert.ok(none.result.products.includes("Bronze dagger"), JSON.stringify(none.result.products));
});
