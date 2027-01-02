const { raiseBusy, endBusy } = require("./BondBusy");

// Old school bond (13190) trades; any transfer turns it into the untradeable
// variant (13192). The cache already carries both names, examines, options and
// the 1 gp price on the untradeable copy; only the behaviour lives here.
const TRADEABLE_BOND = 13190; // ItemID.OSRS_BOND
const UNTRADEABLE_BOND = 13192; // ItemID.OSRS_BOND_UNTRADEABLE
const BOND_IDS = new Set([TRADEABLE_BOND, UNTRADEABLE_BOND]);
const COINS = 995;
const MEMBERSHIP_ATTRIBUTE = "bond-membership-expiry";
const DAY_MS = 24 * 60 * 60 * 1000;
const CONVERT_RATE = 0.1;
// Wiki: 14 days for 1 bond, 29 for 2, 45 for 3, 12 months for 20.
const REDEEM_PACKAGES = [
  { bonds: 1, days: 14 },
  { bonds: 2, days: 29 },
  { bonds: 3, days: 45 },
  { bonds: 20, days: 365 },
];
const GE_OFFER_CONFIRMED = "ge:offer-confirmed";
const GE_OFFER_COLLECTED = "ge:offer-collected";

// The bond pouch (Account Management > Bond Pouch). Wiki: an account feature holding up to 100
// bonds of either kind. Interfaces and scripts from the cache: 861 bond_main (onLoad 1146),
// 863 bond_management (onLoad 1929), 862 bond_convert (onLoad 1139, a count dialog in 863:24).
const POUCH_ATTRIBUTES = {
  [TRADEABLE_BOND]: "bonds:pouch-tradeable",
  [UNTRADEABLE_BOND]: "bonds:pouch-untradeable",
};
const POUCH_QUANTITY_ATTRIBUTE = "bonds:pouch-quantity";
const POUCH_CAPACITY = 100;
const POUCH_FULL_MESSAGE = "Your bonds pouch is full. Please empty it before buying more.";
const ACCOUNT_INTERFACE = 109;
const REFUSING_INTERFACES = new Set([465, 213]); // ge_offers, bankpin_keypad
const NPC_LINE_INTERFACE = 231; // chat_left
const BOND_MAIN_INTERFACE = 861;
const BOND_CONVERT_INTERFACE = 862;
const BOND_MANAGEMENT_INTERFACE = 863;
const uid = (group, child) => (group << 16) | child;
// account:bond_button, action "Bond Pouch". With a PIN not yet entered this session it opens the Bank PIN keypad titled
// "Old School Bonds" first (rsprox 2246 t489).
const BOND_POUCH_BUTTON = uid(ACCOUNT_INTERFACE, 37);
// settings_side:bondoptions, "Open Bond Pouch" on the Settings tab: the same, the keypad included (rsprox 1375, 1376,
// 2517, 2979, 211, local 1001841-1001848).
const SETTINGS_SIDE_INTERFACE = 116;
const SETTINGS_BOND_BUTTON = uid(SETTINGS_SIDE_INTERFACE, 33);
// bond_main:bond_pouch_top and bond_pouch_body (7 before rev 242), "View Your Bonds": live answers both
// (rsprox.com fdbd1556e91044a0bea7861b9ac28088 t76, 6298958ffe9e4a2f8feb9f0efce9b73f t13).
const VIEW_BONDS_BUTTONS = [uid(BOND_MAIN_INTERFACE, 4), uid(BOND_MAIN_INTERFACE, 8)];
const BACK_BUTTON = uid(BOND_MANAGEMENT_INTERFACE, 2); // script 1929: "Buy or Redeem Bonds"
const CONVERT_BUTTON = uid(BOND_MANAGEMENT_INTERFACE, 23); // script 1929: "Convert"
const CONVERT_DIALOG_TARGET = uid(BOND_MANAGEMENT_INTERFACE, 24);
// Script 1930 builds a "Move to Inventory" and a "Move to Pouch" button per bond kind.
const MOVE_BUTTONS = new Map([
  [uid(BOND_MANAGEMENT_INTERFACE, 11), { id: TRADEABLE_BOND, toPouch: false }],
  [uid(BOND_MANAGEMENT_INTERFACE, 12), { id: TRADEABLE_BOND, toPouch: true }],
  [uid(BOND_MANAGEMENT_INTERFACE, 14), { id: UNTRADEABLE_BOND, toPouch: false }],
  [uid(BOND_MANAGEMENT_INTERFACE, 15), { id: UNTRADEABLE_BOND, toPouch: true }],
]);
// Script 2420: the 1 / 5 / All / X buttons set varbit 11795 to 0 / 1 / 2 / 3.
const QUANTITY_VARBIT = 11795;
const QUANTITY_BUTTONS = new Map([
  [uid(BOND_MANAGEMENT_INTERFACE, 17), 0],
  [uid(BOND_MANAGEMENT_INTERFACE, 18), 1],
  [uid(BOND_MANAGEMENT_INTERFACE, 19), 3],
  [uid(BOND_MANAGEMENT_INTERFACE, 20), 2],
]);
const QUANTITY_AMOUNTS = [1, 5, Infinity];
const QUANTITY_X = 3;
// Scripts 1277 / 1932 read the account-wide totals (inventory + bank + pouch) from these
// varps and subtract the pouch and inventory to show the bank; 1142 and 1145 read the
// convert fee (263) and the bank's coins (264); inventory 536 is the pouch's contents.
const TRADEABLE_TOTAL_VARP = 261;
const UNTRADEABLE_TOTAL_VARP = 262;
const CONVERT_FEE_VARP = 263;
const BANK_COINS_VARP = 264;
const POUCH_INVENTORY = 536; // InventoryID.BONDS_POUCH
const MAX_INT = 0x7fffffff;

