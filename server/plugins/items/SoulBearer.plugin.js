/**
 * Soul bearer, the Bear Your Soul reward: https://oldschool.runescape.wiki/w/Soul_bearer
 *
 * Wiki: starts with no charges and holds up to 1,000, each costing one blood rune and one soul
 * rune; the player is asked how many to add. Fill sends the ensouled heads in the inventory to the
 * bank, one charge a head. Uncharge returns the runes. Configure-Charges on the banked bearer (it
 * carries cache param 2257) sets what a withdrawal tops it up to. Ultimate ironmen cannot use it.
 *
 * No rsprox capture uses a soul bearer beyond moving it in and out of the bank, so every message
 * here is ours, worded after the captured charged items (Bryophyta's staff, the bone staff and the
 * toxic blowpipe's withdrawal prompt and shortfall line).
 */
const { restricted, plainAmount, takePlain, PRESET_TEXT } = require("./PoweredStaff");
const { SET_ALL_EVENT } = require("./BankCharges");

const MAX_CHARGES = 1000;
const CHARGE_META_KEY = "soul-bearer:charges";
const WITHDRAWAL_CHARGES_ATTRIBUTE = "soul-bearer:withdrawal-charges";
/** Bankmain item op, cache param 2257. */
const CONFIGURE_CHARGES_OP = 9;
const ENSOULED_HEAD_NAME = /^ensouled .+ head$/i;

const MESSAGE = {
  noCharges: "Your soul bearer has no charges. It can be charged with blood runes and soul runes.",
  full: "Your soul bearer is already fully charged.",
  needBoth: "You need a blood rune and a soul rune for each charge.",
  noHeads: "You have no ensouled heads to send to your bank.",
  bankFull: "There is not enough space in your bank.",
  noSpace: "You don't have enough inventory space to take the runes back.",
  ultimate: "Ultimate ironmen cannot use the soul bearer.",
};

let api;
let core;
let bearerId = -1;
let bloodRuneId = -1;
let soulRuneId = -1;

const format = (amount) => amount.toLocaleString("en-US");
const plural = (amount, word) => `${format(amount)} ${word}${amount === 1 ? "" : "s"}`;

function charges(item) {
  const saved = Number(item?.getMetaValue?.(CHARGE_META_KEY));
  return Number.isFinite(saved) ? Math.max(0, Math.min(MAX_CHARGES, Math.floor(saved))) : 0;
}

function setCharges(item, amount) {
  const left = Math.max(0, Math.min(MAX_CHARGES, Math.floor(amount)));
  item.setMetaValue(CHARGE_META_KEY, left > 0 ? left : undefined);
}

function isUltimateIronman(player) {
  const query = { player, mode: "none" };
  api.emitCustomEvent("ironman:mode", query);
  return query.mode === "ultimate";
}

function held(player, item) {
  return player.getInventory().getItems().includes(item);
}

function isEnsouledHead(item) {
  if (!item || item.getId() < 0 || item.getAmount() <= 0) return false;
  return ENSOULED_HEAD_NAME.test(item.getDefinition().getName() ?? "");
}

// ------------------------------------------------------------------ Fill, Check, Uncharge

/** Moves up to `wanted` of the head in `slot` into the bank; returns how many the bank took. */
function bankHead(player, slot, head, wanted) {
  if (head.isPresetItem?.() || head.isUnbankable?.()) return 0;
  // Noted heads share the name; the bank only ever holds the real item.
  const definition = head.getDefinition();
  const id = definition.isNoted() ? definition.unNote() : head.getId();
  const bank = player.getBank(core.Bank.getTabForItem(player, id));
  const copy = head.clone().setId(id).setAmount(wanted);
  const accepted = Math.min(wanted, bank.getAddableAmount(copy));
  if (accepted <= 0) return 0;
  bank.add(copy.setAmount(accepted), false);
  player.getInventory().deleteAtSlot(slot, accepted, false);
  return accepted;
}

