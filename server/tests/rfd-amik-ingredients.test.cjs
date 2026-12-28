const assert = require("node:assert/strict");
const { before, after, test } = require("node:test");
const h = require("./quest-capture-harness.cjs");

h.key = "recipe_for_disaster";
before(async () => h.setup([[3222, 3218]], { definitions: true }));
after(() => h.teardown());

// c5a8b14a t708 and 7979d658 t2264–2288. Keep spare copies before the clicked slots.
for (const [used, target, result, other] of [
  ["POT_OF_CREAM", "BUCKET_OF_MILK", "MILKY_MIXTURE"],
  ["POT_OF_CORNFLOUR", "MILKY_MIXTURE", "BUCKET", "CORNFLOUR_MIXTURE"],
  ["VANILLA_POD", "CORNFLOUR_MIXTURE", "BRULEE"],
  ["EVIL_CHICKENS_EGG", "BRULEE", "BRULEE_2"],
  ["PESTLE_AND_MORTAR", "DRAMEN_BRANCH", "CINNAMON", "PESTLE_AND_MORTAR"],
  ["CINNAMON", "BRULEE_2", "BRULEE_3"],
]) {
  test(`Sir Amik uses the selected ${used} on the selected ${target}`, async t => {
    const I = h.core.ItemIdentifiers;
    const items = [I[used], I[target], I[target], I[used], ...Array(24).fill(I.LOGS)];
    const f = h.actor(t, { stage: 4, at: [3222, 3218, 0], items, done: [] });
    await h.dispatch(f, { type: "inventory_use_on", itemId: I[used], slot: 3,
      target: { kind: "inventory", itemId: I[target], slot: 2 } });
    assert.deepEqual(f.player.getInventory().getItems().map(item => item.getId()),
      [I[used], I[target], I[result], other ? I[other] : -1, ...items.slice(4)]);
  });
}