// bond_preferredmenu: 1 once the player has looked at their bonds, 0 once back at bond_main. Open Bond Pouch then opens
// that window again, until the logout (rsprox.com 6298958ffe9e4a2f8feb9f0efce9b73f t13, t50, t54).
const PREFERRED_MENU_VARBIT = 15340;
const PREFERRED_MENU_ATTRIBUTE = "bonds:preferred-menu";

let pluginApi;

/** Where the clicked bond is now, wherever it was dragged to; -1 once it is gone. A spent Item stays in its slot without its id. */
function slotOf(player, { item, itemId }) {
  return BOND_IDS.has(itemId) && item?.getId() === itemId ? player.getInventory().getItems().indexOf(item) : -1;
}

function convertFee() {
  // Wiki: 10% of the tradeable bond's Grand Exchange value, paid in coins.
  return Math.max(1, Math.floor(pluginApi.core.ItemDefinition.forId(TRADEABLE_BOND).getGrandExchangeValue() * CONVERT_RATE));
}

function pouchAmount(player, id) {
  return Number(player.getAttribute(POUCH_ATTRIBUTES[id])) || 0;
}

function pouchTotal(player) {
  return pouchAmount(player, TRADEABLE_BOND) + pouchAmount(player, UNTRADEABLE_BOND);
}

// Redeeming draws on the inventory first, then the pouch (the redeem text counts both).
function bondCount(player) {
  const inventory = player.getInventory();
  return inventory.getAmount(TRADEABLE_BOND) + inventory.getAmount(UNTRADEABLE_BOND) + pouchTotal(player);
}

/** Spends the clicked bond first, then the others. */
function consumeBonds(event, amount) {
  const { player } = event;
  const inventory = player.getInventory();
  let remaining = amount;
  const clicked = slotOf(player, event);
  if (clicked >= 0) {
    inventory.deleteAtSlot(clicked, 1, false);
    remaining--;
  }
  for (const id of [UNTRADEABLE_BOND, TRADEABLE_BOND]) {
    const take = Math.min(remaining, inventory.getAmount(id));
    if (take > 0) {
      inventory.deleteNumber(id, take);
      remaining -= take;
    }
  }
  for (const id of [UNTRADEABLE_BOND, TRADEABLE_BOND]) {
    const take = Math.min(remaining, pouchAmount(player, id));
    if (take > 0) {
      player.setAttribute(POUCH_ATTRIBUTES[id], pouchAmount(player, id) - take);
      remaining -= take;
    }
  }
  inventory.refreshItems();
  sendPouch(player);
}

