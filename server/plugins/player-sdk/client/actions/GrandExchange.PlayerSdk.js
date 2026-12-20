"use strict";

// PlayerActions methods of the `actions` group: The Grand Exchange.
// Installed on PlayerActions.prototype by PlayerActions.PlayerSdk.js (runtime/), which holds the class, its state and its shared helpers.

const { GE_BUY_SLOT, GE_COLLECT_ALL_CHILD, GE_CONFIRM_CHILD, GE_OFFER_ACTIONS_CHILD, GE_OFFER_SLOT_FIRST_CHILD, GE_SETUP_CHILD, GE_SETUP_PRICE_SLOT, GE_SETUP_QUANTITY_SLOT, GE_SIDE_ITEMS, Messages, fail, ge, ok } = require("../../PlayerActions.PlayerSdk").shared;

class PlayerActionsGrandExchange {
  // ---------------------------------------------------------------------------------------
  // The Grand Exchange
  // ---------------------------------------------------------------------------------------


  /** Open the Grand Exchange at its clerks or a booth, walking there. */
  async openGE({ timeoutTicks = 30 } = {}) {
    if (this.sdk.client.read.getGEState()?.isOpen) return ok("The Grand Exchange is open");
    const clerk = this.sdk.client.read.findNearbyNpc(/grand exchange clerk/i, { option: "Exchange" });
    const booth = clerk ? null : this.sdk.client.read.findNearbyLoc(/grand exchange booth/i, { option: "Exchange" });
    if (!clerk && !booth) return fail("not_found", "No Grand Exchange clerk or booth nearby");
    if (clerk) this.sdk.client.write.interactNpc(clerk.index, "Exchange");
    else this.sdk.client.write.interactLoc(booth.x, booth.y, booth.id, "Exchange");
    try {
      await this.sdk.client.actions.waitForCondition((sdk) => sdk.client.read.getGEState()?.isOpen, timeoutTicks);
      return ok("Opened the Grand Exchange", { ge: this.sdk.client.read.getGEState() });
    } catch {
      return fail("timeout", "The Grand Exchange did not open");
    }
  }

  /** Items whose name contains `query`, as the exchange's search lists them: `[{ id, name }]`. */
  searchGE(query) {
    const id = Messages.itemIdByName(this.core, query);
    return id === null ? [] : [{ id, name: Messages.itemName(this.core, id) }];
  }

  /**
   * Place an offer: `{ type: "buy" | "sell", item, quantity, price, slot? }`. The item is a name
   * or id for a buy and an inventory item for a sale; price defaults to the guide price.
   */
  async placeGEOffer({ type, item, quantity = 1, price, slot } = {}) {
    const opened = await this.openGE();
    if (!opened.success) return opened;
    const state = this.sdk.client.read.getGEState();
    const used = new Set(state.offers.map((offer) => offer.slot));
    const free = slot ?? Array.from({ length: state.usableSlots }, (_, i) => i).find((i) => !used.has(i));
    if (free === undefined) return fail("no_slot", "Every offer slot is in use: collect or cancel one first");
    if (type === "sell") {
      const held = this._inv(item);
      if (!held) return fail("no_item", `No ${item} to sell`);
      this.sdk.client.write.send({ type: "widget_action", widgetId: GE_SIDE_ITEMS, groupId: 467, childId: 0, buttonNum: 1, slot: held.slot, itemId: held.id });
    } else {
      const itemId = typeof item === "number" ? item : Messages.itemIdByName(this.core, item);
      if (itemId === null) return fail("not_found", `No item called ${item}`);
      this.sdk.client.write.clickComponentWithOption(ge(GE_OFFER_SLOT_FIRST_CHILD + free), 1, GE_BUY_SLOT);
      await this.sdk.client.actions.waitForTicks(1);
      this.sdk.client.write.textDialog(String(itemId));
    }
    try {
      await this.sdk.client.actions.waitForCondition((sdk) => sdk.client.read.getGEState()?.setup?.itemId > 0, 5);
    } catch {
      return fail("not_set_up", "The offer screen did not take the item");
    }
    if (quantity !== 1) {
      this.sdk.client.write.clickComponentWithOption(ge(GE_SETUP_CHILD), 1, GE_SETUP_QUANTITY_SLOT);
      await this.sdk.client.actions.waitForTicks(1);
      this.sdk.client.write.countDialog(quantity);
    }
    if (price !== undefined) {
      await this.sdk.client.actions.waitForTicks(1);
      this.sdk.client.write.clickComponentWithOption(ge(GE_SETUP_CHILD), 1, GE_SETUP_PRICE_SLOT);
      await this.sdk.client.actions.waitForTicks(1);
      this.sdk.client.write.countDialog(price);
    }
    await this.sdk.client.actions.waitForTicks(1);
    const setup = this.sdk.client.read.getGEState().setup;
    this.sdk.client.write.clickComponent(ge(GE_CONFIRM_CHILD), 1);
    try {
      const placed = await this.sdk.client.actions.waitForCondition((sdk) => sdk.client.read.getGEState()?.offers.find((offer) => offer.slot === setup.slot), 5);
      return ok(`Placed a ${type} offer for ${placed.quantity} ${placed.item} at ${placed.price}`, { offer: placed });
    } catch {
      return fail("not_placed", "The offer was not placed (coins, items or a warning?)", { setup });
    }
  }

  /** Abort the offer in `slot`. */
  async cancelGEOffer(slot) {
    const opened = await this.openGE();
    if (!opened.success) return opened;
    this.sdk.client.write.clickComponent(ge(GE_OFFER_SLOT_FIRST_CHILD + slot), 1);
    await this.sdk.client.actions.waitForTicks(1);
    this.sdk.client.write.clickComponentWithOption(ge(GE_OFFER_ACTIONS_CHILD), 1, 0);
    try {
      await this.sdk.client.actions.waitForCondition((sdk) => sdk.client.read.getGEState()?.offers.find((offer) => offer.slot === slot)?.finished, 5);
      return ok(`Cancelled the offer in slot ${slot}`);
    } catch {
      return fail("not_cancelled", `The offer in slot ${slot} was not cancelled`);
    }
  }

  /** Collect one finished offer into the inventory. */
  async collectGEOffer(slot) {
    const opened = await this.openGE();
    if (!opened.success) return opened;
    const offer = this.sdk.client.read.getGEState().offers.find((entry) => entry.slot === slot);
    if (!offer?.finished) return fail("not_finished", `Slot ${slot} has nothing to collect`);
    this.sdk.client.write.clickComponent(ge(GE_OFFER_SLOT_FIRST_CHILD + slot), 1);
    await this.sdk.client.actions.waitForTicks(1);
    for (const part of [2, 3]) {
      this.sdk.client.write.clickComponentWithOption(ge(24), 1, part);
      await this.sdk.client.actions.waitForTicks(1);
    }
    return ok(`Collected slot ${slot}`, { offer });
  }

  /** Collect every finished offer (to the inventory, or `{ toBank: true }`). */
  async collectGE({ toBank = false } = {}) {
    const opened = await this.openGE();
    if (!opened.success) return opened;
    this.sdk.client.write.clickComponentWithOption(ge(GE_COLLECT_ALL_CHILD), toBank ? 2 : 1, 0);
    await this.sdk.client.actions.waitForTicks(2);
    return ok("Collected everything", { ge: this.sdk.client.read.getGEState() });
  }
}

module.exports = PlayerActionsGrandExchange;
