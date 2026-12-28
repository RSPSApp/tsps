const assert = require("node:assert/strict");
const { before, after, test } = require("node:test");
const h = require("./quest-capture-harness.cjs");

h.key = "dragon_slayer_i";
before(async () => h.setup([[3050, 9839]], { definitions: true }));
after(h.teardown);

// Normal world 9105ee12, ticks 2871–2889. Add an earlier spare to check selection.
for (const [id, slot, bit, result] of [[950, 8, 1, -1], [301, 1, 4, -1], [1791, 7, 2, -1], [1907, 5, 8, 1919]]) {
  test(`the magic door accepts ${id} from slot ${slot} exactly once`, async t => {
    const f = h.actor(t, { at: [3049, 9839, 0], stage: 2, items: [id], attributes: { "dragon-slayer.oracle": 2 } });
    const inv = f.player.getInventory();
    inv.setItem(slot, new h.core.Item(id, 1));
    const offer = async index => {
      await h.dispatch(f, { type: "item_on_object", itemId: id, slot: index, widgetId: 149 << 16,
        objectId: 25115, x: 3050, y: 9839 });
      h.tick(f);
    };
    await offer(slot);
    assert.equal(f.player.getAttribute("dragon-slayer:offerings"), bit);
    assert.equal(inv.get(slot).getId(), result);
    assert.equal(inv.get(0).getId(), id);
    await offer(0);
    assert.equal(inv.get(0).getId(), id);
    assert.equal(inv.getAmount(1919), id === 1907 ? 1 : 0);
  });
}

test("pouring the only Mind Bomb returns a glass even in a full backpack", async t => {
  const items = Array(28).fill(h.core.ItemIdentifiers.LOGS);
  items[24] = 1907;
  const f = h.actor(t, { at: [3049, 9839, 0], stage: 2, items, attributes: { "dragon-slayer.oracle": 2 } });
  await h.dispatch(f, { type: "item_on_object", itemId: 1907, slot: 24, widgetId: 149 << 16,
    objectId: 25115, x: 3050, y: 9839 });
  h.tick(f);
  const inv = f.player.getInventory();
  assert.equal(inv.get(24).getId(), 1919);
  assert.equal(inv.getFreeSlots(), 0);
  assert.equal(inv.getAmount(1907), 0);
});
