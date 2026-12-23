"use strict";
// An action that drops, casts on, uses or offers an inventory item takes a string as the item's whole name: "Logs" is never Oak logs, though
// they stand first in the pack. Eating and wearing fall back on a name that contains the string (a potion's dose). A real headless world.
// Run after `yarn build`: node --test tests/player-sdk-item-names.test.cjs
const assert = require("node:assert/strict");
const { test } = require("node:test");
const { scenario } = require("./helpers/scenario.cjs");

const FIELD = [3222, 3218, 0];
const held = (bot, name) => bot.sdk.client.read.getInventory().filter((item) => item.name === name).reduce((sum, item) => sum + item.count, 0);
const play = async (bot, code, maxTicks = 40) => {
  const run = await bot.run(code, { maxTicks });
  assert.equal(run.reached, true, run.why);
  return run.result;
};

test("dropItem drops the item of that whole name; a RegExp is as written", async (t) => {
  const bot = await scenario(t, { at: FIELD, inventory: ["Oak logs", "Logs", "Oak logs", "Logs"] });
  await play(bot, (sdk) => sdk.client.actions.dropItem("logs", 1));
  assert.deepEqual([held(bot, "Logs"), held(bot, "Oak logs")], [1, 2]);
  await play(bot, (sdk) => sdk.client.actions.dropItem("Logs"));
  assert.deepEqual([held(bot, "Logs"), held(bot, "Oak logs")], [0, 2]);
  assert.equal((await play(bot, (sdk) => sdk.client.actions.dropItem("Logs"))).reason, "no_item");
  assert.equal((await play(bot, (sdk) => sdk.client.actions.dropItem(/logs$/i))).dropped, 2);
});

test("enchantItem casts on the item of that whole name", async (t) => {
  const bot = await scenario(t, { at: FIELD, skills: { magic: 55 }, inventory: ["Oak logs", "Logs", ["Nature rune", 2], ["Fire rune", 10]] });
  const cast = await play(bot, (sdk) => sdk.client.actions.enchantItem("Logs", "High Level Alchemy"));
  assert.equal(cast.success, true, JSON.stringify(cast));
  assert.deepEqual([held(bot, "Logs"), held(bot, "Oak logs")], [0, 1]);
  assert.equal((await play(bot, (sdk) => sdk.client.actions.enchantItem("Logs", "High Level Alchemy"))).reason, "no_item");
});

test("useItemOnItem uses the item of that whole name", async (t) => {
  const bot = await scenario(t, { at: FIELD, inventory: ["Tinderbox", "Oak logs", "Logs"] });
  const used = await play(bot, (sdk) => sdk.client.actions.useItemOnItem("Tinderbox", "Logs"));
  assert.match(used.message, /^Used Tinderbox on Logs/);
  assert.equal(held(bot, "Oak logs"), 1);
});

test("offerTradeItems offers the item of that whole name, and all means all of that item", async (t) => {
  const bot = await scenario(t, { at: FIELD, inventory: ["Oak logs", "Logs", "Oak logs", "Logs"] });
  const other = await scenario(t, { at: [FIELD[0] + 1, FIELD[1], 0] });
  const offered = await play(bot, async (sdk) => {
    const { read, actions } = sdk.client;
    read.getTradeState(); // the SDK follows its client's packets from its first read
    bot.player.getTrading().requestTrade(other.player);
    other.player.getTrading().requestTrade(bot.player);
    await actions.waitForCondition(() => read.getTradeState().isOpen, 10);
    const result = await actions.offerTradeItems([{ item: "Logs", amount: "all" }]);
    return { result, offer: read.getTradeState().myOffer };
  });
  assert.equal(offered.result.success, true, JSON.stringify(offered.result));
  assert.deepEqual(offered.offer.map((item) => item.name), ["Logs", "Logs"]);
});

test("eatFood and equipItem take the whole name first, then a name that contains it", async (t) => {
  const bot = await scenario(t, { at: FIELD, skills: { prayer: 43 }, inventory: ["Chocolate cake", "Cake", "Prayer potion(4)", "Bronze axe"] });
  assert.equal((await play(bot, (sdk) => sdk.client.actions.eatFood("Cake"))).item.name, "Cake");
  assert.equal((await play(bot, (sdk) => sdk.client.actions.eatFood("Prayer potion"))).item.name, "Prayer potion(4)");
  assert.equal((await play(bot, (sdk) => sdk.client.actions.equipItem("axe"))).item.name, "Bronze axe");
});
