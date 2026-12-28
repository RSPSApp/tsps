// Run after `yarn build`: node --test tests/unbankable-rewards.test.cjs
// The experience lamps and books the Wiki lists as not bankable, by real clicks in the bank and the deposit box, with
// every plugin loaded.
const assert = require("node:assert/strict");
const { before, after, test } = require("node:test");
const World = require("./helpers/boss-world.cjs");

const ONE = "A magical force prevents you from banking this item!";
const SOME = "Some of your items cannot be stored in the bank.";
const NONE = "Your items cannot be stored in the bank.";
const BANK = 12, BANK_ITEMS = 12, DEPOSIT_INVENTORY = 47, BANK_SIDE = 15, SIDE_ITEMS = 3, BOX_ITEMS = 24, BOX_INVENTORY = 31;
const LAMP = 2528, BOOK = 11640, LOBSTER = 379;

let core, Bank;
before(async () => {
  ({ core } = await World.start([[3222, 3218]]));
  ({ Bank } = core);
});
after(() => World.stop());

const carried = (it, id) => it.getInventory().getAmount(id);
const banked = (it, id) => [0, 1, 2, 3, 4, 5, 6, 7, 8, 9].reduce((sum, tab) => sum + it.getBank(tab).getAmount(id), 0);

/** A player carrying `ids`, one to a slot, with the bank or a deposit box open. */
function at(t, box, ids, kept = []) {
  const it = World.player(t, [3222, 3218, 0]);
  ids.forEach((id, slot) => it.getInventory().setItem(slot, new core.Item(id, 1)));
  for (const id of kept) it.getBank(0).add(new core.Item(id, 1), false);
  if (box) core.PluginManager.emitCustomEvent("bank:open-deposit-box", { player: it });
  else it.getBank(0).open();
  assert.equal(it.getInterfaceId(), box ? Bank.DEPOSIT_BOX_INTERFACE_ID : BANK);
  it.messages.length = 0;
  return it;
}
async function click(it, group, child, slot, options) {
  await World.click(it, group, child, slot, options);
  World.tick(1);
}
const depositSlot = (it, box, slot, itemId) =>
  box ? click(it, Bank.DEPOSIT_BOX_INTERFACE_ID, BOX_ITEMS, slot, { op: 2, itemId }) : click(it, BANK_SIDE, SIDE_ITEMS, slot, { op: 2, itemId });
const depositAll = (it, box) => box ? click(it, Bank.DEPOSIT_BOX_INTERFACE_ID, BOX_INVENTORY, -1) : click(it, BANK, DEPOSIT_INVENTORY, -1);

for (const [where, box] of [["the bank", false], ["a deposit box", true]]) {
  test(`${where}: one lamp or book is refused, a lobster is not`, async (t) => {
    const it = at(t, box, [LAMP, BOOK, LOBSTER]);
    await depositSlot(it, box, 0, LAMP);
    await depositSlot(it, box, 1, BOOK);
    await depositSlot(it, box, 2, LOBSTER);
    assert.deepEqual([carried(it, LAMP), carried(it, BOOK), carried(it, LOBSTER)], [1, 1, 0]);
    assert.deepEqual([banked(it, LAMP), banked(it, BOOK), banked(it, LOBSTER)], [0, 0, 1]);
    assert.deepEqual(it.messages, [ONE, ONE]);
  });

  test(`${where}: Deposit inventory takes the rest and says so once`, async (t) => {
    const it = at(t, box, [LOBSTER, LAMP, LOBSTER, LAMP, BOOK, LOBSTER]);
    await depositAll(it, box);
    assert.deepEqual([carried(it, LAMP), carried(it, BOOK), carried(it, LOBSTER)], [2, 1, 0]);
    assert.deepEqual([banked(it, LAMP), banked(it, LOBSTER)], [0, 3]);
    assert.deepEqual(it.messages, [SOME]);
    it.messages.length = 0;
    await depositAll(it, box);
    assert.deepEqual([carried(it, LAMP), it.messages], [2, [NONE]]);
  });
}

for (const [where, box] of [["the bank", false], ["a deposit box", true]]) {
  test(`${where}: some of the items, also with the lamp behind the ones that are banked (rsprox 242/900174 tick 5653)`, async (t) => {
    const it = at(t, box, [LOBSTER, LOBSTER, LAMP]);
    await depositAll(it, box);
    assert.deepEqual([carried(it, LAMP), carried(it, LOBSTER), banked(it, LOBSTER)], [1, 0, 2]);
    assert.deepEqual(it.messages, [SOME]);
  });
}

for (const [where, box] of [["the bank", false], ["a deposit box", true]]) {
  test(`${where}: with the first lamp in a locked slot, the line is said for the next one`, async (t) => {
    const it = at(t, box, [LAMP, BOOK, LOBSTER, LAMP]);
    core.PluginManager.emitCustomEvent("bank:set-deposit-locks", { player: it, locks: 0b1 });
    await depositAll(it, box);
    assert.deepEqual([carried(it, LAMP), carried(it, BOOK), carried(it, LOBSTER)], [2, 1, 0]);
    assert.deepEqual(it.messages, [SOME]);
    it.messages.length = 0;
    core.PluginManager.emitCustomEvent("bank:set-deposit-locks", { player: it, locks: 0b1011 });
    await depositAll(it, box);
    assert.deepEqual(it.messages, [], "every slot locked: nothing is asked for");
  });
}

test("a lamp banked before comes out, and does not go back", async (t) => {
  const it = at(t, false, [LOBSTER], [LAMP]);
  assert.equal(banked(it, LAMP), 1);
  await click(it, BANK, BANK_ITEMS, 0, { op: 2, itemId: LAMP });
  assert.deepEqual([carried(it, LAMP), banked(it, LAMP)], [1, 0]);
  await depositSlot(it, false, it.getInventory().getSlotForItemId(LAMP), LAMP);
  assert.deepEqual([carried(it, LAMP), banked(it, LAMP)], [1, 0]);
});

test("every listed item is an experience lamp or book, and is refused once", (t) => {
  const { UNBANKABLE } = require("../plugins/items/UnbankableRewards.plugin");
  const it = at(t, false, []);
  for (const id of Object.keys(UNBANKABLE).map(Number)) {
    assert.match(core.ItemDefinition.forId(id).getName(), /lamp|^Book of|^Tome of|^Training manual$|^Dark relic$/i, String(id));
    it.messages.length = 0;
    assert.equal(core.PluginManager.emitCanBankItem(it, new core.Item(id, 1)), false);
    assert.deepEqual(it.messages, [ONE], String(id));
  }
});

test("A Taste of Hope's tome and the dark relic: Deposit-1 refuses them", async (t) => {
  const it = at(t, false, [22415, 21027]);
  await depositSlot(it, false, 0, 22415);
  await depositSlot(it, false, 1, 21027);
  assert.deepEqual([carried(it, 22415), carried(it, 21027), banked(it, 22415), banked(it, 21027)], [1, 1, 0, 0]);
  assert.deepEqual(it.messages, [ONE, ONE]);
});

test("the lamps the Wiki says can be banked still can", (t) => {
  const it = at(t, false, []);
  for (const id of [6543, 7498, 10586, 10889, 11157]) assert.notEqual(core.PluginManager.emitCanBankItem(it, new core.Item(id, 1)), false, String(id));
});
