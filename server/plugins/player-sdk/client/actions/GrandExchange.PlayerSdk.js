"use strict";

// The `actions` group. One class per core it is installed on (Install.PlayerSdk.js joins them).
// Topic: The Grand Exchange

const { GE_BACK_CHILD, GE_BUY_SLOT, GE_COLLECTION_CHILD, GE_COLLECTION_FIRST_SLOT, GE_COLLECT_ALL_CHILD, GE_CONFIRM_CHILD, GE_OFFER_ACTIONS_CHILD, GE_OFFER_SLOT_FIRST_CHILD, GE_SELL_SLOT, GE_SETUP_CHILD, GE_SETUP_PRICE_SLOT, GE_SETUP_QUANTITY_SLOT, GE_SIDE_ITEMS, Messages, fail, ge, ok } = require("../../runtime/PlayerActions.PlayerSdk").shared;

// Installed on PlayerActions by PlayerActions.PlayerSdk.js, which holds the class, its state and its shared helpers.
class ActionsActionsGrandExchange {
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
   * Place an offer: `{ type: "buy" | "sell", item, quantity, price, slot? }`. The item is a whole name or an id (for a sale also an
   * inventory entry or a RegExp; a noted stack sells as its item); price defaults to the guide price. Nothing is confirmed until the
   * setup screen shows that item, quantity and price in that slot. `unconfirmed` and `unexpected_offer` carry `reconcile: true`: the
   * client did not see what became of the click, so read the offers before trying again.
   */
  async placeGEOffer({ type, item, quantity = 1, price, slot } = {}) {
    const sell = type === "sell";
    if (!Number.isSafeInteger(quantity) || quantity < 1) return fail("bad_amount", `A quantity is a whole number from 1, not ${quantity}`);
    const pick = () => {
      if (!sell) {
        const id = typeof item === "number" ? item : Messages.itemIdByName(this.core, item);
        return id == null ? fail("not_found", `No item called ${item}`) : { itemId: this._unnoted(id) };
      }
      const held = this._held(item);
      const ids = new Set(held.map((entry) => this._unnoted(entry.id)));
      if (ids.size === 0) return fail("no_item", `No ${item?.name ?? item} to sell`);
      if (ids.size > 1) return fail("ambiguous_item", `${item} is more than one of the items held: name one by its id`, { ids: [...ids] });
      return { itemId: [...ids][0], held: held[0] };
    };
    const first = pick();
    if (first.reason) return first;
    const opened = await this.openGE();
    if (!opened.success) return opened;
    const state = this.sdk.client.read.getGEState();
    const used = new Set(state.offers.map((offer) => offer.slot));
    if (slot !== undefined && used.has(slot)) return fail("slot_in_use", `Slot ${slot} has an offer in it`);
    const free = slot ?? Array.from({ length: state.usableSlots }, (_, i) => i).find((i) => !used.has(i));
    if (free === undefined) return fail("no_slot", "Every offer slot is in use: collect or cancel one first");
    // A setup left on the screen would pass for this one: back to the offers first.
    if (state.setup) {
      this.sdk.client.write.clickComponent(ge(GE_BACK_CHILD), 1);
      if (!(await this._within(3, (sdk) => !sdk.client.read.getGEState()?.setup))) return fail("not_set_up", "The last offer's setup did not close");
    }
    const { itemId, held, ...problem } = pick(); // the walk to the clerk took a while: the slot as it is now
    if (problem.reason) return problem;
    if (sell) {
      // The item is offered in the first free slot, unless another was asked for: then that slot's Sell opens it.
      if (slot !== undefined) {
        this.sdk.client.write.clickComponentWithOption(ge(GE_OFFER_SLOT_FIRST_CHILD + free), 1, GE_SELL_SLOT);
        await this.sdk.client.actions.waitForTicks(1);
      }
      this.sdk.client.write.send({ type: "widget_action", widgetId: GE_SIDE_ITEMS, groupId: 467, childId: 0, buttonNum: 1, slot: held.slot, itemId: held.id });
    } else {
      this.sdk.client.write.clickComponentWithOption(ge(GE_OFFER_SLOT_FIRST_CHILD + free), 1, GE_BUY_SLOT);
      await this.sdk.client.actions.waitForTicks(1);
      this.sdk.client.write.textDialog(String(itemId));
    }
    const asked = (offer) => offer?.slot === free && offer.type === (sell ? "sell" : "buy") && offer.itemId === itemId;
    const shown = () => this.sdk.client.read.getGEState()?.setup;
    if (!(await this._within(5, () => asked(shown())))) return fail("not_set_up", "The offer screen did not take the item", { setup: shown() ?? null });
    for (const [field, value, control] of [["quantity", quantity, GE_SETUP_QUANTITY_SLOT], ["price", price, GE_SETUP_PRICE_SLOT]]) {
      if (value === undefined || shown()?.[field] === value) continue;
      this.sdk.client.write.clickComponentWithOption(ge(GE_SETUP_CHILD), 1, control);
      await this.sdk.client.actions.waitForTicks(1);
      this.sdk.client.write.countDialog(value);
      if (!(await this._within(5, () => shown()?.[field] === value))) return fail("not_set_up", `The offer screen did not take the ${field}`, { setup: shown() ?? null });
    }
    const setup = shown();
    const matches = (offer) => asked(offer) && offer.quantity === quantity && offer.price === (price ?? setup.price);
    if (!matches(setup)) return fail("not_set_up", "The offer screen shows another offer", { setup: setup ?? null });
    this.sdk.client.write.clickComponent(ge(GE_CONFIRM_CHILD), 1);
    const placed = await this._within(5, (sdk) => sdk.client.read.getGEState()?.offers.find((offer) => offer.slot === free));
    if (matches(placed)) return ok(`Placed a ${sell ? "sell" : "buy"} offer for ${placed.quantity} ${placed.item} at ${placed.price}`, { offer: placed });
    if (placed) return fail("unexpected_offer", `Slot ${free} holds another offer than the one confirmed`, { offer: placed, setup, slot: free, reconcile: true });
    if (matches(shown())) return fail("not_placed", "The offer was not placed (coins, items or a warning?)", { setup });
    return fail("unconfirmed", "The offer screen closed without showing the offer: read the offers before trying again", { setup, slot: free, reconcile: true });
  }

