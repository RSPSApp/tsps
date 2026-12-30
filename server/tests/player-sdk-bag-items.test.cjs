"use strict";
// What a script knows of the items it carries, and how a click on one goes out: as a client's does, with the option's label.
const test = require("node:test");
const assert = require("node:assert/strict");
const { scenario } = require("./helpers/scenario.cjs");
const Messages = require("../plugins/player-sdk/client/write/Messages.PlayerSdk");

test("an item option clicked by number carries the label the client shows, as by name", async (t) => {
  const bot = await scenario(t, { at: [3222, 3218, 0], inventory: [["Spade", 1], ["Bronze scimitar", 1]] });
  const { items } = bot.sdk.data;
  const slotOf = (id) => bot.sdk.client.read.getInventory().find((entry) => entry.id === id).slot;
  const player = bot.sdk.player();
  const actions = bot.sdk.data.item(items.SPADE).actions;
  const dig = actions.indexOf("Dig") + 1;
  assert.ok(dig > 0, "a spade offers Dig");
  assert.equal(Messages.inventoryOption(player, slotOf(items.SPADE), dig).option, "Dig");
  assert.equal(Messages.inventoryOption(player, slotOf(items.SPADE), dig).optionIndex, dig);
  assert.equal(Messages.inventoryOption(player, slotOf(items.SPADE), "Dig").option, "Dig");
  // No option at that number: the number alone, as before.
  const empty = bot.sdk.data.item(items.BRONZE_SCIMITAR).actions.findIndex((label) => !label) + 1;
  assert.ok(empty > 0);
  assert.equal("option" in Messages.inventoryOption(player, slotOf(items.BRONZE_SCIMITAR), empty), false);
});

test("sdk.data.item says whether an item stacks", async (t) => {
  const { sdk } = await scenario(t, { at: [3222, 3218, 0] });
  const { item, items } = sdk.data;
  assert.deepEqual([item(items.COINS).stackable, item(items.BRONZE_ARROW).stackable, item(items.SPADE).stackable], [true, true, false]);
});

test("sdk.data.item says whether an item can be traded", async (t) => {
  const { sdk } = await scenario(t, { at: [3222, 3218, 0] });
  const { item, items } = sdk.data;
  assert.deepEqual([item(items.RUNE_PICKAXE).tradeable, item(items.DRAMEN_STAFF).tradeable, item(items.RUNECRAFT_CAPE).tradeable], [true, false, false]);
  // Burnt fish and a broken pickaxe go to another player, not to the Exchange (Wiki).
  for (const id of [items.BURNT_FISH, items.BROKEN_PICKAXE]) assert.deepEqual([item(id).tradeable, item(id).onGrandExchange], [true, false], item(id).name);
  assert.equal(item(items.RUNE_PICKAXE).onGrandExchange, true);
});

test("the inventory with the bank notes left out: a note has the item's name and none of its uses", async (t) => {
  const bot = await scenario(t, { at: [3222, 3218, 0], inventory: [["Spade", 1]] });
  const { SPADE } = bot.sdk.data.items;
  const note = bot.core.ItemDefinition.forId(SPADE).getNoteId();
  bot.player.getInventory().add(new bot.core.Item(note, 5), false);
  const ids = (options) => bot.sdk.client.read.getInventory(options).map(({ id }) => id);
  assert.deepEqual(ids(), [SPADE, note]);
  assert.deepEqual(ids({ notes: false }), [SPADE]);
  assert.deepEqual([SPADE, note].map(bot.sdk.data.cache.isBankNote), [false, true]);
});
