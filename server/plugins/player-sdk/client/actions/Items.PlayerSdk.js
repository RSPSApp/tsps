"use strict";

// The `actions` group. One class per core it is installed on (Install.PlayerSdk.js joins them).
// Topic: Items

const { fail, isRegExp, itemOptions, ok } = require("../../runtime/PlayerActions.PlayerSdk").shared;

/** What puts an item on; a greegree's is Hold. */
const WEAR_OPTION = /^(wield|wear|equip|hold)$/i;

// Installed on PlayerActions by PlayerActions.PlayerSdk.js, which holds the class, its state and its shared helpers.
class ActionsActionsItems {
  /** Pick up an item from the ground, walking to it; succeeds once it is in the inventory. */
  async pickupItem(target, { timeoutTicks = 30 } = {}) {
    const item = target && typeof target === "object" && !isRegExp(target) ? target : this.sdk.client.read.findGroundItem(target);
    if (!item) return fail("not_found", `No ${target} on the ground nearby`);
    const before = this.sdk.client.read.countInventoryItems(new RegExp(`^${item.name.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}$`, "i"));
    this.sdk.client.write.pickup(item.x, item.y, item.id);
    try {
      await this.sdk.client.actions.waitForCondition((sdk) => sdk.client.read.countInventoryItems(new RegExp(`^${item.name.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}$`, "i")) > before, timeoutTicks);
      return ok(`Picked up ${item.name}`, { item });
    } catch {
      return fail("timeout", `Could not pick up ${item.name}`, { item });
    }
  }

  /** Drop an item (a string is its whole name, a RegExp as written): `amount` stacks/slots, or "all". */
  async dropItem(target, amount = "all") {
    let dropped = 0;
    const limit = amount === "all" ? Infinity : amount;
    while (dropped < limit) {
      const item = this._inv(target);
      if (!item) break;
      this.sdk.client.write.dropItem(item.slot);
      dropped += 1;
      await this.sdk.client.actions.waitForTicks(1);
    }
    return dropped ? ok(`Dropped ${dropped}`, { dropped }) : fail("no_item", `No ${target} to drop`);
  }

  /** Wield or wear an inventory item; with the bank open, from its side panel, and the bank stays open. */
  async equipItem(target) {
    const item = this._inv(target, (entry) => itemOptions(this.core, entry.id).some((o) => WEAR_OPTION.test(o)), { similar: true });
    if (!item) return fail("no_item", `No wearable ${target} in the inventory`);
    const option = itemOptions(this.core, item.id).find((o) => WEAR_OPTION.test(o));
    // With the bank open the backpack is the bank's side panel, whose worn view has Wear/Wield: the bank stays open (Wiki: Bank).
    if (this.sdk.client.read.isBankOpen()) this.sdk.client.write.bankWear(item.slot);
    else this.sdk.client.write.useItem(item.slot, option);
    try {
      await this.sdk.client.actions.waitForCondition((sdk) => sdk.client.read.getEquipment().some((e) => e.id === item.id), 3);
      return ok(`Equipped ${item.name}`, { item });
    } catch {
      return fail("not_equipped", `${item.name} was not equipped`, { item });
    }
  }

  /** Take off a worn item (by slot name, item or pattern). */
  async unequipItem(target) {
    const item = typeof target === "object" && !isRegExp(target) ? target : this.sdk.client.read.findEquipmentItem(target);
    if (!item) return fail("not_worn", `Not wearing ${target}`);
    // With the bank open the equipment tab is covered by the bank's worn items panel, whose Remove op takes it off: the bank stays open.
    if (this.sdk.client.read.isBankOpen()) this.sdk.client.write.bankUnequip(item.slot);
    else this.sdk.client.write.useEquipmentItem(item.slot);
    try {
      await this.sdk.client.actions.waitForCondition((sdk) => !sdk.client.read.getEquipmentItem(item.slot), 3);
      return ok(`Removed ${item.name}`, { item });
    } catch {
      return fail("not_removed", `${item.name} is still worn (full inventory?)`, { item });
    }
  }

  /** What the player wears, as sdk.getEquipment. */
  getEquipment() {
    return this.sdk.client.read.getEquipment();
  }

  /** The worn item matching a name or pattern, or null. */
  findEquippedItem(pattern) {
    return this.sdk.client.read.findEquipmentItem(pattern);
  }

  /** Eat (or drink) the given food, or the first edible item. */
  async eatFood(target) {
    const edible = (entry) => itemOptions(this.core, entry.id).some((o) => /^(eat|drink)$/i.test(o));
    const item = target === undefined ? this.sdk.client.read.getInventory().find(edible) : this._inv(target, edible, { similar: true });
    if (!item) return fail("no_food", "Nothing to eat", { hpGained: 0 });
    const before = this.sdk.client.read.getPlayer().hitpoints;
    // With the bank open the backpack is the bank's side panel, whose op 9 is Eat/Drink: the bank stays open (Wiki: Bank).
    if (this.sdk.client.read.isBankOpen()) this.sdk.client.write.bankConsume(item.slot);
    else this.sdk.client.write.useItem(item.slot, itemOptions(this.core, item.id).find((o) => /^(eat|drink)$/i.test(o)));
    await this.sdk.client.actions.waitForTicks(2);
    const hpGained = this.sdk.client.read.getPlayer().hitpoints - before;
    return ok(`Ate ${item.name} (+${hpGained})`, { hpGained, item });
  }
}

module.exports = { Actions: ActionsActionsItems };