function redeem(event, bonds, days) {
  const { player } = event;
  if (bondCount(player) < bonds) {
    player.sendMessage("You do not have enough bonds.");
    return;
  }
  consumeBonds(event, bonds);
  const now = Date.now();
  const current = Number(player.getAttribute(MEMBERSHIP_ATTRIBUTE)) || 0;
  const expiry = Math.max(now, current) + days * DAY_MS;
  player.setAttribute(MEMBERSHIP_ATTRIBUTE, expiry);
  pluginApi.emitCustomEvent("persistence:save", { player, reason: "bond-redemption" });
  const total = Math.ceil((expiry - now) / DAY_MS);
  player.sendMessage(
    `You redeem ${bonds} bond${bonds === 1 ? "" : "s"} for ${days} days of membership. You have ${total} days of membership remaining.`
  );
}

function showRedeemOptions(event) {
  const player = event.player;
  const held = bondCount(player);
  const options = [];
  for (const pkg of REDEEM_PACKAGES) {
    if (held < pkg.bonds) continue;
    options.push(
      `${pkg.days} days (${pkg.bonds} bond${pkg.bonds === 1 ? "" : "s"})`,
      () => redeem(event, pkg.bonds, pkg.days)
    );
  }
  options.push("Cancel", () => {});
  pluginApi.sendMultiChatboxPrompt(player, "Redeem your bond", ...options);
}

function redeemBond(event) {
  const { player } = event;
  // The Bank PIN guards this (Wiki: Bank_PIN); a locked PIN asks first, then reopens it.
  const pin = { player, feature: "bond", resume: () => redeemBond(event) };
  pluginApi.emitCustomEvent("bank-pin:guard", pin);
  if (pin.locked) return;
  showRedeemOptions(event);
}

/** Spends `amount` coins from the inventory, then the bank (2025 convert update). */
function spendCoins(player, amount) {
  const inventory = player.getInventory();
  const carried = inventory.getAmount(COINS);
  if (carried >= amount) {
    inventory.deleteNumber(COINS, amount);
    inventory.refreshItems();
    return true;
  }
  const bank = player.getBank(pluginApi.core.Bank.getTabForItem(player, COINS));
  if (carried + bank.getAmount(COINS) < amount) {
    return false;
  }
  inventory.deleteNumber(COINS, carried);
  bank.deleteNumber(COINS, amount - carried);
  inventory.refreshItems();
  bank.refreshItems();
  return true;
}

/** Pays 10% of the GE value per bond, then turns the untradeable bonds in these inventory slots tradeable. */
function convertSlots(player, slots) {
  const inventory = player.getInventory();
  const fee = convertFee() * slots.length;
  const plural = slots.length === 1 ? "" : "s";
  if (!spendCoins(player, fee)) {
    player.sendMessage(
      `You need ${fee.toLocaleString("en-US")} coins to convert ${plural ? "these bonds" : "this bond"} into ${
        plural ? "tradeable bonds" : "a tradeable bond"
      }.`
    );
    return;
  }
  for (const slot of slots) {
    inventory.setItem(slot, new pluginApi.core.Item(TRADEABLE_BOND));
  }
  inventory.refreshItems();
  pluginApi.emitCustomEvent("persistence:save", { player, reason: "bond-conversion" });
  player.sendMessage(
    plural
      ? `${slots.length} Old School Bonds have been converted. They can now be traded to other players.` // rsprox.com c3e724855b63454b9477ec92b5ecc275 t125
      : "One Old School Bond has been converted. It can now be traded to another player." // rsprox 3054 t70
  );
  sendPouch(player);
}

/**
 * Turns up to `count` tradeable bonds in `container` into untradeable ones. `bankOwner`: the container is
 * that player's bank tab, so a split-off untradeable stack joins the tab already holding untradeable bonds.
 */
