"use strict";

// The `read` group. One class per core it is installed on (Install.PlayerSdk.js joins them).
// Topic: Exchange

const { BANK_GROUP } = require("../../runtime/Queries.PlayerSdk").shared;
const { Messages, toRegex, track } = require("../../runtime/Sdk.PlayerSdk").shared;

// The Grand Exchange as the client holds it (interfaces ge_offers and ge_collect, cache scripts 750-819). The offers are varps, seven
// to a slot from GE_OFFER_VARPS: price, quantity, amount traded, coins moved, sell, state (0 empty, 5 finished) and item. What waits
// in a slot is its own inventory.
const GE_GROUP = 465;
const GE_COLLECT_GROUP = 402;
const GE_OFFER_VARPS = 7900;
const GE_OFFER_VARPS_EACH = 7;
const GE_STATE_FINISHED = 5;
const GE_COLLECTION_INVENTORIES = [518, 519, 520, 521, 522, 523, 539, 540];
const GE_SELECTED_SLOT_VARBIT = 4439; // 1-based; 0 is the screen of offers
const GE_SELL_VARBIT = 4397;
const GE_QUANTITY_VARBIT = 4396;
const GE_PRICE_VARP = 5753;
const GE_SELECTED_ITEM_VARP = 1151;
const GE_SEARCH_SCRIPT = 750;
const GE_SEARCH_CLOSE_SCRIPT = 138;

// Installed on PlayerSDK by Sdk.PlayerSdk.js, which holds the class, its state and its shared helpers.
class SdkReadExchange {
  /** Whether the bank is open. */
  isBankOpen() {
    return this.isInterfaceOpen(BANK_GROUP);
  }

  /** The open bank's items in display order; `slot` is what bank clicks use. Empty when closed. */
  getBankItems() {
    if (!this.isBankOpen()) return [];
    const { Bank } = this.core;
    return (track(this.player(), this.core.World).bank ?? []).map((item, slot) => ({
      slot, tab: 0, id: item.id, displayId: item.id, name: Messages.itemName(this.core, item.id), count: item.amount,
    })).filter((item) => item.id >= 0 && item.count > 0 && Bank);
  }

  /** The item in a bank slot, or null. */
  getBankItem(slot) {
    return this.getBankItems().find((item) => item.slot === slot) ?? null;
  }

  /** The first bank slot matching a name or pattern, or null. */
  findBankItem(pattern) {
    const regex = toRegex(pattern);
    return this.getBankItems().find((item) => regex.test(item.name)) ?? null;
  }

  /** The open shop: name, currency and stock (slot, name, count, price), or null. */
  getShop() {
    const shop = track(this.player(), this.core.World).widgets.shop; // the SHOP_OPEN packet the client was sent
    if (!shop) return null;
    return {
      name: shop.name, currency: Messages.itemName(this.core, shop.currency), currencyItemId: shop.currency,
      items: shop.items.map((entry) => ({ slot: entry.slot, id: entry.id, name: Messages.itemName(this.core, entry.id), count: entry.count, price: entry.price, sellPrice: entry.sellPrice })),
    };
  }

  /**
   * The Grand Exchange as its client was sent it: `{ isOpen, collectionBoxOpen, searching, setup, offersKnown, offers, usableSlots }`.
   * Each offer: `{ slot, type, itemId, item, quantity, price, finished, traded, collectable: [{ slot, itemId, item, quantity }] }`
   * (`finished` with nothing `traded` was aborted). The offers come with the exchange or the collection box: until one was opened
   * since login `offersKnown` is false and `offers` empty, which is not "no offers". Closed, they stay as last sent.
   */
  getGEState() {
    const { widgets, inventories } = track(this.player(), this.core.World);
    const varp = (id) => widgets.vars.varps[id];
    const name = (id) => (id > 0 ? Messages.itemName(this.core, id) : null);
    const offers = [];
    for (let slot = 0; slot < GE_COLLECTION_INVENTORIES.length; slot++) {
      const at = GE_OFFER_VARPS + slot * GE_OFFER_VARPS_EACH;
      if (!(varp(at + 5) > 0)) continue;
      offers.push({
        slot, type: varp(at + 4) === 1 ? "sell" : "buy", itemId: varp(at + 6), item: name(varp(at + 6)), quantity: varp(at + 1), price: varp(at),
        finished: varp(at + 5) === GE_STATE_FINISHED, traded: varp(at + 2) ?? 0,
        collectable: (inventories.get(GE_COLLECTION_INVENTORIES[slot])?.items ?? []).map((part) => ({ slot: part.slot, itemId: part.id, item: name(part.id), quantity: part.amount })),
      });
    }
    const isOpen = widgets.mounts.has(GE_GROUP);
    const selected = this.getVarbit(GE_SELECTED_SLOT_VARBIT) - 1;
    const itemId = varp(GE_SELECTED_ITEM_VARP) ?? -1;
    // An empty slot selected is being set up; one with an offer in it shows that offer's details.
    const setup = isOpen && selected >= 0 && !offers.some((offer) => offer.slot === selected) ? {
      slot: selected, type: this.getVarbit(GE_SELL_VARBIT) === 1 ? "sell" : "buy", itemId, item: name(itemId),
      quantity: this.getVarbit(GE_QUANTITY_VARBIT), price: itemId > 0 ? varp(GE_PRICE_VARP) ?? null : null,
    } : null;
    const search = widgets.scripts.findLast(({ scriptId }) => scriptId === GE_SEARCH_SCRIPT || scriptId === GE_SEARCH_CLOSE_SCRIPT);
    return {
      isOpen, collectionBoxOpen: widgets.mounts.has(GE_COLLECT_GROUP), searching: isOpen && search?.scriptId === GE_SEARCH_SCRIPT, setup,
      offersKnown: varp(GE_OFFER_VARPS + 5) !== undefined, offers,
      usableSlots: this.data.cache.membersWorld() ? 8 : 3, // Wiki (Grand Exchange): eight for members, three on a free world
    };
  }

