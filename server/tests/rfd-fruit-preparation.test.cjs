const assert = require("node:assert/strict");
const { before, after, test } = require("node:test");
const h = require("./quest-capture-harness.cjs");

h.key = "recipe_for_disaster";
before(async () => h.setup([[3222, 3218]], { definitions: true }));
after(() => h.teardown());

for (const [name, output, full] of [
  ["ORANGE", "ORANGE_SLICES", false],
  ["ORANGE", "ORANGE_CHUNKS", true],
  ["PINEAPPLE", "PINEAPPLE_RING", false],
  ["PINEAPPLE", "PINEAPPLE_CHUNKS", true],
  ["LEMON", "LEMON_CHUNKS", true],
  ["LEMON", "LEMON_SLICES", false],
]) {
  test(`RFD opening lets the player choose ${output} with a ${full ? "full" : "partial"} pack`, async t => {
    const I = h.core.ItemIdentifiers;
    const items = [I.KNIFE, I[name]];
    if (full) items.push(...Array(26).fill(I.LOGS));
    const f = h.actor(t, { stage: 1, at: [3222, 3218, 0], items, done: [] });
    const inventory = f.player.getInventory();
    const knife = { itemId: I.KNIFE, slot: 0 }, fruit = { itemId: I[name], slot: 1 };
    await h.dispatch(f, { type: "inventory_use_on", ...(full ? fruit : knife),
      target: { kind: "inventory", ...(full ? knife : fruit) } });
    h.ticks(f, 5);
    assert.equal(inventory.getAmount(I[name]), 1);
    if (name === "LEMON") {
      await h.choose(f, output === "LEMON_CHUNKS" ? "Dice" : "Slice");
    } else {
      const menu = f.player.getCreationMenu();
      assert.equal(menu?.getTitle(), `How would you like to cut the ${name.toLowerCase()}?`);
      const index = menu.getItems().indexOf(I[output]);
      assert.ok(index >= 0);
      await h.dispatch(f, { type: "dialogue_continue", widgetId: (270 << 16) | (15 + index), childIndex: 1 });
      h.ticks(f, 3);
    }
    assert.equal(inventory.getAmount(I[name]), 0);
    assert.equal(inventory.getAmount(I[output]), output === "PINEAPPLE_RING" ? 4 : 1);
    assert.equal(inventory.getAmount(I.KNIFE), 1);
  });
}