function convertHeldBonds(container, count, bankOwner = null) {
  let remaining = count;
  const items = container.getItems();
  for (let slot = 0; slot < items.length && remaining > 0; slot++) {
    const item = items[slot];
    if (item?.getId?.() !== TRADEABLE_BOND) {
      continue;
    }
    const amount = item.getAmount();
    const converted = Math.min(remaining, amount);
    const { Item } = pluginApi.core;
    const { Bank } = pluginApi.core;
    const heldTab = bankOwner ? bankOwner.getBank(Bank.getTabForItem(bankOwner, UNTRADEABLE_BOND)) : null;
    if (converted === amount && heldTab?.getAmount(UNTRADEABLE_BOND) > 0) {
      // The whole stack is the bought bonds, and untradeable bonds are already banked: join that stack.
      const whole = new Item(UNTRADEABLE_BOND, amount);
      const place = () => {
        if (heldTab.getAddableAmount(whole) < amount) return false;
        container.deletedItem(new Item(TRADEABLE_BOND, amount), slot, false);
        heldTab.add(whole, false);
        return true;
      };
      if (!Bank.withoutLimit(bankOwner, place)) continue;
      container.refreshItems();
      if (heldTab !== container) heldTab.refreshItems();
      slot--;
    } else if (converted === amount) {
      container.setItem(slot, new Item(UNTRADEABLE_BOND, amount));
    } else {
      // A bank stacks bonds: a bought one collected onto bonds already banked is split off that stack, into
      // the tab holding untradeable bonds. The split needs at most one more slot, so a full bank still takes it.
      const split = new Item(UNTRADEABLE_BOND, converted);
      const target = heldTab ?? container;
      const place = () => {
        if (target.getAddableAmount(split) < converted) return false;
        container.setItem(slot, new Item(TRADEABLE_BOND, amount - converted));
        target.add(split, false);
        return true;
      };
      if (!(bankOwner ? Bank.withoutLimit(bankOwner, place) : place())) continue;
      if (target !== container) target.refreshItems();
    }
    remaining -= converted;
  }
  container.refreshItems();
}

function protectBondDrop(event) {
  if (!BOND_IDS.has(event.itemId)) {
    return;
  }
  event.player.sendMessage("This object cannot be dropped or destroyed.");
  event.handled = true;
}

function keepBondOnDeath(event) {
  if (BOND_IDS.has(event.item?.getId?.())) {
    event.keep = true;
  }
}

function donateBond(event) {
  const { player, target, item } = event;
  if (!item || !BOND_IDS.has(item.getId())) {
    return;
  }
  event.handled = true;
  // Wiki: an untradeable bond cannot be donated.
  if (item.getId() !== TRADEABLE_BOND) {
    player.sendMessage("You cannot donate an untradeable bond.");
    return;
  }
  if (target.getInventory().getFreeSlots() < 1) {
    player.sendMessage(`${target.getDisplayName()} does not have enough inventory space.`);
    return;
  }
  // As a trade: when one of the two can't be saved, nothing changes hands.
  const saving = { players: [player, target], allowed: true };
  pluginApi.emitCustomEvent("persistence:can-save", saving);
  if (!saving.allowed) {
    player.sendMessage("The bond could not be given. You keep it."); // Ours
    return;
  }
  const slot = slotOf(player, event);
  if (slot < 0) return;
  player.getInventory().deleteAtSlot(slot, 1);
  target.getInventory().adds(UNTRADEABLE_BOND, 1);
  pluginApi.emitCustomEvent("persistence:save", { players: [player, target], reason: "bond-transfer" });
  player.sendMessage(`You give ${target.getDisplayName()} a bond.`);
  target.sendMessage(`${player.getDisplayName()} gives you a bond.`);
}

/** Wiki: a traded bond becomes untradeable for whoever receives it. */
function convertTradedBonds(event) {
  let received = 0;
  for (const item of event.received ?? []) {
    if (item?.getId?.() === TRADEABLE_BOND) {
      received += item.getAmount();
    }
  }
  if (received > 0) {
    convertHeldBonds(event.player.getInventory(), received);
  }
}

/** The same for a bond won in a duel: a stake is a transfer too. */
function convertWonBonds({ items }) {
  for (const item of items) if (item.getId() === TRADEABLE_BOND) item.setId(UNTRADEABLE_BOND);
}

/** Grand Exchange: an untradeable bond cannot be listed for sale. */
function vetoUntradeableSale(event) {
  if (!event?.sell || event.itemId !== UNTRADEABLE_BOND) {
    return;
  }
  event.accepted = false;
  event.player.sendMessage("You cannot sell an untradeable bond on the Grand Exchange.");
}

