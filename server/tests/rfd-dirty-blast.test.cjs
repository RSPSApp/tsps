const assert = require("node:assert/strict");
const { before, after, test } = require("node:test");
const h = require("./quest-capture-harness.cjs");

h.key = "recipe_for_disaster";
before(async () => h.setup([[3222, 3218]], { definitions: true }));
after(() => h.teardown());

for (const [first, second, full, firstSlot] of [
  ["ASHES", "FRUIT_BLAST", true, 2],
  ["FRUIT_BLAST", "ASHES", false, 3],
  ["ASHES", "FRUIT_BLAST", false, 3],
]) {
  test(`Dirty Blast mixes on use before Continue (${first} first, ${full ? "full" : "partial"} pack)`, async t => {
    const I = h.core.ItemIdentifiers;
    const items = [I.ASHES, I.FRUIT_BLAST, I[firstSlot === 2 ? first : second], I[firstSlot === 2 ? second : first]];
    if (full) items.push(...Array(24).fill(I.LOGS));
    const f = h.actor(t, { stage: 1, at: [3222, 3218, 0], items, done: [] });
    await h.dispatch(f, { type: "inventory_use_on", itemId: I[first], slot: firstSlot,
      target: { kind: "inventory", itemId: I[second], slot: firstSlot === 2 ? 3 : 2 } });
    assert.match(h.shown(f)?.text ?? "", /That looks disgusting/);
    const slots = () => f.player.getInventory().getItems().slice(0, 4).map(item => item.getId());
    const expected = [I.ASHES, I.FRUIT_BLAST, I.DIRTY_BLAST, -1];
    assert.deepEqual(slots(), expected);
    await h.continueLine(f);
    assert.deepEqual(slots(), expected);
    assert.equal(f.player.getInventory().getAmount(I.DIRTY_BLAST), 1);
  });
}
