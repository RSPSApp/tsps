const assert = require("node:assert/strict");
const { before, after, test } = require("node:test");
const h = require("./quest-capture-harness.cjs");

h.key = "plague_city";
const at = [2565, 3333, 0];
before(async () => h.setup([at.slice(0, 2)], { definitions: true }));
after(() => h.teardown());

test("the four pours use buckets 6 through 9, leaving an earlier spare full (ff5de9ca t635-671)", async t => {
  const I = h.core.ItemIdentifiers;
  const items = [I.BUCKET_OF_WATER, ...Array(5).fill(I.LOGS), ...Array(4).fill(I.BUCKET_OF_WATER)];
  const f = h.actor(t, { stage: 3, at, items: [...items], done: [] });
  for (let slot = 6; slot <= 9; slot++) {
    await h.dispatch(f, { type: "item_on_object", itemId: I.BUCKET_OF_WATER, slot, widgetId: 149 << 16,
      objectId: 2531, x: 2566, y: 3333 });
    h.ticks(f, 3);
    assert.equal(h.stage(f), slot - 2);
    items[slot] = I.BUCKET;
    assert.deepEqual(f.player.getInventory().getItems().slice(0, 10).map(item => item.getId()), items);
    await h.continueLine(f);
  }
});

for (const [a, b, result] of [
  ["BUCKET_OF_MILK", "CHOCOLATE_DUST", "CHOCOLATEY_MILK"],
  ["CHOCOLATEY_MILK", "SNAPE_GRASS", "HANGOVER_CURE"],
]) {
  test(`Bravek's ${result} uses the chosen pair and fills an earlier empty slot`, async t => {
    const I = h.core.ItemIdentifiers;
    const f = h.actor(t, { stage: 3, at, items: [I[a], I[b], I[a], I[b]], done: [] });
    const inv = f.player.getInventory();
    inv.swap(2, 5);
    await h.dispatch(f, { type: "inventory_use_on", itemId: I[a], slot: 5,
      target: { kind: "inventory", itemId: I[b], slot: 3 } });
    assert.deepEqual(inv.getItems().slice(0, 6).map(item => item.getId()), [I[a], I[b], I[result], -1, -1, -1]);
  });
}
