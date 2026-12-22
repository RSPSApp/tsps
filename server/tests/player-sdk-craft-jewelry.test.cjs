// sdk.client.actions.craftJewelry: a gold or silver bar used on a furnace with the mould carried opens crafting_gold (446) or
// silver_crafting (6), not a make menu (plugins/skills/crafting/Jewellery.Crafting.js). The action picks All, then the product's
// button, as a player clicks them; skill-methods rows carry the button (`at.component`). Review #9198: it waited for a make menu
// that never opened ("No production menu opened") and left the interface up.
// Run after `yarn build`: node --test tests/player-sdk-craft-jewelry.test.cjs

const assert = require("node:assert/strict");
const { test } = require("node:test");
const { scenario } = require("./helpers/scenario.cjs");

/** Beside Edgeville's furnace. */
const FURNACE = [3108, 3500, 0];
const count = (bot, name) => bot.sdk.client.read.getInventory().filter((item) => item.name === name).reduce((sum, item) => sum + item.count, 0);
const crafting = require("../plugins/skills/data/crafting.json");

test("craftJewelry makes a gold ring through crafting_gold: All, then the ring's button", async (t) => {
  const bot = await scenario(t, { at: FURNACE, skills: { crafting: 5 }, inventory: [["Ring mould", 1], ["Gold bar", 2]] });
  const ring = crafting.gold.types.find((type) => type.name === "ring").components[0];
  const made = await bot.run(async (sdk) => sdk.client.actions.craftJewelry("Gold ring", /^gold bar$/i, { component: ring }), { maxTicks: 60 });
  assert.equal(made.error ?? null, null, made.why);
  assert.equal(made.result.success, true, JSON.stringify(made.result));
  assert.equal(count(bot, "Gold ring"), 2, "All: both bars");
  assert.equal(count(bot, "Gold bar"), 0);
  assert.equal(bot.sdk.client.read.isInterfaceOpen(446), false, "the menu is closed");
});

test("craftJewelry makes a tiara through silver_crafting", async (t) => {
  const bot = await scenario(t, { at: FURNACE, skills: { crafting: 23 }, inventory: [["Tiara mould", 1], ["Silver bar", 1]] });
  const tiara = crafting.silver.products.find((product) => product.item === "TIARA").component;
  const made = await bot.run(async (sdk) => sdk.client.actions.craftJewelry("Tiara", /^silver bar$/i, { component: tiara }), { maxTicks: 60 });
  assert.equal(made.result.success, true, JSON.stringify(made.result));
  assert.equal(count(bot, "Tiara"), 1);
});

test("craftJewelry without the product's button, or below its level, fails with a reason and closes the menu", async (t) => {
  const bot = await scenario(t, { at: FURNACE, skills: { crafting: 1 }, inventory: [["Ring mould", 1], ["Gold bar", 1], ["Sapphire", 1]] });
  const none = await bot.run(async (sdk) => sdk.client.actions.craftJewelry("Gold ring", /^gold bar$/i), { maxTicks: 40 });
  assert.deepEqual([none.result.success, none.result.reason], [false, "no_component"], JSON.stringify(none.result));
  assert.equal(bot.sdk.client.read.isInterfaceOpen(446), false, "the menu is closed");
  const sapphire = crafting.gold.types.find((type) => type.name === "ring").components[1];
  const low = await bot.run(async (sdk) => sdk.client.actions.craftJewelry("Sapphire ring", /^gold bar$/i, { component: sapphire }), { maxTicks: 40 });
  assert.equal(low.result.success, false, JSON.stringify(low.result));
  assert.equal(count(bot, "Gold bar"), 1, "nothing used");
});