/** Grand Exchange: a bond bought from an offer arrives untradeable. */
function convertCollectedBond(event) {
  // A bond handed back from an aborted sell was never bought: it stays tradeable.
  if (event?.itemId !== TRADEABLE_BOND || !event.container || event.returned) {
    return;
  }
  convertHeldBonds(event.container, event.amount, event.destination === "bank" ? event.player : null);
}

const MOVE_BUTTON_IDS = [...MOVE_BUTTONS.keys()];
const QUANTITY_BUTTON_IDS = [...QUANTITY_BUTTONS.keys()];

function bankAmount(player, id) {
  return player.getBank(pluginApi.core.Bank.getTabForItem(player, id)).getAmount(id);
}

/** Sends the totals, fee and pouch contents the cache scripts read to draw the pouch interfaces. */
function sendPouch(player) {
  const inventory = player.getInventory();
  const total = (id) => inventory.getAmount(id) + pouchAmount(player, id) + bankAmount(player, id);
  player
    .getPacketSender()
    .sendConfig(TRADEABLE_TOTAL_VARP, total(TRADEABLE_BOND))
    .sendConfig(UNTRADEABLE_TOTAL_VARP, total(UNTRADEABLE_BOND))
    .sendConfig(CONVERT_FEE_VARP, convertFee())
    .sendConfig(BANK_COINS_VARP, Math.min(MAX_INT, bankAmount(player, COINS)))
    .sendInventory(
      POUCH_INVENTORY,
      2,
      [TRADEABLE_BOND, UNTRADEABLE_BOND].map((id) => (pouchAmount(player, id) > 0 ? { id, amount: pouchAmount(player, id) } : null))
    );
}

/** Opens one of the two windows, which Open Bond Pouch then goes back to. */
function openWindow(player, interfaceId, preferred) {
  const replaced = player.getInterfaceId();
  player.setAttribute(PREFERRED_MENU_ATTRIBUTE, preferred);
  player.getPacketSender().sendVarbit(PREFERRED_MENU_VARBIT, preferred).sendInterface(interfaceId);
  raiseBusy(player, replaced);
}

function openBondMain({ player }) {
  openWindow(player, BOND_MAIN_INTERFACE, 0);
  sendPouch(player);
  return true;
}

/**
 * Live refuses Open Bond Pouch over the Grand Exchange (rsprox.com 462c4b27737d454a9931ec754ad71435 t33), the PIN keypad (a
 * second press, rsprox 1375 t679-680) and an NPC's line (rsprox.com 9bf40cfad3da4f30ad507d01e4f0ab4e t16), and what is open
 * stays. Live may refuse over other windows too. None is recorded, so they give way.
 */
function refusedWhileBusy(player) {
  if (!REFUSING_INTERFACES.has(player.getInterfaceId())
    && !player.getPacketSender().isChatboxInterface(NPC_LINE_INTERFACE)) return false;
  player.sendMessage("Please finish what you are doing first.");
  return true;
}

/** The window the player looked at last. */
function openLastWindow(event) {
  return event.player.getAttribute(PREFERRED_MENU_ATTRIBUTE) === 1 ? openPouch(event) : openBondMain(event);
}

/** Open Bond Pouch on the Account tab and on the Settings tab: the Bank PIN first when it is locked (recorded for both). */
function openFromButton(event) {
  if (refusedWhileBusy(event.player)) return true;
  const pin = { player: event.player, feature: "bond", resume: () => openLastWindow(event) };
  pluginApi.emitCustomEvent("bank-pin:guard", pin);
  if (pin.locked) return true;
  return openLastWindow(event);
}

function openPouch({ player }) {
  openWindow(player, BOND_MANAGEMENT_INTERFACE, 1);
  player.getPacketSender().sendVarbit(QUANTITY_VARBIT, Number(player.getAttribute(POUCH_QUANTITY_ATTRIBUTE)) || 0);
  sendPouch(player);
  return true;
}

function selectQuantity({ player, buttonId }) {
  const quantity = QUANTITY_BUTTONS.get(buttonId);
  player.setAttribute(POUCH_QUANTITY_ATTRIBUTE, quantity);
  player.getPacketSender().sendVarbit(QUANTITY_VARBIT, quantity);
  return true;
}

