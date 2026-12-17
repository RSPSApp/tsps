// Run after `yarn build`: node --test tests/equip-displaces-other-slot-item.test.cjs
//
// Wielding an item into a slot that holds something not worn there itself (rod dust, which a spent Rod of Ivandis
// leaves in the weapon slot and which cannot be equipped) puts that item in the pack, as for any worn item, instead of
// deleting it.
const assert = require('node:assert/strict');
const { test, before } = require('node:test');
const { Server } = require('../dist/Server');
Server.installProductionPathResolver();

const { CachePipeline } = require('../dist/game/cache/CachePipeline');
const { PluginManager } = require('../dist/plugins/PluginManager');
const { Inventory } = require('../dist/game/model/container/impl/Inventory');
const { Equipment } = require('../dist/game/model/container/impl/Equipment');
const { Item } = require('../dist/game/model/Item');
const { ItemDefinition } = require('../dist/game/definition/ItemDefinition');
const { UpdateFlag } = require('../dist/game/model/UpdateFlag');
const { EquipPacketListener } = require('../dist/net/packet/impl/EquipPacketListener');

const I = PluginManager.getCoreApi().ItemIdentifiers;
const ONE_HANDED = I.BRONZE_SHORTSWORD;
const FILLER = I.RAKE;
const MAX = 2147483647;

/** A player carrying `carried` items, the sword to wield in slot 0, wearing `worn` in the weapon slot. */
function player(worn, carried = 28, extra = []) {
  const messages = [];
  const holder = {
    messages,
    getUsername: () => 'equip-displaces-other-slot-item',
    getInterfaceId: () => -1,
    getHitpoints: () => 50,
    isPlayerBot: () => false,
    onEquipmentChanged() {},
    getUpdateFlag: () => new UpdateFlag(),
    getPacketSender: () => new Proxy({}, { get: () => () => {} }),
    getSkillManager: () => ({ getMaxLevel: () => 99, getCombatLevel: () => 126, stopSkillable() {} }),
    getCombat: () => ({ getAutocastSpell: () => null }),
    setSpecialActivated() {},
    sendMessage: (message) => messages.push(message),
  };
  holder.inventory = new Inventory(holder);
  holder.equipment = new Equipment(holder);
  holder.getInventory = () => holder.inventory;
  holder.getEquipment = () => holder.equipment;
  for (let slot = 0; slot < carried; slot++) holder.inventory.setItem(slot, new Item(FILLER, 1));
  holder.inventory.setItem(0, new Item(ONE_HANDED, 1));
  for (const [slot, item] of extra) holder.inventory.setItem(slot, item);
  holder.equipment.setItem(Equipment.WEAPON_SLOT, worn);
  return holder;
}

before(async () => {
  await CachePipeline.initialize(process.cwd());
  // The engine side of wielding (weapon tab, bonuses, autocast) is not under test here.
  PluginManager.getCoreApi().WeaponInterfaceManager.assign = () => {};
  require('../dist/game/content/combat/magic/Autocasting').Autocasting.setAutocast = () => {};
  require('../dist/game/model/equipment/BonusManager').BonusManager.update = () => {};
});

test('rod dust cannot be worn anywhere', () => {
  assert.equal(ItemDefinition.forId(I.ROD_DUST).getEquipmentType().getSlot(), -1);
});

test('wielding a sword over rod dust puts the dust in the pack, in the slot the sword came from', () => {
  const p = player(new Item(I.ROD_DUST, 1));
  EquipPacketListener.equip(p, ONE_HANDED, 0, Inventory.INTERFACE_ID);
  assert.deepEqual(p.messages, []);
  assert.equal(p.equipment.getItems()[Equipment.WEAPON_SLOT].getId(), ONE_HANDED);
  assert.equal(p.inventory.getItems()[0].getId(), I.ROD_DUST, 'nothing is lost, even with a full pack');
});

test('a stack in the slot that the pack cannot take refuses the swap, as for any worn stack', () => {
  const p = player(new Item(I.COINS, 1), 27, [[27, new Item(I.COINS, MAX)]]);
  EquipPacketListener.equip(p, ONE_HANDED, 0, Inventory.INTERFACE_ID);
  assert.deepEqual(p.messages, ['Not enough space in your inventory.']);
  assert.equal(p.equipment.getItems()[Equipment.WEAPON_SLOT].getId(), I.COINS);
  assert.equal(p.inventory.getItems()[0].getId(), ONE_HANDED, 'still carrying the sword');
});
