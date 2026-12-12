/** Weapon poison and reusable cleaning cloth: https://oldschool.runescape.wiki/w/Weapon_poison. */
const families = require('./data/weapon-poison.json').families;
let core;
const byClean = new Map();
const byPoisoned = new Map();

function initialize(apiCore) {
  core = apiCore;
  byClean.clear();
  byPoisoned.clear();
  for (const { items } of families) {
    byClean.set(items[0], items);
    for (const id of items.slice(1)) byPoisoned.set(id, items[0]);
  }
}

function poisonPotions() {
  const I = core.ItemIdentifiers;
  return [I.WEAPON_POISON, I.WEAPON_POISON_PLUS_, I.WEAPON_POISON_PLUS_PLUS_];
}

function coatingResult(weaponId, reagentId) {
  if (reagentId === core.ItemIdentifiers.CLEANING_CLOTH) return byPoisoned.get(weaponId);
  const tier = poisonPotions().indexOf(reagentId);
  return tier < 0 ? undefined : byClean.get(weaponId)?.[tier + 1];
}

function preservesInstance(event) {
  if (event.action === 'use' && core && event.reagent
    && coatingResult(event.item.getId(), event.reagent.getId()) !== undefined) event.preserves = true;
}

function useCoating(event) {
  const I = core.ItemIdentifiers;
  const potions = poisonPotions();
  const left = potions.includes(event.usedItemId) || event.usedItemId === I.CLEANING_CLOTH;
  const reagent = left ? event.usedItem : event.usedWithItem;
  const weapon = left ? event.usedWithItem : event.usedItem;
  const reagentSlot = left ? event.usedItemSlot : event.usedWithItemSlot;
  const weaponSlot = left ? event.usedWithItemSlot : event.usedItemSlot;
  const clean = reagent?.getId() === I.CLEANING_CLOTH;
  const result = coatingResult(weapon?.getId(), reagent?.getId());
  if (result === undefined) return;
  const inventory = event.player.getInventory();
  if (inventory.getItems()[reagentSlot] !== reagent || inventory.getItems()[weaponSlot] !== weapon ||
    reagentSlot === weaponSlot || reagent.getAmount() !== 1 || !Number.isInteger(weapon.getAmount()) || weapon.getAmount() < 1) return;
  const stackable = weapon.getDefinition().isStackable();
  if (!stackable && weapon.getAmount() !== 1) return;
  event.handled = true;
  if (!clean && (reagent.isPresetItem() || reagent.isUntradeable() || reagent.isUnbankable())) {
    event.player.sendMessage('You cannot use restricted poison to coat equipment.');
    return;
  }
  const amount = clean ? weapon.getAmount() : Math.min(weapon.getAmount(), stackable ? 5 : 1);
  const output = new core.Item(result, amount, weapon.getMeta());
  const matching = stackable && inventory.getItems().some(item => item.getId() === result &&
    JSON.stringify(item.getMeta()) === JSON.stringify(output.getMeta()));
  if ((amount < weapon.getAmount() || matching) && inventory.getAddableAmount(output) < amount) {
    event.player.sendMessage("You don't have enough inventory space to do that.");
    return;
  }
  if (amount === weapon.getAmount() && !matching) weapon.setId(result);
  else {
    inventory.deleteAtSlot(weaponSlot, amount, false);
    inventory.add(output, false);
  }
  // The emptied vial occupies the original potion slot; a cleaning cloth is reusable.
  if (!clean) reagent.setId(I.VIAL);
  inventory.refreshItems();
  event.player.sendMessage(clean ? 'You wipe the poison off your weapon.' : 'You apply poison to your weapon.');
}

module.exports = {
  name: 'WeaponPoison',
  description: 'Lets weapon poison coat melee weapons, darts and arrows, and a cleaning cloth strip the poison off again.',
  members: true,
  register(api) {
    api.onServerStartup(initialize.bind(null, api.core));
    api.onItemOnItem(useCoating, { noted: false });
    api.onCustomEvent('item:preserves-instance', preservesInstance);
  },
};
