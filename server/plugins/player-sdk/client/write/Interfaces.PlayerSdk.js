"use strict";

// The `write` group. One class per core it is installed on (Install.PlayerSdk.js joins them).
// Topic: Interfaces

const { Messages } = require("../../runtime/Sdk.PlayerSdk").shared;

// Installed on PlayerSDK by Sdk.PlayerSdk.js, which holds the class, its state and its shared helpers.
class SdkWriteInterfaces {
  /** Pick row `slot` (1-based, as the menu lists them) of the open house furniture menu (a hotspot's Build). */
  sendChooseFurniture(slot) {
    const group = this.data.cache.interface("poh_furniture_creation");
    if (group == null || !this.isInterfaceOpen(group)) throw new Error("No furniture menu is open");
    if (!Number.isInteger(slot) || slot < 1) throw new Error(`A furniture menu row is 1 or more, not ${slot}`);
    return this.send(Messages.furnitureMenuPick(group, slot));
  }

  /** Pick a room (its type id, the cache's poh_room room_type) from the open house room list (a doorway's Build). */
  sendChooseRoom(roomId) {
    const group = this.data.cache.interface("poh_add_room");
    if (group == null || !this.isInterfaceOpen(group)) throw new Error("No room list is open");
    if (!Number.isInteger(roomId) || roomId < 1) throw new Error(`A room type is 1 or more, not ${roomId}`);
    return this.send(Messages.roomMenuPick(group, roomId));
  }

  /** "Click here to continue" on the open dialogue. */
  sendContinueDialog() {
    return this.send(Messages.continueDialogue(this.player()));
  }

  /** Pick option `index` (0-based) of the open options dialogue; 0 continues a plain dialogue. */
  sendClickDialog(index = 0) {
    const dialog = this.getDialog();
    if (dialog?.kind === "options") {
      const message = Messages.chooseDialogueOption(this.core, this.player(), index);
      require("../mirror/ClientQuestHelper.PlayerSdk").recordChoice(this, dialog.options[index]);
      return this.send(message);
    }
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

  /** Answer the open enter-amount prompt. */
  sendCountDialog(amount) {
    return this.send(Messages.enterAmount(amount));
  }

  /** Answer the open text prompt (a name, a search). */
  sendTextDialog(value) {
    return this.send(Messages.enterText(value));
  }

  /** Switching side tabs happens in the client alone; nothing reaches the server. Kept for rs-sdk parity. */
  sendSetTab(tab) {
    return { success: true, sent: null, message: `Side tab ${tab} is client-side only; nothing to send` };
  }

  /** Open or close an interface group by id (a client plugin or hotkey opening a tab or modal). */
  sendWidgetOpenClose(action, groupId, modal) {
    return this.send(Messages.widgetOpenClose(action, groupId, modal));
  }

  /** Drag an item from one widget slot to another (a bank tab, an inventory slot, an equipment slot). */
  sendWidgetDrag(sourceWidgetId, sourceSlot, sourceItemId, targetWidgetId, targetSlot, targetItemId = -1) {
    return this.send(Messages.widgetDrag(sourceWidgetId, sourceSlot, sourceItemId, targetWidgetId, targetSlot, targetItemId));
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
}

module.exports = { Sdk: SdkWriteInterfaces };
