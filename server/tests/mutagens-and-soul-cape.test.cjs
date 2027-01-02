// Run after `yarn build`: node --test tests/mutagens-and-soul-cape.test.cjs
// Zulrah's mutagens on the serpentine helm, Restore on the recoloured helms, and the Soul cape's Toggle-colour
// (Wiki: Magma helm, Tanzanite helm, Soul cape). Real packets, plugins and cache (tests/quest-capture-harness.cjs).
const assert = require("node:assert/strict");
const { test, before, after } = require("node:test");
const h = require("./quest-capture-harness.cjs");

const AT = [3222, 3218, 0];
const SCALES = "serpentine-helm";
let I;
before(async () => {
  h.key = "lost_city";
  await h.setup([AT]);
  I = h.core.ItemIdentifiers;
});
after(() => h.teardown());

const items = (f) => f.player.getInventory().getItems();
const held = (f) => items(f).filter((item) => item?.getId() > 0).map((item) => item.getId());
async function click(f, slot, option) {
  await f.connection.dispatch([{ type: "inventory_action", slot, itemId: items(f)[slot].getId(), widgetId: 3214, option }]);
  h.ticks(f, 2);
}
async function use(f, slot, onSlot) {
  await f.connection.dispatch([{ type: "inventory_use_on", slot, itemId: items(f)[slot].getId(), widgetId: 3214,
    target: { kind: "inventory", slot: onSlot, itemId: items(f)[onSlot].getId(), widgetId: 3214 } }]);
  h.ticks(f, 2);
}

test("a mutagen recolours a charged or empty helm, which keeps its scales, and Restore takes the colour off", async (t) => {
  for (const [mutagen, charged, empty] of [
    [I.TANZANITE_MUTAGEN, I.TANZANITE_HELM, I.TANZANITE_HELM_UNCHARGED_], [I.MAGMA_MUTAGEN, I.MAGMA_HELM, I.MAGMA_HELM_UNCHARGED_],
  ]) for (const [from, to] of [[I.SERPENTINE_HELM, charged], [I.SERPENTINE_HELM_UNCHARGED_, empty]]) {
    const f = h.actor(t, { at: AT, items: [mutagen, from] });
    items(f)[1].setMetaValue(SCALES, from === I.SERPENTINE_HELM ? 500 : undefined);
    await use(f, 0, 1);
    assert.deepEqual(held(f), [to]);
    await click(f, 1, "Restore");
    await h.choose(f, "No.");
    assert.deepEqual(held(f), [to], "No leaves it");
    await click(f, 1, "Restore");
    await h.choose(f, "Yes.");
    assert.deepEqual(held(f), [from], "the mutagen does not come back");
    assert.equal(items(f)[1].getMetaValue(SCALES) ?? 0, from === I.SERPENTINE_HELM ? 500 : 0);
  }
});

test("a mutagen does nothing to a helm that already has a colour", async (t) => {
  const f = h.actor(t, { at: AT, items: [I.MAGMA_MUTAGEN, I.TANZANITE_HELM] });
  await use(f, 1, 0);
  assert.deepEqual(held(f), [I.MAGMA_MUTAGEN, I.TANZANITE_HELM]);
});

test("Toggle-colour swaps the Soul cape's two colours, and back", async (t) => {
  const f = h.actor(t, { at: AT, items: [I.SOUL_CAPE] });
  await click(f, 0, "Toggle-colour");
  assert.deepEqual(held(f), [I.SOUL_CAPE_3]);
  await click(f, 0, "Toggle-colour");
  assert.deepEqual(held(f), [I.SOUL_CAPE]);
});

test("a worn Soul cape changes colour too", (t) => {
  const f = h.actor(t, { at: AT });
  const { Item, Equipment } = h.core, worn = f.player.getEquipment();
  worn.setItem(Equipment.CAPE_SLOT, new Item(I.SOUL_CAPE, 1));
  const { PluginManager } = require("../dist/plugins/PluginManager");
  PluginManager.emitItemAction({ player: f.player, item: worn.getItems()[Equipment.CAPE_SLOT], itemId: I.SOUL_CAPE, slot: Equipment.CAPE_SLOT,
    clickType: 2, interfaceId: Equipment.INVENTORY_INTERFACE_ID, handled: false });
  assert.equal(worn.getItems()[Equipment.CAPE_SLOT].getId(), I.SOUL_CAPE_3);
});
