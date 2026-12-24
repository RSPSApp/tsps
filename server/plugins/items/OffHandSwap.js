"use strict";

/** Swap on a tool that has an off-hand copy, such as the bruma torch. */

/** The refusal of an equip that needs more room in the pack: rsprox 227/00075 tick 12292, 226/01637 tick 6870. */
const NO_SPACE = "You don't have enough free inventory space to do that.";

/**
 * "Swap" turns a tool into its other copy: in the same slot of the pack, or in the other hand. It does nothing at 0
 * hitpoints, and a worn tool stays in its hand while a trade is open, as for Remove (NetworkBuilder).
 */
function offHandSwap(core, { player, item, slot, itemId, interfaceId }, mainHand, offHand) {
  if (itemId !== mainHand && itemId !== offHand) return false;
  if (player.getHitpoints() <= 0) return true;
  const tool = new core.Item(itemId === mainHand ? offHand : mainHand, 1, item?.getMeta());
  if (interfaceId === core.Equipment.INVENTORY_INTERFACE_ID) {
    return player.getStatus() === core.PlayerStatus.TRADING || swapHands(core, player, slot, tool);
  }
  player.getInventory().setItem(slot, tool).refreshItems();
  return true;
}

/**
 * A worn tool moves to the other hand (update post "Slayer Partners", 14 August 2024: Swap works "from both the
 * Inventory and the Equipment tab", and its clip). What that hand held goes to the first free slot of the pack, with
 * its own sound: rsprox 233/03263 tick 106, a dragon axe making way for the off-hand torch. Ours: a pack without
 * room refuses as an equip does, and a move into an empty hand plays no sound.
 */
function swapHands(core, player, slot, tool) {
  const { Equipment, EquipmentSounds, EquipPacketListener, PluginManager, BonusManager, Flag, Item, Sounds } = core;
  const equipment = player.getEquipment();
  const hand = slot === Equipment.WEAPON_SLOT ? Equipment.SHIELD_SLOT : Equipment.WEAPON_SLOT;
  if (PluginManager.emitCanUnequip(player, slot, equipment.getItems()[slot]) === false ||
    PluginManager.emitCanEquip(player, hand, tool) === false) return true;
  // Read after onCanEquip, whose rules may empty a hand.
  const displaced = equipment.isSlotOccupied(hand) ? equipment.getItems()[hand] : null;
  const inventory = player.getInventory();
  if (displaced) {
    if (PluginManager.emitCanUnequip(player, hand, displaced, tool) === false) return true;
    if (inventory.getAddableAmount(displaced) < displaced.getAmount()) {
      player.sendMessage(NO_SPACE);
      return true;
    }
  }
  equipment.setItem(slot, new Item(-1, 0));
  equipment.setItem(hand, tool);
  if (displaced) inventory.add(displaced, false);
  EquipPacketListener.resetWeapon(player, true);
  BonusManager.update(player);
  if (displaced) inventory.refreshItems();
  equipment.refreshItems();
  player.getUpdateFlag().flag(Flag.APPEARANCE);
  if (displaced) Sounds.sendSound(player, EquipmentSounds.soundFor(displaced.getDefinition()));
  return true;
}

module.exports = { offHandSwap };
