"use strict";

// The `read` group. One class per core it is installed on (Install.PlayerSdk.js joins them).
// Topic: Items

const Messages = require("../write/Messages.PlayerSdk");
const { WORN_SLOT_IDS, itemsOf } = require("../../runtime/Queries.PlayerSdk").shared;
const { clientEquipment, clientInventory, toRegex } = require("../../runtime/Sdk.PlayerSdk").shared;

// Installed on ClientQueries by Queries.PlayerSdk.js, which holds the class, its state and its shared helpers.
class QueriesReadItems {
  /** The player's inventory slot by slot: `{ id, amount }`, or null for an empty slot. */
  inventory(handle) {
    return this._clientInventory(handle) ?? itemsOf(this._srv(handle)?.getInventory?.());
  }

  /** How many of an item the player holds (stacks and single items together). */
  itemAmount(handle, itemId) {
    const shown = this._clientInventory(handle);
    if (shown) return shown.reduce((total, item) => total + (item?.id === itemId ? item.amount : 0), 0);
    return this._srv(handle)?.getInventory?.()?.getAmount?.(itemId) ?? 0;
  }

  /** The first inventory slot holding the item, or -1. */
  inventorySlot(handle, itemId) {
    const shown = this._clientInventory(handle);
    if (shown) return shown.findIndex((item) => item?.id === itemId);
    return (this._srv(handle)?.getInventory?.()?.getItems?.() ?? []).findIndex((item) => item?.getId?.() === itemId);
  }

  /** Whether every inventory slot is taken. */
  inventoryFull(handle) {
    const shown = this._clientInventory(handle);
    if (shown) return shown.every((item) => item != null);
    return this._srv(handle)?.getInventory?.()?.isFull?.() === true;
  }

  /** The player's worn equipment slot by slot: `{ id, amount }`, or null for an empty slot. */
  equipment(handle) {
    const view = this._clientState(handle);
    if (view) return require("../mirror/ClientView.PlayerSdk").clientEquipment(this._srv(handle), this.core.World);
    const shown = this._shown(handle);
    if (shown !== undefined) { // another player: the worn items the appearance block shows
      const items = [];
      (shown?.worn ?? []).forEach((id, index) => { items[WORN_SLOT_IDS[index]] = id > 0 ? { id, amount: 1 } : null; });
      return items;
    }
    return itemsOf(this._srv(handle)?.getEquipment?.());
  }
}

// Installed on PlayerSDK by Sdk.PlayerSdk.js, which holds the class, its state and its shared helpers.
class SdkReadItems {
  /**
   * The inventory: occupied slots with id, name, amount and options. A bank note is called what it stands for and does none of its
   * work: `{ notes: false }` leaves the notes out, for a look at what can be used.
   */
  getInventory({ notes = true } = {}) {
    const held = this._sentItems(clientInventory(this.player(), this.core.World));
    return notes ? held : held.filter(({ id }) => !Messages.isBankNote(this.core, id));
  }

  /** The item in an inventory slot, or null. */
  getInventoryItem(slot) {
    return this.getInventory().find((item) => item.slot === slot) ?? null;
  }

  /** The first inventory slot matching a name or pattern, or null. */
  findInventoryItem(pattern) {
    const regex = toRegex(pattern);
    return this.getInventory().find((item) => regex.test(item.name)) ?? null;
  }

  /** Total amount of matching items across every inventory slot. */
  countInventoryItems(pattern) {
    const regex = toRegex(pattern);
    return this.getInventory().filter((item) => regex.test(item.name)).reduce((sum, item) => sum + item.count, 0);
  }

  /** What the player wears, by slot. */
  getEquipment() {
    return this._sentItems(clientEquipment(this.player(), this.core.World));
  }

  /** The item worn in a slot, or null. */
  getEquipmentItem(slot) {
    return this.getEquipment().find((item) => item.slot === slot) ?? null;
  }

  /** The worn item matching a name or pattern, or null. */
  findEquipmentItem(pattern) {
    const regex = toRegex(pattern);
    return this.getEquipment().find((item) => regex.test(item.name)) ?? null;
  }
}

module.exports = { Queries: QueriesReadItems, Sdk: SdkReadItems };