  /**
   * Abort the offer in `slot`. Success is the offer seen stopped; `outcome` says how: `"refunded"` (what was put in waits in the
   * slot) or `"filled"` (it traded before the abort arrived, so the trade's result waits there).
   */
  async cancelGEOffer(slot) {
    const opened = await this.openGE();
    if (!opened.success) return opened;
    const inSlot = () => this.sdk.client.read.getGEState()?.offers.find((offer) => offer.slot === slot);
    if (!inSlot()) return fail("not_found", `Slot ${slot} has no offer`);
    if (!inSlot().finished) {
      this.sdk.client.write.clickComponent(ge(GE_OFFER_SLOT_FIRST_CHILD + slot), 1);
      await this.sdk.client.actions.waitForTicks(1);
      this.sdk.client.write.clickComponentWithOption(ge(GE_OFFER_ACTIONS_CHILD), 1, 0);
      if (!(await this._within(5, () => inSlot()?.finished))) return fail("not_cancelled", `The offer in slot ${slot} was not cancelled`);
    }
    const offer = inSlot();
    return offer?.traded > 0
      ? ok(`The offer in slot ${slot} had already traded`, { outcome: "filled", offer })
      : ok(`Cancelled the offer in slot ${slot}`, { outcome: "refunded", offer });
  }

  /** The parts of these offers still waiting in their slots, as the client shows them now: `[{ offerSlot, slot, itemId, item, quantity }]`. */
  _uncollected(offers) {
    const now = this.sdk.client.read.getGEState()?.offers ?? [];
    return offers.flatMap((offer) => {
      const same = now.find((o) => o.slot === offer.slot && o.finished && o.type === offer.type && o.itemId === offer.itemId && o.quantity === offer.quantity && o.price === offer.price);
      return offer.collectable.filter((part) => same?.collectable.some((p) => p.slot === part.slot && p.itemId === part.itemId && p.quantity >= part.quantity))
        .map((part) => ({ offerSlot: offer.slot, ...part }));
    });
  }

  /** What a collection of `offers` did: every part gone (ok), some (`partial`) or none (`not_collected`), with both lists. */
  _collected(offers, message, extra = {}) {
    const remaining = this._uncollected(offers);
    const left = new Set(remaining.map((part) => `${part.offerSlot}:${part.slot}`));
    const collected = offers.flatMap((offer) => offer.collectable.map((part) => ({ offerSlot: offer.slot, ...part }))).filter((part) => !left.has(`${part.offerSlot}:${part.slot}`));
    if (!remaining.length) return ok(message, { collected, remaining, ...extra });
    return collected.length ? fail("partial", "Only part of it was collected (no room for the rest?)", { collected, remaining, ...extra })
      : fail("not_collected", "Nothing was collected (no room?)", { collected, remaining, ...extra });
  }

  /**
   * Collect one finished offer into the inventory. Success is every part seen leaving the slot; `collected` and `remaining` list the
   * parts, and calling it again after `partial` takes only what remains.
   */
  async collectGEOffer(slot) {
    const opened = await this.openGE();
    if (!opened.success) return opened;
    const offer = this.sdk.client.read.getGEState().offers.find((entry) => entry.slot === slot);
    if (!offer?.finished || !offer.collectable.length) return fail("not_finished", `Slot ${slot} has nothing to collect`);
    this.sdk.client.write.clickComponent(ge(GE_OFFER_SLOT_FIRST_CHILD + slot), 1);
    await this.sdk.client.actions.waitForTicks(1);
    for (const part of offer.collectable) {
      this.sdk.client.write.clickComponentWithOption(ge(GE_COLLECTION_CHILD), 1, GE_COLLECTION_FIRST_SLOT + part.slot);
      await this._within(4, () => !this._uncollected([offer]).some((left) => left.slot === part.slot));
    }
    return this._collected([offer], `Collected slot ${slot}`, { offer });
  }

  /** Collect every finished offer (to the inventory, or `{ toBank: true }`). Answers as collectGEOffer does; nothing waiting is a success. */
  async collectGE({ toBank = false } = {}) {
    const opened = await this.openGE();
    if (!opened.success) return opened;
    const waiting = this.sdk.client.read.getGEState().offers.filter((offer) => offer.finished && offer.collectable.length);
    if (!waiting.length) return ok("Nothing to collect", { collected: [], remaining: [], ge: this.sdk.client.read.getGEState() });
    this.sdk.client.write.clickComponentWithOption(ge(GE_COLLECT_ALL_CHILD), toBank ? 2 : 1, 0);
    await this._within(5, () => !this._uncollected(waiting).length);
    return this._collected(waiting, "Collected everything", { ge: this.sdk.client.read.getGEState() });
  }
}

module.exports = { Actions: ActionsActionsGrandExchange };
