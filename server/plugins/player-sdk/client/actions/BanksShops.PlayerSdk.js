"use strict";

// The `actions` group. One class per core it is installed on (Install.PlayerSdk.js joins them).
// Topic: Banks and shops

const { BANK_NOTE_VARBIT, CANT_REACH, Messages, fail, isRegExp, ok, pickByName } = require("../../runtime/PlayerActions.PlayerSdk").shared;

// Installed on PlayerActions by PlayerActions.PlayerSdk.js, which holds the class, its state and its shared helpers.
class ActionsActionsBanksShops {
  /**
   * Open the nearest bank deposit box (its Deposit option), walking to it. With it open, depositItem and depositAll deposit into it
   * as they do into the bank; nothing can be withdrawn.
   */
  async openDepositBox({ timeoutTicks = 30 } = {}) {
    if (this._depositBoxOpen()) return ok("The deposit box is open");
    const group = this.sdk.data.cache.interface("bank_depositbox");
    const box = this.sdk.client.read.findNearbyLoc(/^bank deposit box$/i, { option: "Deposit" });
    if (!box || group == null) return fail("not_found", "No bank deposit box nearby");
    const since = this._chatSerial();
    this.sdk.client.write.interactLoc(box.x, box.y, box.id, "Deposit");
    try {
      const opened = await this.sdk.client.actions.waitForCondition((sdk) => sdk.client.read.isInterfaceOpen(group) || (this._cantReach(since) ? CANT_REACH : null), timeoutTicks);
      if (opened === CANT_REACH) return fail("cant_reach", "I can't reach that!", { box });
      return ok("Opened the deposit box", { box });
    } catch {
      return fail("timeout", "The deposit box did not open", { box });
    }
  }

  /** Open the Group Ironman group storage from the open bank (its Group Storage button), as a member of a group. */
  async openGroupStorage({ timeoutTicks = 10 } = {}) {
    const main = this.sdk.data.cache.interface("shared_bank");
    if (main != null && this.sdk.client.read.isInterfaceOpen(main)) return ok("The group storage is open");
    if (!this.sdk.client.read.isBankOpen()) return fail("bank_closed", "The group storage opens from the bank: open the bank first");
    const button = this.sdk.data.cache.component("bankmain:gim_storage");
    if (main == null || button == null) return fail("not_found", "No group storage in this cache");
    const since = this._chatSerial();
    this.sdk.client.write.clickComponent(button, 1);
    try {
      await this.sdk.client.actions.waitForCondition((sdk) => sdk.client.read.isInterfaceOpen(main), timeoutTicks);
      return ok("Opened the group storage");
    } catch {
      const said = this.sdk.client.read.getChat({ types: ["game"], limit: 5 }).filter((entry) => entry.serial > since).map((entry) => entry.text);
      return fail("timeout", said[0] ?? "The group storage did not open", { messages: said });
    }
  }

  /** Withdraw `amount` (1, 5, 10, any other number by X, -1 all) of an item from the open group storage into the backpack. */
  async withdrawFromGroupStorage(target, amount = 1) {
    return this._groupStorageOp("shared_bank:items", "inv_group_temp", target, amount, "Withdrew");
  }

  /** Deposit `amount` (1, 5, 10, any other number by X, -1 all) of an item from the backpack into the open group storage. */
  async depositToGroupStorage(target, amount = -1) {
    return this._groupStorageOp("shared_bank_side:items", "inv_player_temp", target, amount, "Deposited");
  }

  /** Save the group storage: what was moved while it was open is kept (closing it saves too). */
  async saveGroupStorage() {
    const main = this.sdk.data.cache.interface("shared_bank");
    if (main == null || !this.sdk.client.read.isInterfaceOpen(main)) return fail("storage_closed", "The group storage is not open");
    this.sdk.client.write.clickComponent(this.sdk.data.cache.component("shared_bank:save_button"), 1);
    await this.sdk.client.actions.waitForTicks(1);
    return ok("Saved the group storage");
  }

