// Run after `yarn build`: node --test tests/coal-bag-bank.test.cjs
//
// The coal bag's op in the bank and the deposit box: Fill with coal in the inventory, Empty without, and the lines of
// both (docs/storage-items.md). Real clicks on the two interfaces.
const assert = require("node:assert/strict");
const { before, after, test } = require("node:test");
const World = require("./helpers/boss-world.cjs");
const Storage = require("../plugins/items/storage/Common.StorageItems");

const FILL_LABELS = 264; // if4: one bit per slot whose op reads Fill
let core, Bank, BAG, OPEN_BAG, COAL;
before(async () => {
  ({ core } = await World.start([[3222, 3218]]));
  ({ Bank } = core);
  ({ COAL_BAG_2: BAG, OPEN_COAL_BAG: OPEN_BAG, COAL } = core.ItemIdentifiers);
});
after(() => World.stop());

const family = () => Storage.FAMILIES.get("coal-bag");
const held = (it) => Storage.total(it, family());
const banked = (it) => it.getBank(Bank.getTabForItem(it, COAL)).getAmount(COAL);

const PLACES = {
  bank: { open: (it) => it.getBank(0).open(), click: (it, slot, itemId) => World.click(it, Bank.SIDE_INTERFACE_ID, Bank.SIDE_ITEMS_CHILD, slot, { op: 9, itemId }) },
  "deposit box": {
    open: (it) => core.PluginManager.emitCustomEvent("bank:open-deposit-box", { player: it }),
    click: (it, slot, itemId) => World.click(it, Bank.DEPOSIT_BOX_INTERFACE_ID, 24, slot, { op: 9, itemId }),
  },
};

for (const [place, { open, click }] of Object.entries(PLACES)) {
  for (const bag of ["BAG", "OPEN_BAG"]) {
    test(`${place}, ${bag === "BAG" ? "closed" : "open"} bag: empties into the bank and says so; an empty one says it is empty; coal carried goes in`, async (t) => {
      const id = bag === "BAG" ? BAG : OPEN_BAG;
      const it = World.player(t, [3222, 3218, 0]);
      const inventory = it.getInventory();
      inventory.setItem(3, new core.Item(id, 1));
      open(it);
      const use = async () => {
        it.messages.length = 0;
        await click(it, 3, id);
        World.tick(1);
        return it.messages;
      };
      const labels = () => it.getPacketSender().getVarp(FILL_LABELS);
      for (const [coal, line] of [[1, "one piece"], [27, "27 pieces"]]) {
        const before = banked(it);
        Storage.store(it, family(), COAL, coal);
        assert.equal(labels(), 0);
        assert.deepEqual(await use(), ["The coal bag is now empty."], "227/910554 t20422 (bank), t296 (deposit box)");
        assert.deepEqual([held(it), banked(it) - before], [0, coal]);
        inventory.adds(COAL, coal);
        open(it);
        assert.equal(labels(), 1 << 3);
        assert.deepEqual(await use(), [`The coal bag contains ${line} of coal.`], "243/923607 t6412");
        assert.deepEqual([held(it), inventory.getAmount(COAL)], [coal, 0]);
        assert.equal(labels(), 0);
        await use();
      }
      assert.deepEqual(await use(), ["The coal bag is empty."]);
      assert.equal(banked(it), 56);
    });
  }

  test(`${place}: a bank without room for all of it leaves the rest in the bag`, async (t) => {
    const it = World.player(t, [3222, 3218, 0]);
    it.getInventory().setItem(0, new core.Item(BAG, 1));
    it.getBank(0).add(new core.Item(COAL, 0x7fffffff - 5), false);
    Storage.store(it, family(), COAL, 7);
    open(it);
    it.messages.length = 0;
    await click(it, 0, BAG);
    World.tick(1);
    assert.deepEqual(it.messages.slice(-1), ["The coal bag still contains 2 pieces of coal."]);
    assert.deepEqual([held(it), banked(it)], [2, 0x7fffffff]);
  });
}

test("the bank's Empty containers button says it for a bag that had coal, and nothing for an empty one", (t) => {
  const it = World.player(t, [3222, 3218, 0]);
  it.getInventory().setItem(0, new core.Item(BAG, 1));
  Storage.store(it, family(), COAL, 9);
  it.getBank(0).open();
  it.messages.length = 0;
  for (let i = 0; i < 2; i++) core.PluginManager.emitCustomEvent("bank:empty-containers", { player: it });
  assert.deepEqual(it.messages, ["The coal bag is now empty."]);
  assert.equal(banked(it), 9);
});