/** Fill: one charge sends one ensouled head from the inventory to the bank. */
function fill({ player, item }) {
  if (isUltimateIronman(player)) {
    player.sendMessage(MESSAGE.ultimate);
    return true;
  }
  const before = charges(item);
  if (before <= 0) {
    player.sendMessage(MESSAGE.noCharges);
    return true;
  }
  const inventory = player.getInventory();
  const heads = inventory.getItems()
    .map((head, slot) => ({ head, slot }))
    .filter((entry) => isEnsouledHead(entry.head));
  if (heads.length === 0) {
    player.sendMessage(MESSAGE.noHeads);
    return true;
  }
  let left = before;
  for (const { head, slot } of heads) {
    if (left <= 0) break;
    left -= bankHead(player, slot, head, Math.min(left, head.getAmount()));
  }
  const sent = before - left;
  if (sent <= 0) {
    player.sendMessage(MESSAGE.bankFull);
    return true;
  }
  setCharges(item, left);
  inventory.refreshItems();
  player.sendMessage(`Your soul bearer sends ${plural(sent, "ensouled head")} to your bank. It has ${plural(left, "charge")} left.`);
  return true;
}

function check({ player, item }) {
  const left = charges(item);
  player.sendMessage(left > 0 ? `Your soul bearer has ${plural(left, "charge")} remaining.` : MESSAGE.noCharges);
  return true;
}

/** Uncharge: both runes of every charge come back. */
function uncharge({ player, item }) {
  const left = charges(item);
  if (left <= 0) {
    player.sendMessage(MESSAGE.noCharges);
    return true;
  }
  const inventory = player.getInventory();
  const runes = [bloodRuneId, soulRuneId];
  const slotsNeeded = runes.filter((id) => inventory.getAmount(id) <= 0).length;
  if (slotsNeeded > inventory.getFreeSlots()
      || runes.some((id) => inventory.getAmount(id) > 0 && inventory.getAddableAmount(new core.Item(id, left)) < left)) {
    player.sendMessage(MESSAGE.noSpace);
    return true;
  }
  setCharges(item, 0);
  for (const id of runes) inventory.adds(id, left);
  inventory.refreshItems();
  player.sendMessage(`You remove ${plural(left, "charge")} from your soul bearer.`);
  return true;
}

// ------------------------------------------------------------------ charging

/** How many charges the inventory's runes and the bearer's room allow. */
function chargeable(player, item) {
  const inventory = player.getInventory();
  return Math.max(0, Math.min(MAX_CHARGES - charges(item),
    plainAmount(inventory, bloodRuneId), plainAmount(inventory, soulRuneId)));
}

function addCharges(player, item, wanted) {
  if (!held(player, item) || !Number.isInteger(wanted) || wanted <= 0) return;
  const amount = Math.min(wanted, chargeable(player, item));
  if (amount <= 0) return;
  const inventory = player.getInventory();
  takePlain(inventory, bloodRuneId, amount);
  takePlain(inventory, soulRuneId, amount);
  setCharges(item, charges(item) + amount);
  inventory.refreshItems();
  player.sendMessage(`Your soul bearer now has ${plural(charges(item), "charge")}.`);
}

/** A blood or soul rune used on the soul bearer. */
function chargeWithRunes(event) {
  const { player } = event;
  const item = event.usedItemId === bearerId ? event.usedItem : event.usedWithItem;
  const rune = item === event.usedItem ? event.usedWithItem : event.usedItem;
  if (isUltimateIronman(player)) {
    player.sendMessage(MESSAGE.ultimate);
    return true;
  }
  if (restricted(rune)) {
    player.sendMessage(PRESET_TEXT);
    return true;
  }
  if (charges(item) >= MAX_CHARGES) {
    player.sendMessage(MESSAGE.full);
    return true;
  }
  const most = chargeable(player, item);
  if (most <= 0) {
    player.sendMessage(MESSAGE.needBoth);
    return true;
  }
  player.setEnteredAmountAction({ execute: (amount) => addCharges(player, item, amount) });
  player.getPacketSender().sendEnterAmountPrompt(`How many charges would you like to add? (1 - ${format(most)})`);
  return true;
}

// ------------------------------------------------------------------ bank