  /**
   * Open the nearest bank, walking to it, as a player picks what offers it: any loc in view with a *Bank* option (a booth, a bank
   * chest) or a bank chest's *Use* (Ferox Enclave, Castle Wars), or any NPC with a *Bank* option, whatever its name (a banker,
   * Emerald Benedict, Jade, Fadli...): the nearest first, the next when one answers "I can't reach that!". With `depositBox`, a bank
   * deposit box is the last one tried (`kind: "deposit_box"`: depositItem and depositAll work there, nothing can be withdrawn).
   */
  async openBank({ timeoutTicks = 30, depositBox = false, tries = 3 } = {}) {
    if (this.sdk.client.read.isBankOpen()) return ok("The bank is open", { kind: "bank" });
    const locs = this.sdk.client.read.getNearbyLocs()
      .filter((loc) => this._hasOption(loc, "Bank") || (/^bank chest/i.test(loc.name ?? "") && this._hasOption(loc, "Use")))
      .map((loc) => ({ kind: "loc", entry: loc, distance: loc.distance }));
    const npcs = this.sdk.client.read.getNearbyNpcs().filter((npc) => this._hasOption(npc, "Bank"))
      .map((npc) => ({ kind: "npc", entry: npc, distance: npc.distance }));
    const targets = [...locs, ...npcs].sort((a, b) => a.distance - b.distance || (a.kind === "loc" ? -1 : 1))
      .slice(0, Math.max(1, Math.floor(Number(tries) || 3)));
    let last = null;
    for (const target of targets) {
      const { entry } = target;
      const since = this._chatSerial();
      if (target.kind === "loc") this.sdk.client.write.interactLoc(entry.x, entry.y, entry.id, entry.options.find((option) => /^(bank|use)$/i.test(option)));
      else this.sdk.client.write.interactNpc(entry.index, "Bank");
      try {
        const opened = await this.sdk.client.actions.waitForCondition((sdk) => sdk.client.read.isBankOpen() || (this._cantReach(since) ? CANT_REACH : null), timeoutTicks);
        if (opened !== CANT_REACH) return ok("Opened the bank", { kind: "bank", at: entry });
        last = fail("cant_reach", "I can't reach that!", { at: entry });
      } catch {
        return fail("timeout", "The bank did not open (a PIN?)", { at: entry });
      }
    }
    if (depositBox && this.sdk.client.read.findNearbyLoc(/^bank deposit box$/i, { option: "Deposit" })) {
      const box = await this.openDepositBox({ timeoutTicks });
      if (box.success) return ok(box.message, { ...box, kind: "deposit_box" });
      last = box;
    }
    return last ?? fail("not_found", depositBox ? "No bank or deposit box nearby" : "No bank booth, chest or banker nearby");
  }

  /** Close the bank, or a deposit box that is open in its place. */
  async closeBank() {
    if (!this.sdk.client.read.isBankOpen() && !this._depositBoxOpen()) return ok("The bank is closed");
    return this.closeInterface();
  }

  /** Deposit matching items; amount -1 (or "all") deposits every one. */
  async depositItem(target, amount = -1) {
    const box = !this.sdk.client.read.isBankOpen() && this._depositBoxOpen();
    if (!this.sdk.client.read.isBankOpen() && !box) return fail("bank_closed", "Neither the bank nor a deposit box is open");
    const item = this._inv(target);
    if (!item) return fail("no_item", `No ${target} in the inventory`);
    const deposit = amount === -1 ? "all" : amount;
    if (box) {
      // The deposit box's items (bank_depositbox:inventory): op2-6 are Deposit-1, 5, 10, X and All (cache script bank_depositbox_drawslot).
      const op = { 1: 2, 5: 3, 10: 4, all: 6 }[deposit] ?? 5;
      this.sdk.client.write.clickComponentWithOption(this.sdk.data.cache.component("bank_depositbox:inventory"), op, item.slot, item.id);
      if (op === 5) this.sdk.client.write.countDialog(deposit); // Deposit-X: type the amount the prompt asks for
      await this.sdk.client.actions.waitForTicks(1);
      return ok(`Deposited ${item.name}`, { item });
    }
    this.sdk.client.write.bankDeposit(item.slot, deposit);
    if (![1, 5, 10, "all"].includes(deposit)) this.sdk.client.write.countDialog(deposit); // Deposit-X: type the amount the prompt asks for
    await this.sdk.client.actions.waitForTicks(1);
    return ok(`Deposited ${item.name}`, { item });
  }

  /** Deposit the whole inventory into the open bank. */
  async depositAll() {
    if (!this.sdk.client.read.isBankOpen() && this._depositBoxOpen()) {
      this.sdk.client.write.clickComponent(this.sdk.data.cache.component("bank_depositbox:deposit_inv"), 1);
      await this.sdk.client.actions.waitForTicks(1);
      return ok("Deposited the inventory");
    }
    if (!this.sdk.client.read.isBankOpen()) return fail("bank_closed", "Neither the bank nor a deposit box is open");
    this.sdk.client.write.bankDepositInventory();
    await this.sdk.client.actions.waitForTicks(1);
    return ok("Deposited the inventory");
  }

