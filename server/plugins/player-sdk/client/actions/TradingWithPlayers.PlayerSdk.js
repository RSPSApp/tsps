"use strict";

// PlayerActions methods of the `actions` group: Trading with players.
// Installed on PlayerActions.prototype by PlayerActions.PlayerSdk.js (runtime/), which holds the class, its state and its shared helpers.

const { fail, ok } = require("../../PlayerActions.PlayerSdk").shared;

class PlayerActionsTradingWithPlayers {
  // ---------------------------------------------------------------------------------------
  // Trading with players
  // ---------------------------------------------------------------------------------------


  /** Ask a player to trade; succeeds once the trade screen opens. */
  async tradeWith(target, { timeoutTicks = 30 } = {}) {
    const other = this._player(target);
    if (!other) return fail("not_found", `No player ${target} nearby`);
    this.sdk.client.write.tradeRequest(other.index);
    try {
      await this.sdk.client.actions.waitForCondition((sdk) => sdk.client.read.getTradeState().isOpen, timeoutTicks);
      return ok(`Trading with ${other.name}`, { partner: other.name });
    } catch {
      return fail("no_answer", `${other.name} did not accept the trade`);
    }
  }

  /** Offer items on the open trade screen: `[{ item, amount }]` (amount "all" for every one). */
  async offerTradeItems(items) {
    if (!this.sdk.client.read.getTradeState().isOpen) return fail("no_trade", "No trade is open");
    for (const { item, amount = 1 } of items) {
      const held = this._inv(item);
      if (!held) return fail("no_item", `No ${item} to offer`);
      this.sdk.client.write.offerItem(held.slot, amount === "all" ? this.sdk.client.read.countInventoryItems(held.name) : amount);
      await this.sdk.client.actions.waitForTicks(1);
    }
    return ok("Offered", { offer: this.sdk.client.read.getTradeState().myOffer });
  }

  /** Accept both trade screens; succeeds when the trade completes. */
  async acceptTrade({ timeoutTicks = 50 } = {}) {
    const { TradeState } = this.core;
    const deadline = this.sdk.client.read.tick() + timeoutTicks;
    let acceptedFirst = false;
    while (this.sdk.client.read.tick() < deadline) {
      const state = this.sdk.player().getTrading?.()?.getState?.() ?? 0;
      if (state === TradeState.NONE) return acceptedFirst ? ok("Trade complete") : fail("no_trade", "No trade is open");
      if (state === TradeState.TRADE_SCREEN || state === TradeState.CONFIRM_SCREEN) {
        this.sdk.client.write.acceptTrade();
        acceptedFirst = true;
      }
      await this.sdk.client.actions.waitForTicks(1);
    }
    return fail("timeout", "The other player did not accept", { trade: this.sdk.client.read.getTradeState() });
  }

  /** Decline the open trade. */
  async declineTrade() {
    if (!this.sdk.client.read.getTradeState().isOpen) return ok("No trade is open");
    this.sdk.client.write.declineTrade();
    await this.sdk.client.actions.waitForTicks(1);
    return ok("Declined the trade");
  }

  /** Trade a player: give `give` (`[{ item, amount }]`) and accept when `accept(theirOffer)` allows. */
  async trade(target, { give = [], accept = () => true, timeoutTicks = 100 } = {}) {
    const opened = await this.tradeWith(target);
    if (!opened.success) return opened;
    if (give.length) {
      const offered = await this.offerTradeItems(give);
      if (!offered.success) {
        await this.declineTrade();
        return offered;
      }
    }
    await this.sdk.client.actions.waitForTicks(2);
    if (!await accept(this.sdk.client.read.getTradeState().theirOffer, this.sdk)) {
      await this.declineTrade();
      return fail("declined", "Their offer was not acceptable");
    }
    return this.acceptTrade({ timeoutTicks });
  }

  /**
   * Answer trade requests for `forTicks`: open each request, call `handle({ partner, sdk, actions })`
   * to offer items, then accept if `accept(theirOffer)` allows. Returns the trades done.
   */
  async serveTrades({ forTicks = 1000, handle = async () => {}, accept = () => true } = {}) {
    const deadline = this.sdk.client.read.tick() + forTicks;
    const served = [];
    while (this.sdk.client.read.tick() < deadline) {
      let request;
      try {
        request = await this.sdk.client.actions.waitForTradeRequest(Math.max(1, deadline - this.sdk.client.read.tick()));
      } catch {
        break;
      }
      const partner = request.from ?? request.text.split(" wishes")[0];
      const opened = await this.tradeWith(partner);
      if (!opened.success) continue;
      await handle({ partner, sdk: this.sdk });
      await this.sdk.client.actions.waitForTicks(2);
      if (!await accept(this.sdk.client.read.getTradeState().theirOffer, this.sdk)) {
        await this.declineTrade();
        continue;
      }
      const done = await this.acceptTrade();
      served.push({ partner, success: done.success });
    }
    return ok(`Served ${served.length} trades`, { served });
  }
}

module.exports = PlayerActionsTradingWithPlayers;
