const assert = require("node:assert/strict");
const { before, after, test } = require("node:test");
const World = require("./helpers/boss-world.cjs");
require("../dist/Server").Server.installProductionPathResolver();
const { MovementQueue } = require("../dist/game/model/movement/MovementQueue");
const { Inventory } = require("../dist/game/model/container/impl/Inventory");
let core, Bank;
before(async () => {
  ({ core } = await World.start());
  Bank = core.Bank;
});
after(() => World.stop());

const FAMILIES = [
  { name: "Sanguinesti staff", base: 22323, form: 22481, display: 22480, meta: { "sanguinesti-staff-charges": 73 } },
  { name: "Cowbell amulet", base: 33104, form: 33103, display: 33105, meta: { "cowbell-amulet:charges": 37 } },
  { name: "Onions", base: 5458, form: 5444, display: 13751, meta: {} },
];

function banker(t) {
  const p = World.player(t, [3185, 3436]);
  assert.ok(p.getInventory() instanceof Inventory);
  assert.ok(p.getMovementQueue() instanceof MovementQueue);
  p.setPlaceholders(true);
  p.getBank(0).open();
  assert.ok(Bank.isOpen(p));
  return p;
}
async function action(p, groupId, childId, itemId, slot, option) {
  await World.send(p, { type: "widget_action", groupId, childId, widgetId: (groupId << 16) | childId,
    itemId, slot, buttonNum: 1, option });
  p.client.processTurnPackets();
}
async function withdraw(p, id, option = "Withdraw-All") {
  const slot = Bank.layout(p).findIndex(({ item }) => item.getId() === id && item.getAmount() > 0);
  assert.ok(slot >= 0, `bank contains ${id}`);
  await action(p, Bank.MAIN_INTERFACE_ID, Bank.ITEMS_CHILD, id, slot, option);
}
async function deposit(p, id) {
  await action(p, Bank.SIDE_INTERFACE_ID, Bank.SIDE_ITEMS_CHILD, id,
    p.getInventory().getSlotForItemId(id), "Deposit-All");
}

for (const family of FAMILIES) {
  test(`${family.name}: native withdraw and deposit reuse the family placeholder`, async (t) => {
    const p = banker(t), bank = p.getBank(0);
    bank.add(new core.Item(family.form, 2), false);
    await withdraw(p, family.form);
    assert.equal(p.getInventory().getAmount(family.form), 2);
    assert.equal(bank.getValidItems().length, 1);
    assert.equal(bank.getItems()[0].getId(), family.base);
    assert.equal(bank.getItems()[0].getAmount(), 0);
    assert.equal(Bank.displayItemId(bank.getItems()[0]), family.display);
    await deposit(p, family.form);
    assert.equal(bank.getValidItems().length, 1);
    assert.equal(bank.getItems()[0].getId(), family.form);
    assert.equal(bank.getItems()[0].getAmount(), 2);
    assert.equal(p.getInventory().getAmount(family.form), 0);
  });
}

for (const family of FAMILIES) {
  test(`${family.name}: last-slot placeholder is reused at full bank capacity`, async (t) => {
    const p = banker(t), bank = p.getBank(0), capacity = Bank.getCapacity(p);
    for (let slot = 0; slot < capacity - 1; slot++) bank.setItem(slot, new core.Item(core.ItemIdentifiers.BANK_FILLER, 1));
    const slot = capacity - 1;
    bank.setItem(slot, new core.Item(family.form, 2));
    assert.equal(Bank.freeSlots(p), 0);
    await withdraw(p, family.form, "Withdraw-1");
    assert.equal(bank.getItems()[slot].getId(), family.form);
    assert.equal(bank.getItems()[slot].getAmount(), 1);
    await withdraw(p, family.form);
    assert.equal(bank.getItems()[slot].getId(), family.base);
    assert.equal(bank.getItems()[slot].getAmount(), 0);
    assert.equal(Bank.displayItemId(bank.getItems()[slot]), family.display);
    assert.equal(Bank.freeSlots(p), 0);
    p.getInventory().adds(995, 1);
    await deposit(p, 995);
    assert.equal(p.getInventory().getAmount(995), 1, "unreserved item stays in the inventory");
    await deposit(p, family.form);
    assert.equal(bank.getItems()[slot].getId(), family.form);
    assert.equal(bank.getItems()[slot].getAmount(), 2);
    assert.equal(Bank.usedSlots(p), capacity);
    assert.equal(p.getInventory().getAmount(family.form), 0);
  });

  test(`${family.name}: native toggle and cross-tab duplicate handling`, async (t) => {
    const p = banker(t);
    p.getBank(0).add(new core.Item(family.form, 1), false);
    await action(p, Bank.MAIN_INTERFACE_ID, Bank.PLACEHOLDER_CHILD, -1, -1);
    assert.equal(p.isPlaceholders(), false);
    await withdraw(p, family.form);
    assert.equal(p.getBank(0).getValidItems().length, 0);
    await action(p, Bank.MAIN_INTERFACE_ID, Bank.PLACEHOLDER_CHILD, -1, -1);
    assert.equal(p.isPlaceholders(), true);
    await deposit(p, family.form);
    p.getBank(1).add(new core.Item(family.base, 1, family.meta), false);
    p.getBank(1).adds(995, 1);
    await withdraw(p, family.form);
    await withdraw(p, family.base);
    const placeholders = Array.from({ length: Bank.BANK_SEARCH_TAB_INDEX }, (_, tab) => p.getBank(tab))
      .flatMap((tab) => tab.getValidItems()).filter((item) => item.getAmount() === 0);
    assert.equal(placeholders.length, 1);
    assert.equal(placeholders[0].getId(), family.base);
    assert.equal(p.getInventory().getAmount(family.form), 1);
    assert.equal(p.getInventory().getAmount(family.base), 1);
    assert.ok(p.messages.includes("You already have a placeholder for that item."));
    await deposit(p, family.base);
    assert.equal(p.getBank(0).getItems()[0].getId(), family.base);
    assert.equal(p.getBank(0).getItems()[0].getAmount(), 1);
    assert.deepEqual(p.getBank(0).getItems()[0].getMeta(), family.meta);
  });
}

