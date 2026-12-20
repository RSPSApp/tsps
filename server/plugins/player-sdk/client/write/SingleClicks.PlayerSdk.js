"use strict";

// PlayerSDK methods of the `write` group: Single clicks.
// Installed on PlayerSDK.prototype by Sdk.PlayerSdk.js (runtime/), which holds the class, its state and its shared helpers.

const { Messages, chunk, pickByName } = require("../../Sdk.PlayerSdk").shared;

class PlayerSDKSingleClicks {
  // ---------------------------------------------------------------------------------------
  // Single clicks
  // ---------------------------------------------------------------------------------------


  /**
   * Any player-input client message (see ClientMessage in net/protocol/ClientProtocol.ts), as a
   * real client sends it. Session messages (login, handshake, ping, raw bytes) are refused. It is
   * queued and acted on at the start of the player's turn, as a client's click is: a bot's brain
   * runs before the players' turns, so a click it makes is acted on in the same tick, and its
   * result is seen in the next update, as a client sees it.
   */
  send(message) {
    return this._dispatch(message);
  }

  /** Click a tile to walk there (run: force running on or off for this walk). */
  sendWalk(x, y, run) {
    return this.send(Messages.walk(x, y, run));
  }

  /** Click an option (label or 1-based number) on a map object. */
  sendInteractLoc(x, y, id, option = 1) {
    if (typeof option === "string") {
      // A client sends an option it shows on the object: the form it draws, from the variables it was sent.
      const vars = require("../../Doors.PlayerSdk").clientVars(this.player(), this.core.World, this.core.CacheDefinitions);
      const shown = (this.core.ObjectDefinition.forPlayer(id, vars)?.getInteractions?.() ?? []).filter(Boolean);
      if (shown.length && !shown.some((label) => label.toLowerCase() === option.toLowerCase())) {
        throw new Error(`The object shows no "${option}" option; options: ${shown.join(", ")}`);
      }
    }
    return this.send(Messages.objectOption(id, x, y, option));
  }

  /** Click an option (label or 1-based number) on an NPC by its index. */
  sendInteractNpc(index, option = 1) {
    const npc = require("../../ClientScene.PlayerSdk").clientScene(this.core, this.player()).npcs.find((entry) => entry.index === index); // what the client shows
    if (!npc) throw new Error(`No NPC at index ${index} in view`);
    if (this._widgets().hideNpcOps) throw new Error("The client shows no NPC options now (a cutscene or a scripted scene hides them)");
    if (typeof option === "number") {
      if (option >= 1 && option <= 5 && !require("../../Scene.PlayerSdk").opShown(npc.enabledOps, option - 1)) {
        throw new Error(`The NPC shows no option ${option} now (its enabled options hide it)`);
      }
      return this.send({ type: "npc_option", index, clickType: option });
    }
    const vars = require("../../Doors.PlayerSdk").clientVars(this.player(), this.core.World, this.core.CacheDefinitions);
    const definition = require("../../ClientWorld.PlayerSdk").npcDefinitionFor(this.core, npc.typeId, vars);
    return this.send(Messages.npcOption(this.core, npc, option, definition));
  }

  /** Click Talk-to on an NPC by index. */
  sendTalkToNpc(index) {
    return this.sendInteractNpc(index, "Talk-to");
  }

  /** Click Attack, Trade with, Follow (or a 1-based slot) on another player by index. */
  sendInteractPlayer(index, option = "Attack") {
    return this.send(Messages.playerOption(index, option));
  }

  /** Click Take (or another option) on a ground item. */
  sendPickup(x, y, itemId, option = "Take") {
    if (this._widgets().hideObjOps) throw new Error("The client shows no ground item options now (a cutscene or a scripted scene hides them)");
    return this.send(Messages.groundItemOption(itemId, x, y, option));
  }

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

  /** "Click here to continue" on the open dialogue. */
  sendContinueDialog() {
    return this.send(Messages.continueDialogue(this.player()));
  }

  /** Pick option `index` (0-based) of the open options dialogue; 0 continues a plain dialogue. */
  sendClickDialog(index = 0) {
    const dialog = this.getDialog();
    if (dialog?.kind === "options") return this.send(Messages.chooseDialogueOption(this.core, this.player(), index));
    return this.sendContinueDialog();
  }

  /** Click a component (packed group << 16 | child) with an option number. */
  sendClickComponent(widgetId, buttonNum = 1) {
    return this.send(Messages.clickComponent(widgetId, buttonNum));
  }

  /** Click a component's option on one of its slots (a bank or reward-chest item). */
  sendClickComponentWithOption(widgetId, buttonNum, slot = -1, itemId = -1) {
    return this.send(Messages.clickComponent(widgetId, buttonNum, { slot, itemId }));
  }

  /** Click a component by the option label its menu shows ("Withdraw-10", "Confirm"). */
  sendClickInterfaceOption(widgetId, option, slot, itemId) {
    return this.send(Messages.clickComponent(widgetId, 1, { option, ...(slot === undefined ? {} : { slot, itemId }) }));
  }

