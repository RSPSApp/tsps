"use strict";

// The imp-in-a-box. Use it on an inventory item, or pick "Bank" to open its "Imp Release
// Negotiation Form" (bank_deposit_imp, widget 478, inventory in child 3), and the imp banks up to
// two items or stacks. https://oldschool.runescape.wiki/w/Imp-in-a-box (revision 15428581) lists where it refuses
// (Wilderness above level 30, Tele Block, in combat in a PvP area, Vampyrium) and what it will not carry. The form opening on the
// "Bank" click is rsprox recording 2256.
const { H, exchange } = require("./Context.Hunter");
const Darkness = require("../../world/Darkness.plugin");
const DorgeshKaanAgility = require("../../areas/DorgeshKaanAgility.plugin");

const FORM_INTERFACE = 478; // bank_deposit_imp
const FORM_INVENTORY_UID = (FORM_INTERFACE << 16) | 3; // bank_deposit_imp:inventory
const FORM_FLAGS = 0x402; // Op1 (Deposit) and Op10 (Examine), as the capture's if_setevents
const OP_DEPOSIT = 1, OP_EXAMINE = 10;
const CAN_BANK_SOURCE = "imp-in-a-box";
/** Items the Wiki lists the imp refusing; it says "including", so this is the listed part only. */
const REFUSED = new Set(["looting bag", "karamjan rum", "bloated toad", "glowing fungus", "gnomeball",
  "skeletal gorilla bones", "book of knowledge", "book of arcane knowledge", "ana in a barrel",
  "plague sample", "jim's wet cloth", "guthixian root"]);
/**
 * Listed items whose name other items share: the Wiki links one item each, and only those pages
 * say "cannot be banked with an imp-in-a-box". The Stick is 4179 (not 9702 or 25285), the
 * Unholy symbol Icthlarin's Little Helper's 4683 (not the Zamorak symbol, 1724), and the Lamp
 * the random events' genie's 2528 (not the other experience lamps). Tombs of Amascut items are
 * refused by the raid's own can-bank rule, which the imp's deposit goes through.
 */
const REFUSED_IDS = ["STICK", "UNHOLY_SYMBOL_3", "LAMP"];
/** The imp's own line for each listed item (Transcript:Imp-in-a-box, attempting-to-bank-unbankable-items). */
const REFUSED_LINES = {
  "looting bag": "No way, I can't bank your looting bag.",
  "bloated toad": "Nope, between me and you, that toad doesn't look stable.",
  "book of knowledge": "What good is banking that book? Just read it or throw it away!",
  "glowing fungus": "I'm no expert, but when a mushroom glows that much, I'm guessing it's dangerous. Keep it away from me.",
  "gnomeball": "I'm not touching a gnomeball; that's a vicious game! I might die!",
  "karamjan rum": "Don't you know? You can get into trouble for giving alcohol to minors, and I'm pretty small, it has to be said.",
  "skeletal gorilla bones": "There's something weird about those bones; I ain't touching them.",
  "ana in a barrel": "Hey, if she wants to use the bank, why can't she use her own two legs? Besides, she's too big.",
  "plague sample": "Eww, keep that thing away from me; I don't wanna get infected.",
  "book of arcane knowledge": "Nope, that book's a bit too magical for my likes. If you don't want to carry it, maybe give it to someone else.",
};
const REFUSED_ID_LINES = {
  STICK: "It's a flipping stick; why bother banking that? You humans are crazy sometimes.",
  UNHOLY_SYMBOL_3: "Sorry, I'm not going to risk upsetting someone by bundling random holy symbols I don't recognise into bank vaults.",
  LAMP: "I know what lamps like that contain; I'm not touching it. I might get hurt.",
};
const LIGHT_LINE = "Ow! That's hot! Put it in yer bank yerself!";
const HOUSE_LINE = "What use would that be in a bank? You'd be better off leaving it in yer house.";

function isBox(id) {
  const I = H.core.ItemIdentifiers;
  return id === I.IMP_IN_A_BOX_2_ || id === I.IMP_IN_A_BOX_1_;
}

function heldBox(player) {
  return player.getInventory().getItems().find(item => item && isBox(item.getId()))?.getId() ?? -1;
}

/**
 * The listed kinds: lit light sources, what stays in a player-owned house (its cups, drinks and tea things) and the
 * Dorgesh-Kaan Agility Course's items, broken parts included.
 */
function refusedKind(itemId) {
  if (Darkness.isLightSource(itemId) || DorgeshKaanAgility.COURSE_ITEM_IDS.includes(itemId)) return true;
  const request = { itemId, stays: false };
  H.api.emitCustomEvent("construction:stays-in-house", request);
  return request.stays === true;
}

/** "food:area" is where Vampyrium's food works; "vampyrium:inside" adds the places the quest itself counts as Vampyrium. */
function inVampyrium(player) {
  const request = { player, area: "vampyrium", inside: false };
  H.api.emitCustomEvent("food:area", request);
  if (request.inside !== true) H.api.emitCustomEvent("vampyrium:inside", request);
  return request.inside === true;
}