for (const family of FAMILIES.filter(({ name }) => name !== "Onions")) {
  test(`${family.name}: differently charged copies keep metadata through native banking`, async (t) => {
    const p = banker(t), bank = p.getBank(0);
    const key = Object.keys(family.meta)[0];
    const metas = [{ [key]: 1 }, family.meta];
    for (const meta of metas) bank.add(new core.Item(family.base, 1, meta), false);
    for (let i = 0; i < metas.length; i++) await withdraw(p, family.base, "Withdraw-1");
    assert.deepEqual(p.getInventory().getValidItems().map((item) => item.getMeta()), metas);
    assert.equal(bank.getValidItems().filter((item) => item.getAmount() === 0).length, 1);
    await deposit(p, family.base);
    assert.deepEqual(bank.getValidItems().map((item) => [item.getId(), item.getAmount(), item.getMeta()]),
      metas.map((meta) => [family.base, 1, meta]));
    assert.equal(p.getInventory().getAmount(family.base), 0);
  });
}

for (const family of FAMILIES.filter(({ name }) => name !== "Onions")) {
  for (const live of [0, 1]) test(`${family.name}: full bank matches each Deposit-All copy with the live stack in tab ${live}`, async (t) => {
    const p = banker(t), reserved = 1 - live;
    const key = Object.keys(family.meta)[0];
    const low = { [key]: 1 };
    p.getBank(live).add(new core.Item(family.base, 1, low), false);
    p.getBank(reserved).add(new core.Item(family.form, 1), false);
    await withdraw(p, family.form);
    assert.equal(Bank.displayItemId(p.getBank(reserved).getItems()[0]), family.display);
    for (let slot = 1; slot < Bank.getCapacity(p) - 1; slot++) {
      p.getBank(0).setItem(slot, new core.Item(core.ItemIdentifiers.BANK_FILLER, 1));
    }
    assert.equal(Bank.freeSlots(p), 0);
    for (const meta of [low, family.meta, { [key]: 2 }]) p.getInventory().add(new core.Item(family.base, 1, meta), false);
    await deposit(p, family.base);
    const copies = container => container.getValidItems().filter(item => item.getId() === family.base)
      .map(item => [item.getAmount(), item.getMeta()]);
    assert.deepEqual(copies(p.getBank(live)), [[2, low]]);
    assert.deepEqual(copies(p.getBank(reserved)), [[1, family.meta]]);
    assert.deepEqual(copies(p.getInventory()), [[1, { [key]: 2 }]]);
    assert.equal(p.getInventory().getAmount(family.form), 1);
    assert.equal(Bank.freeSlots(p), 0);
  });
}

for (const family of FAMILIES) {
  test(`${family.name}: server search takes the displayed stack past a family placeholder`, async (t) => {
    const p = banker(t);
    p.getBank(0).add(new core.Item(family.form, 1), false);
    await withdraw(p, family.form);
    const charged = family.name !== "Onions";
    const other = { [Object.keys(family.meta)[0]]: 1 };
    if (charged) p.getBank(1).add(new core.Item(family.base, 1, other), false);
    p.getBank(1).add(new core.Item(family.base, 2, family.meta), false);
    Bank.search(p, family.name.toLowerCase());
    const search = p.getBank(Bank.BANK_SEARCH_TAB_INDEX);
    const slot = charged ? 1 : 0;
    assert.deepEqual(search.getItems()[slot].getMeta(), family.meta);
    Bank.withdraw(p, family.base, slot, -1, Bank.BANK_SEARCH_TAB_INDEX);
    const copies = container => container.getValidItems().filter(item => item.getId() === family.base)
      .map(item => [item.getAmount(), item.getMeta()]);
    assert.deepEqual(copies(p.getInventory()), [[1, family.meta], [1, family.meta]]);
    assert.deepEqual(copies(p.getBank(1)), charged ? [[1, other]] : []);
    assert.deepEqual(copies(search), charged ? [[1, other]] : []);
    assert.equal(Bank.displayItemId(p.getBank(0).getItems()[0]), family.display);
  });
}