  /** Withdraw an item from the open bank: an amount, or as notes. */
  async withdrawItem(target, amount = 1, { asNote = false } = {}) {
    if (!this.sdk.client.read.isBankOpen()) return fail("bank_closed", "The bank is not open");
    const item = typeof target === "number" ? this.sdk.client.read.getBankItems().find((entry) => entry.id === target)
      : typeof target === "object" && !isRegExp(target) ? target : this.sdk.client.read.findBankItem(target);
    if (!item) return fail("not_in_bank", `No ${target} in the bank`);
    // bankmain:note toggles item/note withdrawal; varbit 3958 is 1 while notes are on.
    if (asNote !== (this.sdk.client.read.getVarbit(BANK_NOTE_VARBIT) === 1)) {
      this.sdk.client.write.clickComponent((this.core.Bank.MAIN_INTERFACE_ID << 16) | this.core.Bank.NOTE_CHILD, 1);
      await this.sdk.client.actions.waitForTicks(1);
    }
    const before = this.sdk.client.read.getInventory().length;
    this.sdk.client.write.bankWithdraw(item.slot, amount);
    if (![1, 5, 10, "all", -1].includes(amount)) this.sdk.client.write.countDialog(amount); // Withdraw-X: type the amount the prompt asks for
    try {
      await this.sdk.client.actions.waitForCondition((sdk) => sdk.client.read.getInventory().length !== before || sdk.client.read.countInventoryItems(item.name) > 0, 3);
      return ok(`Withdrew ${item.name}`, { item });
    } catch {
      return fail("not_withdrawn", `Could not withdraw ${item.name} (inventory full?)`, { item });
    }
  }

  /** Open a shop by its keeper (name or pattern), walking to them. */
  async openShop(target = /shop|store|general/i, { timeoutTicks = 30 } = {}) {
    if (this.sdk.client.read.getShop()) return ok("A shop is open", { shop: this.sdk.client.read.getShop() });
    const npc = this._npc(target, "Trade");
    if (!npc) return fail("not_found", `No ${target} to trade with nearby`);
    const since = this._chatSerial();
    this.sdk.client.write.interactNpc(npc.index, "Trade");
    try {
      const shop = await this.sdk.client.actions.waitForCondition((sdk) => sdk.client.read.getShop() ?? (this._cantReach(since) ? CANT_REACH : null), timeoutTicks);
      if (shop === CANT_REACH) return fail("cant_reach", "I can't reach that!", { npc });
      return ok(`Opened ${shop.name}`, { shop });
    } catch {
      return fail("timeout", `${npc.name}'s shop did not open`);
    }
  }

  /** Close the shop. */
  async closeShop() {
    if (!this.sdk.client.read.getShop()) return ok("No shop is open");
    return this.closeInterface();
  }

  /** Buy `amount` of a stock item in 50/10/5/1 clicks. */
  async buyFromShop(target, amount = 1) {
    const shop = this.sdk.client.read.getShop();
    if (!shop) return fail("shop_closed", "No shop is open");
    const stock = typeof target === "object" && !isRegExp(target) ? target : pickByName(shop.items, target);
    if (!stock) return fail("not_stocked", `The shop has no ${target}`);
    const before = this.sdk.client.read.countInventoryItems(stock.name);
    for (const clicks of Messages.splitClicks(amount)) {
      this.sdk.client.write.shopBuy(stock.slot, clicks);
      await this.sdk.client.actions.waitForTicks(1);
    }
    const bought = this.sdk.client.read.countInventoryItems(stock.name) - before;
    return bought > 0 ? ok(`Bought ${bought} ${stock.name}`, { bought }) : fail("not_bought", `Could not buy ${stock.name} (coins or space?)`);
  }

  /** Sell an amount of an inventory item to the open shop. */
  async sellToShop(target, amount = 1) {
    if (!this.sdk.client.read.getShop()) return fail("shop_closed", "No shop is open");
    const item = this._inv(typeof target === "object" && !isRegExp(target) ? target.name : target);
    if (!item) return fail("no_item", `No ${target} to sell`);
    const total = amount === "all" ? this.sdk.client.read.countInventoryItems(item.name) : amount;
    const before = this.sdk.client.read.countInventoryItems(item.name);
    for (const clicks of Messages.splitClicks(total)) {
      const held = this._inv(item.name);
      if (!held) break;
      this.sdk.client.write.shopSell(held.slot, clicks);
      await this.sdk.client.actions.waitForTicks(1);
    }
    const sold = before - this.sdk.client.read.countInventoryItems(item.name);
    return sold > 0 ? ok(`Sold ${sold} ${item.name}`, { sold }) : fail("not_sold", `The shop would not buy ${item.name}`);
  }

  // Listed under Banks and shops since the SDK began: moving it to Combat and prayer would add it to a model's default tool set (LlmTools.PlayerSdk.js).
  /** Autocast a combat spell by name through the combat tab's autocast selector (a short run of clicks); null turns autocast off. */
  async setAutocast(spell) {
    if (spell == null) { this.sdk.client.write.autocastOff(); return ok("Autocast off"); }
    const object = require("../../data/Data.PlayerSdk").combatSpellObject(spell);
    if (!object) return fail("no_spell", `No combat spell named ${spell}`);
    for (const message of require("../write/Messages.PlayerSdk").autocast(this.core, object)) this.sdk.client.write.send(message);
    return ok(`Autocast ${spell}`);
  }
}

module.exports = { Actions: ActionsActionsBanksShops };