/** The imp's refusals that do not depend on the item. The lines for combat and Vampyrium are ours. */
function blocked(player) {
  const { CombatFactory, Wilderness } = H.core;
  if (H.core.TeleBlock.isBlocked(player)) player.sendMessage("Sorry, guv'nor, I seem to 'ave caught meself; I can't do nuffink right now.");
  else if (player.getWildernessLevel() > 30) player.sendMessage("The imp refuses to bank from this deep in the Wilderness.");
  else if (Wilderness.isPvpArea(player.getLocation()) && CombatFactory.inCombat(player)) player.sendMessage("The imp refuses to bank while you are in combat.");
  else if (inVampyrium(player)) player.sendMessage("The imp refuses to bank from Vampyrium.");
  else return H.api.emitCanBank(player, CAN_BANK_SOURCE) === false;
  return true;
}

function refuses(player, itemId) {
  const I = H.core.ItemIdentifiers;
  const name = H.core.ItemDefinition.forId(itemId)?.getName?.()?.toLowerCase();
  const byId = REFUSED_IDS.find((key) => I[key] === itemId);
  if (byId) {
    player.sendMessage(REFUSED_ID_LINES[byId]);
    return true;
  }
  if (REFUSED.has(name)) {
    player.sendMessage(REFUSED_LINES[name] ?? "The imp refuses to bank that.");
    return true;
  }
  if ([I.MAGIC_BOX, I.IMP_IN_A_BOX_2_, I.IMP_IN_A_BOX_1_].includes(itemId)) {
    player.sendMessage("The imp refuses to bank that.");
    return true;
  }
  if (Darkness.isLightSource(itemId)) {
    player.sendMessage(LIGHT_LINE);
    return true;
  }
  const stays = { itemId, stays: false };
  H.api.emitCustomEvent("construction:stays-in-house", stays);
  if (stays.stays === true) {
    player.sendMessage(HOUSE_LINE);
    return true;
  }
  if (refusedKind(itemId)) {
    player.sendMessage("The imp refuses to bank that.");
    return true;
  }
  return blocked(player);
}

/** Banks the stack in `slot`; true when the imp delivered it. */
function bankSlot(player, slot) {
  const box = heldBox(player), item = player.getInventory().getItems()[slot];
  if (box < 0 || !item) return false;
  const itemId = item.getId();
  if (refuses(player, itemId)) return false;
  const I = H.core.ItemIdentifiers, next = box === I.IMP_IN_A_BOX_2_ ? I.IMP_IN_A_BOX_1_ : I.MAGIC_BOX;
  if (!exchange(player, [[box, 1]], [[next, 1]], false)) return false;
  const before = player.getInventory().getAmount(itemId);
  H.core.Bank.deposit(player, itemId, slot, item.getAmount(), true);
  if (player.getInventory().getAmount(itemId) >= before) return false;
  exchange(player, [[box, 1]], [[next, 1]]);
  player.sendMessage(next === I.MAGIC_BOX ? "The imp banks your item and escapes." : "The imp banks your item. It will deliver one more item or stack.");
  return true;
}

function use(event) {
  const pair = [event.usedItemId, event.usedWithItemId], box = pair.find(isBox);
  if (!box) return;
  event.handled = true;
  const itemId = pair[0] === box ? pair[1] : pair[0];
  const slot = event.player.getInventory().getItems().findIndex(item => item?.getId() === itemId);
  if (slot >= 0) bankSlot(event.player, slot);
}

/** "Bank": the negotiation form listing the inventory. */
function open({ player }) {
  if (blocked(player)) return true;
  const sender = player.getPacketSender();
  sender.sendInterface(FORM_INTERFACE);
  sender.sendInterfaceFlagsRange(FORM_INVENTORY_UID, 0, 27, FORM_FLAGS);
  sender.clearItemOnInterface(FORM_INVENTORY_UID);
  sender.sendItemContainer(player.getInventory(), FORM_INVENTORY_UID);
  return true;
}

function formClick(event) {
  const { player, slot } = event, op = event.opId ?? event.action;
  if (player.getInterfaceId?.() !== FORM_INTERFACE) return true;
  if (op === OP_EXAMINE) {
    const definition = player.getInventory().getItems()[slot]?.getDefinition?.();
    if (definition) player.sendMessage(definition.getExamine?.() || definition.getName());
  } else if (op === OP_DEPOSIT) {
    bankSlot(player, slot);
  }
  refreshForm(player);
  return true;
}

function refreshForm(player) {
  if (heldBox(player) < 0) player.getPacketSender().closeInterface(FORM_INTERFACE);
  else {
    player.getPacketSender().clearItemOnInterface(FORM_INVENTORY_UID);
    player.getPacketSender().sendItemContainer(player.getInventory(), FORM_INVENTORY_UID);
  }
}

function explain({ player }) {
  player.sendMessage("Use an imp-in-a-box on an inventory item to send that item or stack to your bank.");
  return true;
}

function release({ player, itemId }) {
  const I = H.core.ItemIdentifiers;
  if (!isBox(itemId)) return false;
  if (exchange(player, [[itemId, 1]], [[I.MAGIC_BOX, 1]])) player.sendMessage("You release the imp.");
  return true;
}

module.exports = { FORM_INVENTORY_UID, use, open, formClick, explain, release };