  /** rs-sdk's alias of sendClickInterfaceOption. */
  clickInterfaceOption(widgetId, option, slot, itemId) {
    return this.sendClickInterfaceOption(widgetId, option, slot, itemId);
  }

  /** Close the open interface or dialogue (Escape). */
  sendCloseModal() {
    return this.send(Messages.closeModal());
  }

  /** Close the shop. */
  sendCloseShop() {
    return this.sendCloseModal();
  }

  /** Answer the open enter-amount prompt. */
  sendCountDialog(amount) {
    return this.send(Messages.enterAmount(amount));
  }

  /** Answer the open text prompt (a name, a search). */
  sendTextDialog(value) {
    return this.send(Messages.enterText(value));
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

  /** Click Deposit inventory in the bank. */
  sendBankDepositInventory() {
    return this.send(Messages.bankDepositInventory(this.core));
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

  /** Combat style by its slot on the combat tab (0-3). */
  sendSetCombatStyle(slot) {
    return this.send(Messages.combatStyle(slot));
  }

  /** Click the special attack bar (`offhand` for the offhand weapon's bar). */
  sendSpecialAttack(offhand = false) {
    return this.send(Messages.specialAttack(offhand));
  }

  /** Click a prayer by name ("Protect from Melee", "Piety") or id; it toggles. */
  sendTogglePrayer(prayer) {
    return this.send(Messages.togglePrayer(this.core, this.player(), prayer));
  }

  /** Turn autocast off through the combat tab's autocast selector (one click). */
  sendAutocastOff() {
    return this.send(Messages.autocastOff());
  }

  /** Switch running on or off. */
  sendSetRun(on) {
    return this.send(Messages.setRun(on));
  }

  /** Switch auto retaliate on or off. */
  sendSetAutoRetaliate(on) {
    return this.send(Messages.setAutoRetaliate(on));
  }

  /** Cast a spell (by name) on an NPC by index. */
  sendSpellOnNpc(index, spell) {
    return this.send(Messages.castSpell(this.core, this.player(), spell, { kind: "npc", index }));
  }

  /** Cast a spell (by name) on a player by index. */
  sendSpellOnPlayer(index, spell) {
    return this.send(Messages.castSpell(this.core, this.player(), spell, { kind: "player", index }));
  }

  /** Cast a spell (by name) on an inventory slot (alchemy, enchanting). */
  sendSpellOnItem(slot, spell) {
    return this.send(Messages.castSpell(this.core, this.player(), spell, { kind: "inventory", slot }));
  }

  /** Cast a spell (by name) on a map object. */
  sendSpellOnLoc(x, y, id, spell) {
    return this.send(Messages.castSpell(this.core, this.player(), spell, { kind: "loc", id, x, y }));
  }

  /** Cast a spell (by name) on a ground item (Telekinetic Grab). */
  sendSpellOnGroundItem(x, y, itemId, spell) {
    return this.send(Messages.castSpell(this.core, this.player(), spell, { kind: "ground", id: itemId, x, y }));
  }

  /** Cast with no target (teleports, self-casts) or on `{ kind, ... }` as castSpell takes it. */
  sendSpellOnTarget(spell, target) {
    return this.send(Messages.castSpell(this.core, this.player(), spell, target));
  }

  /** Switching side tabs happens in the client alone; nothing reaches the server. Kept for rs-sdk parity. */
  sendSetTab(tab) {
    return { success: true, sent: null, message: `Side tab ${tab} is client-side only; nothing to send` };
  }

  /** Type a search into the Grand Exchange's item search prompt. */
  sendGESearch(query) {
    return this.sendTextDialog(query);
  }

  /** Submit a character design (gender 0/1, 7 kit ids, 5 colours). */
  sendAcceptCharacterDesign({ gender, kits, colors }) {
    return this.send({ type: "appearance", gender, kits, colors });
  }

  /** Randomize the character design screen's choices. */
  sendRandomizeCharacterDesign() {
    const random = (max) => Math.floor(Math.random() * max);
    const gender = random(2);
    const kits = gender === 0 ? [random(9), 10 + random(8), 18 + random(8), 26 + random(6), 33 + random(2), 36 + random(5), 42 + random(2)]
      : [45 + random(10), -1, 56 + random(5), 61 + random(5), 67 + random(2), 70 + random(8), 79 + random(2)];
    return this.sendAcceptCharacterDesign({ gender, kits, colors: [random(12), random(16), random(16), random(6), random(8)] });
  }

  /** Click an option on a world entity (a ship) by index. */
  sendWorldEntityOption(index, clickType = 1) {
    return this.send(Messages.worldEntityOption(index, clickType));
  }

  /** Steer a boat at the helm: one of the 16 compass headings (0-15). */
  sendSetHeading(heading) {
    return this.send(Messages.setHeading(heading));
  }

  /** Perform an emote by its index in the emote tab. */
  sendEmote(index, loop = false) {
    return this.send(Messages.emote(index, loop));
  }


  /** A held movement key (direction dx, dy for `duration` ms, `active` while a key is down). Not a walk: the server hands it to whatever mode listens for it (a boat's helm), and ignores it elsewhere. */
  sendMovementInput(seq, dx, dy, rotation = 0, duration = 600, active = true, running = false) {
    return this.send(Messages.movementInput(seq, dx, dy, rotation, duration, active, running));
  }

  /** Drag an inventory item onto another slot (they swap places). */
  sendMoveInventoryItem(from, to, widgetId) {
    return this.send(Messages.inventoryMove(from, to, widgetId));
  }

  /** Drag a bank item to another slot, swapping or inserting (and into a tab). */
  sendMoveBankItem(from, to, mode = "swap", tab) {
    return this.send(Messages.bankMove(from, to, mode, tab));
  }

  /** Click Deposit worn items in the bank. */
  sendBankDepositEquipment() {
    return this.send(Messages.bankDepositEquipment());
  }

  /** Set the chat filters: public, private and trade chat modes (0 on, 1 friends, 2 off, 3 hide...). */
  sendChatFilter(publicMode, privateMode, tradeMode) {
    return this.send(Messages.chatFilter(publicMode, privateMode, tradeMode));
  }

  /** Say something in the clan chat channel the player is in. */
  sendClanChat(text, clanType = 0) {
    return this.send(Messages.clanChat(text, clanType));
  }

  /** Kick, ban or mute a member of the clan channel (the player needs the rank). */
  sendClanChannelAction(action, name, value = 0) {
    return this.send(Messages.clanChannelAction(action, name, value));
  }

  /** A friends chat or friends list click: `{ action: "join" | "leave" | "kick" | "add_friend" | "remove_friend" | "set_friend_rank" | "add_ignore" | "remove_ignore", name?, rank? }`. */
  sendFriendsChatAction(action) {
    return this.send(Messages.friendsChatAction(action));
  }

  /** Report a player for breaking a rule (optionally muting them for the reporter). */
  sendReportAbuse(name, ruleId, mute = false) {
    return this.send(Messages.reportAbuse(name, ruleId, mute));
  }

  /** Open or close an interface group by id (a client plugin or hotkey opening a tab or modal). */
  sendWidgetOpenClose(action, groupId, modal) {
    return this.send(Messages.widgetOpenClose(action, groupId, modal));
  }

  /** Drag an item from one widget slot to another (a bank tab, an inventory slot, an equipment slot). */
  sendWidgetDrag(sourceWidgetId, sourceSlot, sourceItemId, targetWidgetId, targetSlot, targetItemId = -1) {
    return this.send(Messages.widgetDrag(sourceWidgetId, sourceSlot, sourceItemId, targetWidgetId, targetSlot, targetItemId));
  }

  /** Click Examine on an NPC by its type id. */
  sendExamineNpc(id) {
    return this.send(Messages.examineNpc(id));
  }

  /** Click Examine on a map object by its id. */
  sendExamineObject(id) {
    return this.send(Messages.examineObject(id));
  }

  /** Cancel what the player is doing: stop walking, following, fighting and facing (a click on its own tile). */
  sendInteractionStop() {
    return this.send(Messages.interactionStop());
  }

  /** Turn the character: to a camera rotation (0-2047) or towards a tile. */
  sendFace(target = {}) {
    return this.send(Messages.face(target));
  }

  /** A raw interface trigger: a click on a child (and item) of a widget with the given option number (1-10). */
  sendLocalTrigger(widgetId, childIndex, itemId = -1, opcodeParam = 1, argsData) {
    return this.send(Messages.localTrigger(widgetId, childIndex, itemId, opcodeParam, argsData));
  }

  /** Public chat. Long text is split into lines the chatbox takes (80 characters). */
  say(text) {
    const chunks = chunk(String(text), 80);
    // A line that is not a command never turns into one when it is split: the server reads each chat line on its own, tags
    // stripped, and runs one that starts with "::" with the account's rights. Nothing of such a line is sent.
    if (!Messages.typesCommand(text) && chunks.some((part) => Messages.typesCommand(part))) {
      throw new Error("say: split into chat lines, this text would send one the server runs as a command ('::'); nothing was sent");
    }
    for (const part of chunks) this.send(Messages.say(part));
    return { success: true, chunks: chunks.length };
  }

  /** Say something in public chat. */
  sendSay(text) {
    return this.say(text);
  }

  /** A private message to any online player. */
  dm(name, text) {
    const chunks = chunk(String(text), 80);
    for (const part of chunks) this.send(Messages.privateMessage(name, part));
    return { success: true, chunks: chunks.length };
  }

  /** Send a private message to a player. */
  sendPrivateMessage(name, text) {
    return this.dm(name, text);
  }

  /** Click the logout button (refused in combat, as for a player). */
  logout() {
    return this.send({ type: "logout" });
  }
}

module.exports = PlayerSDKSingleClicks;
