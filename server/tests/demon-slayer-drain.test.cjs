const assert = require("node:assert/strict");
const { before, after, test } = require("node:test");
const h = require("./quest-capture-harness.cjs");

h.key = "demon_slayer";
before(async () => h.setup([[3225, 3496]], { definitions: true }));
after(h.teardown);

async function flush(t, full, slot) {
  const items = [full, ...Array(slot - 1).fill(h.core.ItemIdentifiers.LOGS), full];
  const f = h.actor(t, { stage: 2, at: [3225, 3495, 0], items, done: [] });
  const animation = t.mock.method(f.player.getPacketSender(), "sendInterfaceAnimation");
  await h.dispatch(f, { type: "item_on_object", itemId: full, slot, widgetId: 149 << 16,
    objectId: 2843, x: 3225, y: 3496 });
  for (let i = 0; i < 8 && !h.shown(f); i++) h.tick(f);
  assert.equal(f.player.getAttribute("demon_slayer.drain"), 2);
  return { f, animation };
}

for (const [full, empty] of [["BUCKET_OF_WATER", "BUCKET"], ["JUG_OF_WATER", "JUG"],
  ["BOWL_OF_WATER", "BOWL"], ["VIAL_OF_WATER", "VIAL"]]) {
  test(`the palace drain empties the selected ${full} and leaves the earlier spare`, async t => {
    const I = h.core.ItemIdentifiers;
    const { f } = await flush(t, I[full], 4);
    const inv = f.player.getInventory();
    assert.equal(inv.get(4).getId(), I[empty]);
    assert.equal(inv.get(0).getId(), I[full]);
  });
}

test("the sewer hint opens with the recorded expression and two lines (62814c96 t635)", async t => {
  const { f, animation } = await flush(t, h.core.ItemIdentifiers.BUCKET_OF_WATER, 11);
  assert.equal(f.player.getDialogueManager().getCurrent().getText(),
    "OK, I think I've washed the key down into the sewer.<br>I'd better go down and get it!");
  assert.deepEqual(animation.mock.calls.map(c => c.arguments), [[(217 << 16) | 2, 568]]);
  await h.continueLine(f);
  assert.equal(h.shown(f), null);
});