  /** What the trade screens show: state, partner, both offers. */
  getTradeState() {
    const trade = track(this.player(), this.core.World).widgets.trade; // the TRADE_OPEN / TRADE_UPDATE packet the client was sent
    const offer = (party) => (party?.offers ?? []).map((item) => ({ slot: item.slot, id: item.id, name: Messages.itemName(this.core, item.id), count: item.amount, amount: item.amount }));
    if (!trade) return { state: "NONE", isOpen: false, partner: null, myOffer: [], theirOffer: [] };
    const { self, other } = trade;
    const confirm = trade.stage === "confirm";
    const state = confirm ? (self.confirmAccepted ? "ACCEPTED_CONFIRM_SCREEN" : "CONFIRM_SCREEN") : (self.accepted ? "ACCEPTED_TRADE_SCREEN" : "TRADE_SCREEN");
    return { state, isOpen: true, partner: other.name || null, myOffer: offer(self), theirOffer: offer(other) };
  }
}

// Installed on ClientQueries by Queries.PlayerSdk.js, which holds the class, its state and its shared helpers.
class QueriesReadExchange {
  /** The bank's items by id, over every tab: amounts, for a withdrawal plan. */
  bankAmount(handle, itemId) {
    const view = this._clientState(handle);
    if (view) return view.widgets.mounts.has(BANK_GROUP) ? (view.bank ?? []).filter((item) => item.id === itemId).reduce((sum, item) => sum + item.amount, 0) : 0;
    const player = this._srv(handle);
    let amount = 0;
    for (let tab = 0; tab < this.core.Bank.TOTAL_BANK_TABS; tab++) {
      for (const item of player?.getBank?.(tab)?.getItems?.() ?? []) if (item?.getId?.() === itemId) amount += item.getAmount();
    }
    return amount;
  }

  /** Everything in the bank, every tab: `[{ id, amount }]`, one entry per item. */
  bankItems(handle) {
    const view = this._clientState(handle);
    if (view) {
      const amounts = new Map();
      if (view.widgets.mounts.has(BANK_GROUP)) for (const item of view.bank ?? []) amounts.set(item.id, (amounts.get(item.id) ?? 0) + item.amount);
      return amounts;
    }
    const player = this._srv(handle);
    const amounts = new Map();
    for (let tab = 0; tab < this.core.Bank.TOTAL_BANK_TABS; tab++) {
      for (const item of player?.getBank?.(tab)?.getItems?.() ?? []) {
        const id = item?.getId?.() ?? -1;
        if (id > 0 && item.getAmount() > 0) amounts.set(id, (amounts.get(id) ?? 0) + item.getAmount());
      }
    }
    return [...amounts].map(([id, amount]) => ({ id, amount }));
  }

  /** Whether the presets interface (::presets, opened after a PvP death) is open for the player: a PvP player re-gears with it. */
  presetsOpen(handle) {
    const view = this._clientState(handle);
    if (view) return view.widgets.mounts.has(require("../../../modes/pvp/Presets.PvpMode").groupId());
    return require("../../../modes/pvp/Presets.PvpMode").isPresetInterfaceOpen(this._srv(handle)) === true;
  }
}

module.exports = { Sdk: SdkReadExchange, Queries: QueriesReadExchange };