/** Moves up to `wanted` bonds between the inventory and the pouch, keeping the pouch at its cap. `slot`: the one bond to take. */
function moveBonds(player, id, toPouch, wanted, slot = -1) {
  const inventory = player.getInventory();
  let amount;
  if (toPouch) {
    amount = Math.min(wanted, inventory.getAmount(id), POUCH_CAPACITY - pouchTotal(player));
    if (amount <= 0) {
      if (inventory.getAmount(id) > 0) player.sendMessage(POUCH_FULL_MESSAGE);
      return;
    }
    if (slot >= 0) inventory.deleteAtSlot(slot, amount, false);
    else inventory.deleteNumber(id, amount);
    player.setAttribute(POUCH_ATTRIBUTES[id], pouchAmount(player, id) + amount);
  } else {
    if (pouchAmount(player, id) === 0) {
      // Recorded for the tradeable bond (rsprox.com 7d43e690ce02486f82458849f7787ba0 t57). Inferred for the other.
      player.sendMessage(`There are no ${id === TRADEABLE_BOND ? "tradeable" : "untradeable"} bonds in your bond pouch.`);
      return;
    }
    amount = Math.min(wanted, pouchAmount(player, id), inventory.getAddableAmount(new pluginApi.core.Item(id, MAX_INT)));
    if (amount <= 0) {
      if (pouchAmount(player, id) > 0) player.sendMessage("You don't have enough inventory space.");
      return;
    }
    player.setAttribute(POUCH_ATTRIBUTES[id], pouchAmount(player, id) - amount);
    inventory.adds(id, amount);
  }
  inventory.refreshItems();
  pluginApi.emitCustomEvent("persistence:save", { player, reason: "bond-pouch" });
  sendPouch(player);
}

/**
 * An amount packet names no question. One typed for a question that another has replaced since is dropped: a Move-X answer
 * must not pay for conversions. The Convert dialog itself never sends more than the untradeable bonds in the inventory
 * (script 1142), so a larger number is another question's too: a PIN typed twice. The dialog stays.
 */
function dropStaleAmount(event) {
  const { packet, player } = event;
  if (packet.type !== "dialogue_amount") return;
  const question = player.getEnteredAmountAction()?.bondQuestion;
  if (event.clickedAmount?.bondQuestion !== question) event.handled = true;
  else if (question === CONVERT_BUTTON && packet.amount > player.getInventory().getAmount(UNTRADEABLE_BOND)) event.handled = true;
}

function movePouchBonds({ player, buttonId }) {
  const { id, toPouch } = MOVE_BUTTONS.get(buttonId);
  const quantity = Number(player.getAttribute(POUCH_QUANTITY_ATTRIBUTE)) || 0;
  if (quantity === QUANTITY_X) {
    player.setEnteredAmountAction({
      bondQuestion: buttonId,
      execute: (amount) => {
        if (player.getInterfaceId?.() !== BOND_MANAGEMENT_INTERFACE) return;
        moveBonds(player, id, toPouch, amount);
      },
    });
    player.getPacketSender().sendEnterAmountPrompt(toPouch ? "Move how many bonds to your pouch?" : "Move how many bonds to your inventory?");
    return true;
  }
  moveBonds(player, id, toPouch, QUANTITY_AMOUNTS[quantity]);
  return true;
}

/** The bond's "Deposit" item option: the clicked bond goes into the pouch. */
function depositBond(event) {
  const slot = slotOf(event.player, event);
  if (slot >= 0) moveBonds(event.player, event.itemId, true, 1, slot);
}

/** Converts up to `count` bonds: the clicked one first, then the others in inventory order. */
function convertPouchBonds(event, count) {
  const { player } = event;
  const clicked = slotOf(player, event);
  const slots = clicked >= 0 ? [clicked] : [];
  player.getInventory().getItems().forEach((item, slot) => {
    if (slots.length < count && slot !== clicked && item?.getId?.() === UNTRADEABLE_BOND) slots.push(slot);
  });
  convertSlots(player, slots);
}

function refusedWithoutBonds(player) {
  if (player.getInventory().getAmount(UNTRADEABLE_BOND) > 0) return false;
  player.sendMessage("You don't have any untradeable bonds in your inventory to convert."); // rsprox local 1000356 t73
  return true;
}

/**
 * "Convert" in the pouch opens the count dialog (862); its Accept sends the count back as an amount. The item's own
 * "Convert" opens the pouch with that dialog on it, and converts nothing by itself (rsprox 3054 t65-73).
 */