function liveBankSlot(player, item) {
  const { Bank } = core;
  return Bank.isOpen(player) && item.getId() === bearerId && item.getAmount() === 1 &&
    player.getBanks().some((bank, tab) => tab !== Bank.BANK_SEARCH_TAB_INDEX && bank?.getItems().includes(item));
}

function setTarget({ player, amount }) {
  player.setAttribute(WITHDRAWAL_CHARGES_ATTRIBUTE, Math.min(MAX_CHARGES, amount));
}

/** Configure-Charges on the banked bearer: how many charges a withdrawn one is topped up to. */
function bankItemOp(event) {
  const { player, item } = event;
  if (event.op !== CONFIGURE_CHARGES_OP || item?.getId?.() !== bearerId) return;
  event.handled = true;
  if (!liveBankSlot(player, item)) return;
  player.setEnteredAmountAction({
    acceptsZero: true,
    execute(amount) {
      if (liveBankSlot(player, item) && Number.isInteger(amount) && amount >= 0) setTarget({ player, amount });
    },
  });
  player.getPacketSender().sendEnterAmountPrompt(`How many charges would you like the item to have on withdrawal? (0 - ${format(MAX_CHARGES)})`);
}

function bankTabs(player) {
  return player.getBanks().filter((bank, tab) => bank && tab !== core.Bank.BANK_SEARCH_TAB_INDEX);
}

function banked(player, id) {
  return bankTabs(player).reduce((total, bank) => total + bank.getAmount(id), 0);
}

function takeBanked(player, id, wanted) {
  let left = wanted;
  for (const bank of bankTabs(player)) {
    const amount = Math.min(left, bank.getAmount(id));
    if (amount <= 0) continue;
    bank.delete(id, amount);
    left -= amount;
  }
}

/** A withdrawn bearer is charged from the banked runes up to the configured amount. */
function withdrawn({ player, items }) {
  const target = Math.min(MAX_CHARGES, Number(player.getAttribute(WITHDRAWAL_CHARGES_ATTRIBUTE)) || 0);
  if (target <= 0 || !Array.isArray(items) || !core.Bank.isOpen(player) || isUltimateIronman(player)) return;
  for (const item of items) {
    if (item?.getId?.() !== bearerId || !held(player, item)) continue;
    const before = charges(item);
    if (before >= target) continue;
    const taken = Math.min(target - before, banked(player, bloodRuneId), banked(player, soulRuneId));
    if (taken > 0) {
      takeBanked(player, bloodRuneId, taken);
      takeBanked(player, soulRuneId, taken);
      setCharges(item, before + taken);
      player.getInventory().refreshItems();
    }
    if (before + taken < target) {
      player.sendMessage(`<col=ff3045>You did not have enough resources to charge your Soul bearer up to ${target}.`);
    }
  }
}

module.exports = {
  name: "SoulBearer",
  description: "Soul bearer: charged with blood and soul runes, Fill sends ensouled heads to the bank, Check, Uncharge and bank Configure-Charges.",
  members: true,
  register(pluginApi) {
    api = pluginApi;
    core = pluginApi.core;
    bearerId = core.ItemIdentifiers.SOUL_BEARER;
    bloodRuneId = core.ItemIdentifiers.BLOOD_RUNE;
    soulRuneId = core.ItemIdentifiers.SOUL_RUNE;
    api.persistAttribute(WITHDRAWAL_CHARGES_ATTRIBUTE, 0);
    api.onItemAction("Soul bearer", { Fill: fill, Check: check, Uncharge: uncharge });
    api.onItemOnItem("Blood rune", "Soul bearer", chargeWithRunes, { noted: false });
    api.onItemOnItem("Soul rune", "Soul bearer", chargeWithRunes, { noted: false });
    api.onCustomEvent(core.Bank.ITEM_OP_EVENT, bankItemOp);
    api.onCustomEvent(core.Bank.WITHDRAWN_ITEMS_EVENT, withdrawn);
    api.onCustomEvent(SET_ALL_EVENT, setTarget);
  },
  _test: { MAX_CHARGES, CHARGE_META_KEY, WITHDRAWAL_CHARGES_ATTRIBUTE, MESSAGE, charges, setCharges },
};
