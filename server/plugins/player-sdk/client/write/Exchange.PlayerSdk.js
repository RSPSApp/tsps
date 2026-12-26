"use strict";

// The `write` group. One class per core it is installed on (Install.PlayerSdk.js joins them).
// Topic: Exchange

const { Messages } = require("../../runtime/Sdk.PlayerSdk").shared;

// Installed on PlayerSDK by Sdk.PlayerSdk.js, which holds the class, its state and its shared helpers.
class SdkWriteExchange {
  /** Close the shop. */
  sendCloseShop() {
    return this.sendCloseModal();
  }

  /** One Buy click on shop stock `slot`: 1, 5, 10 or 50. */
  sendShopBuy(slot, amount = 1) {
    const entry = this.getShop()?.items.find((item) => item.slot === slot);
    if (!entry) throw new Error(this.getShop() ? `The shop has no stock slot ${slot}` : "No shop is open");
    return this.send(Messages.shopBuy(this.core, slot, entry.id, amount));
  }

  /** One Sell click on inventory `slot`: 1, 5, 10 or 50. */
  sendShopSell(slot, amount = 1) {
    const item = Messages.inventoryItem(this.player(), slot);
    return this.send(Messages.shopSell(this.core, slot, item.getId(), amount));
  }

  /** Withdraw from a bank slot (amount: 1, 5, 10, a number, or all). */
  sendBankWithdraw(bankSlot, amount = 1) {
    const entry = this.getBankItem(bankSlot);
    if (!entry) throw new Error(this.isBankOpen() ? `The bank has nothing in slot ${bankSlot}` : "The bank is not open");
    const label = amount === "all" || amount === -1 ? "All" : [1, 5, 10].includes(amount) ? amount : "X";
    // One message: the click. Withdraw-X then opens the amount prompt; typing the answer is the next write (an action sends it).
    return this.send(Messages.bankWithdraw(this.core, bankSlot, entry.displayId, label));
  }

  /** Deposit an inventory slot into the bank. */
  sendBankDeposit(slot, amount = 1) {
    if (!this.isBankOpen()) throw new Error("The bank is not open");
    const item = Messages.inventoryItem(this.player(), slot);
    const label = amount === "all" || amount === -1 ? "All" : [1, 5, 10].includes(amount) ? amount : "X";
    return this.send(Messages.bankDeposit(this.core, slot, item.getId(), label)); // Deposit-X: the typed amount is the next write (an action)
  }

  /** Wear or Wield an inventory slot from the open bank's side panel (its worn view): the bank stays open. */
  sendBankWear(slot) {
    if (!this.isBankOpen()) throw new Error("The bank is not open");
    const item = this.getInventory().find((entry) => entry.slot === slot);
    if (!item) throw new Error(`The inventory has nothing in slot ${slot}`);
    const option = (this.core.CacheDefinitions.getItem(item.id)?.inventoryActions ?? []).find((o) => /^(wield|wear|equip)$/i.test(o ?? ""));
    if (!option) throw new Error(`${item.name} cannot be worn`);
    return this.send(Messages.bankWear(this.core, slot, item.id, option));
  }

  /** Eat or Drink an inventory slot from the open bank's side panel: the bank stays open. */
  sendBankConsume(slot) {
    if (!this.isBankOpen()) throw new Error("The bank is not open");
    const item = this.getInventory().find((entry) => entry.slot === slot);
    if (!item) throw new Error(`The inventory has nothing in slot ${slot}`);
    const option = (this.core.CacheDefinitions.getItem(item.id)?.inventoryActions ?? [])[0];
    if (!/^(eat|drink)$/i.test(option ?? "")) throw new Error(`${item.name} has no Eat or Drink on the bank's side panel`);
    const hideId = this.core.CacheDefinitions.getVarbitId?.("bank_hidesideops");
    if (hideId != null && this.getVarbit(hideId) === 1) throw new Error(`The bank's Hide inventory options setting hides ${option}`);
    return this.send(Messages.bankConsume(this.core, slot, item.id, option));
  }

  /** Remove a worn item from the open bank's worn items panel: the bank stays open. */
  sendBankUnequip(equipmentSlot) {
    if (!this.isBankOpen()) throw new Error("The bank is not open");
    const item = this.getEquipment().find((entry) => entry.slot === equipmentSlot);
    if (!item) throw new Error(`Nothing is worn in equipment slot ${equipmentSlot}`);
    return this.send(Messages.bankUnequip(this.core, equipmentSlot, item.id));
  }

  /** Click Deposit inventory in the bank. */
  sendBankDepositInventory() {
    return this.send(Messages.bankDepositInventory(this.core));
  }

  /** Drag a bank item to another slot, swapping or inserting (and into a tab). */
  sendMoveBankItem(from, to, mode = "swap", tab) {
    return this.send(Messages.bankMove(from, to, mode, tab));
  }

  /** Click Deposit worn items in the bank. */
  sendBankDepositEquipment() {
    return this.send(Messages.bankDepositEquipment());
  }

  /** Click Trade with on a player by index. */
  sendTradeRequest(index) {
    return this.sendInteractPlayer(index, "Trade with");
  }

  /** Offer the item in inventory `slot` on the open trade screen. */
  sendOfferItem(slot, quantity = 1) {
    const item = Messages.inventoryItem(this.player(), slot);
    return this.send(Messages.tradeAction("offer", slot, quantity, item.getId()));
  }

  /** Take back the item in offer `slot`. */
  sendRetractItem(slot, quantity = 1) {
    return this.send(Messages.tradeAction("remove", slot, quantity));
  }

  /** Accept the trade screen that is open (the first screen or the confirmation). */
  sendAcceptTrade() {
    const confirm = this._tradeConfirmShown();
    return this.send(Messages.tradeAction(confirm ? "confirm_accept" : "accept"));
  }

  /** Click Decline on the trade screen. */
  sendDeclineTrade() {
    const confirm = this._tradeConfirmShown();
    return this.send(Messages.tradeAction(confirm ? "confirm_decline" : "decline"));
  }

  /** Type a search into the Grand Exchange's item search prompt. */
  sendGESearch(query) {
    return this.sendTextDialog(query);
  }
}

module.exports = { Sdk: SdkWriteExchange };