function openConvertDialog(event) {
  const { player } = event;
  // Behind the keypad the last bond can have gone into the pouch.
  const pin = { player, feature: "bond", resume: () => refusedWithoutBonds(player) || openConvertDialog(event) };
  pluginApi.emitCustomEvent("bank-pin:guard", pin);
  if (pin.locked) return true;
  if (player.getInterfaceId() !== BOND_MANAGEMENT_INTERFACE) openPouch(event);
  sendPouch(player);
  // A Move-X prompt still in the chatbox would answer this question, which costs coins.
  player.getPacketSender().abortInputPrompt().sendSubInterface(CONVERT_DIALOG_TARGET, BOND_CONVERT_INTERFACE, 0);
  player.setEnteredAmountAction({
    bondQuestion: CONVERT_BUTTON,
    acceptsZero: true, // Cancel
    execute: (amount) => {
      // A stale action (the pouch was left without answering) must not turn a later amount entry into a conversion.
      if (player.getInterfaceId?.() !== BOND_MANAGEMENT_INTERFACE) return;
      player.getPacketSender().closeInterface(BOND_CONVERT_INTERFACE);
      if (amount > 0) convertPouchBonds(event, amount);
    },
  });
  return true;
}

/** The pouch's Convert button. A click that comes after the pouch was closed opens nothing. */
function convertFromPouch(event) {
  const { player } = event;
  if (player.getInterfaceId() !== BOND_MANAGEMENT_INTERFACE) return true;
  return refusedWithoutBonds(player) || openConvertDialog(event);
}

/** A window's button counts only while that window is open: the Bank PIN is asked when it opens. */
function whileOpen(interfaceId, handler) {
  return (event) => event.player.getInterfaceId() !== interfaceId || handler(event);
}

module.exports = {
  name: "Bonds",
  description: "Old school bonds: tradeable and untradeable forms, bond pouch interface, redeeming for membership days, converting and gifting bonds.",
  register(api) {
    pluginApi = api;
    api.persistAttribute(MEMBERSHIP_ATTRIBUTE);
    api.persistAttribute(POUCH_ATTRIBUTES[TRADEABLE_BOND], 0);
    api.persistAttribute(POUCH_ATTRIBUTES[UNTRADEABLE_BOND], 0);
    api.onItemAction("Old school bond", { Redeem: redeemBond, Deposit: depositBond });
    api.onItemAction("Old school bond (untradeable)", { Redeem: redeemBond, Convert: openConvertDialog, Deposit: depositBond });
    api.onInterfaceActionButton([BOND_POUCH_BUTTON, SETTINGS_BOND_BUTTON], openFromButton);
    api.onInterfaceActionButton(BACK_BUTTON, whileOpen(BOND_MANAGEMENT_INTERFACE, openBondMain));
    api.onInterfaceActionButton(VIEW_BONDS_BUTTONS, whileOpen(BOND_MAIN_INTERFACE, openPouch));
    api.onCustomEvent("player:input", dropStaleAmount);
    api.onCustomEvent("interface:changed", endBusy);
    api.onInterfaceActionButton(MOVE_BUTTON_IDS, whileOpen(BOND_MANAGEMENT_INTERFACE, movePouchBonds));
    api.onInterfaceActionButton(QUANTITY_BUTTON_IDS, selectQuantity);
    api.onInterfaceActionButton(CONVERT_BUTTON, convertFromPouch);
    api.onItemDropPolicy(protectBondDrop);
    // The bank incinerator asks this instead of the drop policy.
    api.onCustomEvent("destroy-item:allowed", (request) => {
      if (!BOND_IDS.has(request.itemId)) return;
      request.allowed = false;
      request.message = "This object cannot be dropped or destroyed.";
    });
    api.onShouldKeepItemOnDeath(keepBondOnDeath);
    api.onItemOnPlayer(donateBond);
    api.onTradeCompleted(convertTradedBonds);
    api.onCustomEvent("duelarena:winnings", convertWonBonds);
    api.onCustomEvent(GE_OFFER_CONFIRMED, vetoUntradeableSale);
    api.onCustomEvent(GE_OFFER_COLLECTED, convertCollectedBond);
  },
};
