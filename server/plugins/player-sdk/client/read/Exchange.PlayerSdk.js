"use strict";

// The `read` group. One class per core it is installed on (Install.PlayerSdk.js joins them).
// Topic: Exchange

const { BANK_GROUP } = require("../../runtime/Queries.PlayerSdk").shared;
const { Messages, toRegex, track } = require("../../runtime/Sdk.PlayerSdk").shared;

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

  /** The Grand Exchange as its client sees it: offer slots from their varps, or null outside it. */
  getGEState() {
    const p = this.player();
    const event = { player: p, state: null };
    this.emit?.("grand-exchange:read-state", event);
    return event.state;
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
