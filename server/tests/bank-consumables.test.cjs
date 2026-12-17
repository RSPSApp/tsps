// Run after `yarn build`: node --test tests/bank-consumables.test.cjs
const assert = require("node:assert/strict");
const path = require("node:path");
const { before, test } = require("node:test");
require("../dist/Server").Server.installProductionPathResolver();

const { CacheDefinitions } = require("../dist/game/cache/CacheDefinitions");
const { CachePipeline } = require("../dist/game/cache/CachePipeline");
const { Player } = require("../dist/game/entity/impl/player/Player");
const { Item } = require("../dist/game/model/Item");
const { Bank } = require("../dist/game/model/container/impl/Bank");
const { InterfaceActionClickOpcode } = require("../dist/net/packet/impl/InterfaceActionClickOpcode");
const { PluginManager } = require("../dist/plugins/PluginManager");
const { ItemIdentifiers: I } = require("../dist/util/ItemIdentifiers");

before(async () => {
  await CachePipeline.initialize();
  PluginManager.loadFromDirectory(path.resolve(__dirname, "../plugins"));
});

function customer(t) {
  const player = new Player(null);
  t.mock.method(player, "getSession", () => ({ sendClientPacket: () => true }));
  t.mock.method(player, "performAnimation", () => {});
  player.setHitpoints(3);
  player.setRunEnergy(20);
  return player;
}

const bankSide = (player, slot, itemId) => Bank.handleWidgetAction(player, {
  groupId: Bank.SIDE_INTERFACE_ID, childId: Bank.SIDE_ITEMS_CHILD,
  buttonNum: Bank.SIDE_ITEM_OP, slot, itemId,
});
const depositBox = (player, slot, itemId) => InterfaceActionClickOpcode.handle(
  player, (Bank.DEPOSIT_BOX_INTERFACE_ID << 16) | 24, Bank.SIDE_ITEM_OP, { slot, itemId },
);

test("withdrawing Bread adds Eat and eating it leaves the bank open", (t) => {
  const player = customer(t);
  player.getBank(0).add(new Item(I.BREAD, 1), false).open();
  const sender = player.getPacketSender();
  assert.equal(sender.getVarp(Bank.SIDE_CONSUME_OPS_VARP), 0);
  assert.equal(Bank.handleWidgetAction(player, {
    groupId: Bank.MAIN_INTERFACE_ID, childId: Bank.ITEMS_CHILD,
    buttonNum: 1, slot: 0, itemId: I.BREAD,
  }), true);
  assert.equal(sender.getVarp(Bank.SIDE_CONSUME_OPS_VARP), 1);

  assert.equal(bankSide(player, 0, I.BREAD), true);
  assert.equal(player.getInventory().getAmount(I.BREAD), 0);
  assert.equal(player.getHitpoints(), 8);
  assert.equal(Bank.isOpen(player), true);
  assert.equal(sender.getVarp(Bank.SIDE_CONSUME_OPS_VARP), 0);
});

for (const [name, isBank, click] of [["bank", true, bankSide], ["deposit box", false, depositBox]]) {
  test(`${name} Drink validates the slot and setting, restores energy and leaves the interface open`, (t) => {
    const player = customer(t);
    const inventory = player.getInventory();
    inventory.setItem(4, new Item(I.ENERGY_POTION_3_, 1));
    inventory.setItem(5, new Item(I.BREAD, 1));
    inventory.setItem(6, new Item(I.COINS, 1));
    const sender = player.getPacketSender();
    const openInterface = t.mock.method(sender, "sendSubInterface");
    if (isBank) {
      player.getBank(0).open();
      const side = openInterface.mock.calls.find(({ arguments: args }) => args[1] === Bank.SIDE_INTERFACE_ID);
      assert.equal(side.arguments[3].varps[Bank.SIDE_CONSUME_OPS_VARP], (1 << 4) | (1 << 5));
      inventory.refreshItems();
    } else {
      PluginManager.emitCustomEvent("bank:open-deposit-box", { player });
    }
    const interfaceId = isBank ? Bank.MAIN_INTERFACE_ID : Bank.DEPOSIT_BOX_INTERFACE_ID;
    assert.equal(player.getInterfaceId(), interfaceId);
    assert.equal(sender.getVarp(Bank.SIDE_CONSUME_OPS_VARP), (1 << 4) | (1 << 5));

    assert.equal(click(player, 4, I.BREAD), true, "stale item id is ignored");
    const hideOptions = CacheDefinitions.getVarbitId("bank_hidesideops");
    sender.sendVarbit(hideOptions, 1);
    assert.equal(click(player, 4, I.ENERGY_POTION_3_), true);
    assert.equal(inventory.forSlot(4).getId(), I.ENERGY_POTION_3_);
    assert.equal(player.getRunEnergy(), 20);

    sender.sendVarbit(hideOptions, 0);
    assert.equal(click(player, 4, I.ENERGY_POTION_3_), true);
    assert.equal(inventory.forSlot(4).getId(), I.ENERGY_POTION_2_);
    assert.equal(player.getRunEnergy(), 35);
    assert.equal(player.getInterfaceId(), interfaceId);

  });
}

test("eating Bread leaves the deposit box open and clears the slot's Eat option", (t) => {
  const player = customer(t);
  player.getInventory().setItem(5, new Item(I.BREAD, 1));
  PluginManager.emitCustomEvent("bank:open-deposit-box", { player });
  assert.equal(depositBox(player, 5, I.BREAD), true);
  assert.equal(player.getHitpoints(), 8);
  assert.equal(player.getInterfaceId(), Bank.DEPOSIT_BOX_INTERFACE_ID);
  assert.equal(player.getPacketSender().getVarp(Bank.SIDE_CONSUME_OPS_VARP), 0);
});
