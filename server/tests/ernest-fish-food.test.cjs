const assert = require("node:assert/strict");
const { before, after, test } = require("node:test");
const h = require("./quest-capture-harness.cjs");

h.key = "ernest_the_chicken";
before(async () => h.setup([[3087, 3334]], { definitions: true }));
after(h.teardown);

function atFountain(t, items) {
  return h.actor(t, { stage: 1, at: [3086, 3334, 0], items, done: [] });
}

for (const [from, to] of [[6, 7], [7, 6]]) {
  test(`poison and fish food: use slots ${from} on ${to} without spending earlier copies`, async t => {
    const I = h.core.ItemIdentifiers;
    const items = [I.POISON, I.FISH_FOOD, ...Array(4).fill(I.LOGS), I.POISON, I.FISH_FOOD];
    const f = atFountain(t, items);
    await h.dispatch(f, { type: "inventory_use_on", slot: from, itemId: items[from],
      target: { kind: "inventory", slot: to, itemId: items[to] } });
    assert.deepEqual(f.player.getInventory().getItems().slice(0, 8).map(item => item.getId()),
      [...items.slice(0, 6), I.POISONED_FISH_FOOD, -1]);
  });
}

for (const poisoned of [true, false]) {
  test(`the fountain consumes the selected ${poisoned ? "poisoned" : "plain"} food only once`, async t => {
    const I = h.core.ItemIdentifiers;
    const itemId = poisoned ? I.POISONED_FISH_FOOD : I.FISH_FOOD;
    const f = atFountain(t, [itemId, ...Array(5).fill(I.LOGS), itemId]);
    const pour = slot => h.dispatch(f, { type: "item_on_object", itemId, slot, widgetId: 149 << 16,
      objectId: 153, x: 3087, y: 3334 });
    await pour(6);
    h.ticks(f, 1);
    const inv = f.player.getInventory();
    assert.equal(inv.get(6).getId(), -1);
    assert.equal(inv.get(0).getId(), itemId);
    await pour(0);
    h.ticks(f, 6);
    assert.equal(inv.get(0).getId(), itemId);
    assert.equal(f.messages.filter(m => m.text.startsWith("You pour the ")).length, 1);
    assert.ok(f.messages.some(m => m.text === (poisoned
      ? "... then die and float to the surface." : "Now they seem hungrier than ever!")));
  });
}
