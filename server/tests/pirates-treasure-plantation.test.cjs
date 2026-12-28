const assert = require("node:assert/strict");
const { before, after, test } = require("node:test");
const h = require("./quest-capture-harness.cjs");

h.key = "pirates_treasure";
before(async () => h.setup([[2939, 3149]], { definitions: true }));
after(h.teardown);

// 7fa7beef t3775-3776 uses rum in slot 27. Add an earlier spare to distinguish removal by ID.
for (const [itemId, attribute, message] of [
  [431, "rum", "You stash the rum in the crate."],
  [1963, "bananas", "You pack a banana into the crate."],
]) {
  test(`plantation crate takes only the selected item for ${attribute}`, async t => {
    const items = [itemId, ...Array(26).fill(h.core.ItemIdentifiers.LOGS), itemId];
    const f = h.actor(t, { stage: 1, at: [2939, 3148, 0], items, done: [] });
    f.player.setAttribute("pirates-treasure.employment", 1);
    await h.dispatch(f, { type: "item_on_object", itemId, slot: 27, widgetId: 149 << 16,
      objectId: 2072, x: 2939, y: 3149 });
    const box = () => f.calls.find(c => c.name === "sendString" && c.args[1] === ((229 << 16) | 3));
    for (let i = 0; i < 10 && !box(); i++) h.tick(f);
    assert.equal(box()?.args[0], message);
    assert.equal(f.player.getAttribute("pirates-treasure." + attribute), 1);
    const inventory = f.player.getInventory();
    assert.equal(inventory.get(27).getId(), -1);
    assert.equal(inventory.get(0).getId(), itemId);
    assert.equal(inventory.getAmount(itemId), 1);
  });
}
