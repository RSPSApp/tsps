// Run after `yarn build`: node --test tests/player-sdk-item-value.test.cjs
//
// sdk.data.db.itemValue: what an item is worth, as a player looks it up (the Grand Exchange guide price and high alchemy). A loot
// script weighs a drop against what it carries with it.
const assert = require("node:assert/strict");
const { test } = require("node:test");
const { scenario } = require("./helpers/scenario.cjs");

test("itemValue gives an item's guide price and high alchemy value, by record or id", async (t) => {
  const s = await scenario(t, { at: [3222, 3218, 0], inventory: ["Anglerfish", "Dragon bones"] });
  const fish = s.sdk.client.read.findInventoryItem(/^anglerfish$/i);
  const value = s.sdk.data.db.itemValue(fish);
  const definition = s.core.ItemDefinition.forId(fish.id);
  assert.deepEqual(value, { id: fish.id, name: "Anglerfish", guide: definition.getGuidePrice(), highAlch: definition.getHighAlchValue() });
  assert.ok(value.guide > 0, "anglerfish has a guide price");
  assert.deepEqual(s.sdk.data.db.itemValue(fish.id), value, "an id gives the same answer");

  const bones = s.sdk.client.read.findInventoryItem(/^dragon bones$/i);
  assert.equal(s.sdk.data.db.itemValue(bones).name, "Dragon bones");

  assert.equal(s.sdk.data.db.itemValue(-1), null, "no item");
  assert.equal(s.sdk.data.db.itemValue(null), null);
  assert.equal(s.sdk.data.db.itemValue({ name: "Anglerfish" }), null, "a name alone is not an item: give the id or the record");
});

test("a script can weigh a drop with itemValue", async (t) => {
  const s = await scenario(t, { at: [3222, 3218, 0], inventory: ["Anglerfish"] });
  const result = await s.run("const fish = sdk.client.read.findInventoryItem(/anglerfish/i); return sdk.data.db.itemValue(fish).guide;", { maxTicks: 2 });
  assert.equal(result.result, s.sdk.data.db.itemValue(s.sdk.client.read.findInventoryItem(/anglerfish/i)).guide, JSON.stringify(result.error ?? ""));
});
