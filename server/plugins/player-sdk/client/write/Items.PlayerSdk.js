"use strict";

// The `write` group. One class per core it is installed on (Install.PlayerSdk.js joins them).
// Topic: Items

const { Messages, pickByName } = require("../../runtime/Sdk.PlayerSdk").shared;

// Installed on PlayerSDK by Sdk.PlayerSdk.js, which holds the class, its state and its shared helpers.
class SdkWriteItems {
  /** Click an inventory option (Eat, Wield, Bury, ...; default the first) on the item in `slot`. */
  sendUseItem(slot, option = 1) {
    return this.send(Messages.inventoryOption(this.player(), slot, option));
  }

  /** An inventory option's submenu entry (Rub → a teleport destination). */
  sendUseItemSubOption(slot, option, subOption) {
    const item = Messages.inventoryItem(this.player(), slot);
    return this.send(Messages.inventorySubOption(this.core, item.getId(), slot, option, subOption));
  }

  /** Click the worn item in equipment `slot` (Remove). */
  sendUseEquipmentItem(slot) {
    return this.send(Messages.unequip(this.player(), slot));
  }

  /** Click Drop on an inventory slot. */
  sendDropItem(slot) {
    return this.send(Messages.dropItem(this.player(), slot));
  }

  /** Use an inventory slot on another. */
  sendUseItemOnItem(slot, targetSlot) {
    return this.send(Messages.useItemOn(this.player(), slot, { kind: "inventory", slot: targetSlot }));
  }

  /** Use an inventory slot on a map object. */
  sendUseItemOnLoc(slot, x, y, id) {
    return this.send(Messages.useItemOn(this.player(), slot, { kind: "loc", id, x, y }));
  }

  /** Use an inventory slot on an NPC. */
  sendUseItemOnNpc(slot, index) {
    return this.send(Messages.useItemOn(this.player(), slot, { kind: "npc", index }));
  }

  /** Use an inventory slot on a player. */
  sendUseItemOnPlayer(slot, index) {
    return this.send(Messages.useItemOn(this.player(), slot, { kind: "player", index }));
  }

  /** Use an inventory slot on a ground item. */
  sendUseItemOnGroundItem(slot, x, y, itemId) {
    return this.send(Messages.useItemOn(this.player(), slot, { kind: "ground", id: itemId, x, y }));
  }

  /** Make `amount` (1-28) of a production menu item, by its index or a name pattern. */
  sendMakeItem(item, amount = Messages.CREATION_MENU_MAX_QUANTITY) {
    const menu = this.getCreationMenu();
    if (!menu) throw new Error("No production menu is open");
    const entry = typeof item === "number" ? menu.items[item] : pickByName(menu.items, item);
    if (!entry) throw new Error(`The menu has no ${item}; it offers ${menu.items.map((i) => i.name).join(", ")}`);
    return this.send(Messages.creationMenuPick(entry.index, amount));
  }

  /** Drag an inventory item onto another slot (they swap places). */
  sendMoveInventoryItem(from, to, widgetId) {
    return this.send(Messages.inventoryMove(from, to, widgetId));
  }
}

module.exports = { Sdk: SdkWriteItems };
