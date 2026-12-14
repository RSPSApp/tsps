"use strict";

/** Hagus' coffer (Wiki: Coffer (Scar essence mine)): coins put by for the extracts. The menu is the other coffers' (Blast Furnace). */
const Common = require("./Common.ScarEssenceMine");

const FEATURE = "scar-essence-mine-coffer";

function use({ player, objectId }) {
  if (objectId !== Common.core.ObjectIdentifiers.COFFER_5) return false;
  if (Common.allowed(player)) open(player);
  return true;
}

function open(player) {
  // A locked Bank PIN asks first, then reopens the coffer.
  const pin = { player, feature: FEATURE, resume: () => open(player) };
  Common.api.emitCustomEvent("bank-pin:guard", pin);
  if (pin.locked) return;
  const stored = Common.coffer(player);
  if (stored === 0 && Common.coins(player) === 0) {
    Common.statement(player, "There are no coins in the coffer or your inventory.");
    return;
  }
  Common.api.sendMultiChatboxPrompt(player, `The coffer holds ${Common.number(stored)} coins.`,
    "Deposit coins.", () => Common.askAmount(player, "Deposit how many coins?", deposit),
    "Withdraw coins.", () => Common.askAmount(player, "Withdraw how many coins?", withdraw),
    "Cancel.", () => player.getPacketSender().sendInterfaceRemoval());
}

function deposit(player, wanted) {
  const stored = Common.coffer(player);
  const count = Math.min(wanted, Common.coins(player), Common.data.cofferCapacity - stored);
  if (!(count > 0)) return;
  player.getInventory().deleteNumber(Common.core.ItemIdentifiers.COINS, count);
  Common.setCoffer(player, stored + count);
}

function withdraw(player, wanted) {
  const { COINS } = Common.core.ItemIdentifiers;
  const stored = Common.coffer(player), amount = Math.min(wanted, stored);
  if (!(amount > 0)) return;
  const count = Common.roomFor(player, COINS, amount);
  if (count <= 0) {
    player.sendMessage(Common.NO_ROOM);
    return;
  }
  Common.setCoffer(player, stored - count);
  Common.give(player, COINS, count);
}

function attach(api) {
  api.onObjectInteraction("Coffer", { Use: use });
}

module.exports = { attach };
