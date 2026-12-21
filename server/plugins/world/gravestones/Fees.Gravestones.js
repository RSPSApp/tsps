"use strict";

/**
 * Death fees.
 *
 * A grave (the client's gravestone_generic_window_set works out the same bands): items worth
 * less than 100,000 coins are free; the rest cost 1,000, 10,000 or 100,000 coins each, by value
 * band (under 1m, under 10m, 10m and up), 500,000 at most in all. Ironmen pay half.
 *
 * Death's Office (Wiki: Death's Office): 5% of the value of each item worth 100,000 or more,
 * nothing for the rest; ironmen pay half.
 *
 * Paying: several sources can share a fee, as live (Payment.Gravestones).
 */
const Common = require("./Common.Gravestones");
const Payment = require("./Payment.Gravestones");
const Storage = require("./Storage.Gravestones");

const FREE_UNDER = 100000;
const BANDS = [
  { from: 10000000, fee: 100000 },
  { from: 1000000, fee: 10000 },
  { from: FREE_UNDER, fee: 1000 },
];
const FEE_CAP = 500000;
const OFFICE_PERCENT = 5;

/**
 * Breakables live leaves free although their repair cost is 100,000 or more, so their repair cost is
 * not their worth: Void knight gloves (120,000; Items Kept on Death 228/02286 and 237/04030, while
 * elite void and the void helms in the same lists are charged) and the Assembler max cape (240,000;
 * 231/02979), each with its (l) form. No rule over the repair costs fits them: a dragon defender at
 * 240,000 and the void helms at 160,000 are charged.
 */
const REPAIR_COST_NOT_WORTH = new Set([8842, 24182, 21898, 24135]);

function discount(fee, iron) {
  return iron ? Math.floor(fee / 2) : fee;
}

/** The existing GE buy quote for tradeable items, else the cache value; untradeables below. */
function feeValue(id) {
  const definition = Common.definition(id);
  if (!definition.isTradeable()) return untradeableValue(id, definition);
  return definition.hasGrandExchangeValue() ? Math.max(0, definition.getGrandExchangeValue()) : Common.value(id);
}

/**
 * An untradeable is worth the most of its cache value, Perdu's repair cost when it is a breakable
 * (`broken-items:repair-cost`, broken-items.json), and the worth of the tradeable parts it splits
 * into on a PvP death (`deathComponents`, item-gameplay.json). Live charges an infernal cape, a
 * fire cape, a fighter torso, a dragon defender, elite void and the Pest Control helms, whose cache
 * values are under 100,000 (docs/gravestones.md, "Item values").
 */
function untradeableValue(id, definition) {
  let worth = Common.value(id);
  const repair = { itemId: id, cost: null };
  if (!REPAIR_COST_NOT_WORTH.has(id)) Common.api().emitCustomEvent("broken-items:repair-cost", repair);
  if (repair.cost > worth) worth = repair.cost;
  const parts = definition.getDeathComponents?.() ?? [];
  if (parts.length > 0) {
    const sum = parts.reduce((total, part) => (part === id ? total : total + feeValue(part)), 0);
    if (sum > worth) worth = sum;
  }
  return worth;
}

function isPaid(id) {
  return feeValue(id) >= FREE_UNDER;
}

function graveFee(records, iron) {
  let total = 0;
  for (const { id, amount } of records) {
    const band = BANDS.find(({ from }) => feeValue(id) >= from);
    if (band) total += discount(band.fee * amount, iron);
  }
  return Math.min(total, discount(FEE_CAP, iron));
}

/**
 * The gravestone_feethreshold_* varbit for `threshold`: one past the first slot worth less, or 0
 * when none is. The client counts the slots before it as the pricier band.
 */
function threshold(records, under) {
  const index = records.findIndex(({ id }) => feeValue(id) < under);
  return index < 0 ? 0 : index + 1;
}

function sendThresholds(player, records) {
  Common.setVarbit(player, "under100k", threshold(records, FREE_UNDER));
  Common.setVarbit(player, "under1m", threshold(records, 1000000));
  Common.setVarbit(player, "under10m", threshold(records, 10000000));
}

function officeFee(id, iron) {
  const worth = feeValue(id);
  if (worth < FREE_UNDER) return 0;
  return discount(Math.floor((worth * OFFICE_PERCENT) / 100), iron);
}

function bankTabWithCoins(player) {
  const { Bank } = Common.core();
  const tab = Bank.getTabForItem(player, Common.COINS);
  return tab == null || tab < 0 ? null : player.getBank(tab);
}

/** What can pay a fee. An Ultimate Ironman has neither a bank nor a Coffer (Wiki, Death's Coffer). */
function funds(player, stored) {
  const ultimate = Common.ironmanMode(player) === "ultimate";
  return {
    coffer: ultimate ? 0 : Storage.coffer(player),
    inventory: player.getInventory().getAmount(Common.COINS),
    bank: ultimate ? 0 : bankTabWithCoins(player)?.getAmount(Common.COINS) ?? 0,
    stored: Payment.storedCoins(stored),
  };
}

/** What each source would pay of `fee` (Payment.Gravestones), or null when they can't. */
function quote(player, fee, { stored = [], office = false } = {}) {
  return Payment.split(fee, funds(player, stored), office);
}

/** Takes the Coffer's, inventory's and bank's parts, as quoted this tick. Returns the lines. */
function take(player, fee, parts, office = false) {
  if (parts.inventory > 0) {
    player.getInventory().deleteNumber(Common.COINS, parts.inventory);
    player.getInventory().refreshItems();
  }
  if (parts.bank > 0) {
    const bank = bankTabWithCoins(player);
    bank.deleteNumber(Common.COINS, parts.bank);
    bank.refreshItems();
  }
  if (parts.coffer > 0) Storage.setCoffer(player, Storage.coffer(player) - parts.coffer);
  return [
    parts.bank > 0 ? Payment.bankLine(parts.bank, office) : null,
    Payment.chargeLine(fee, parts, Storage.coffer(player), office),
  ].filter(Boolean);
}

/**
 * Pays `fee` with `stored`, the items it is owed for, as one of the sources. Returns what is left of them (null where a
 * stack of coins was used up) and the lines, or null, and nothing taken, when it can't be paid.
 */
function pay(player, fee, { stored = [], office = false } = {}) {
  const parts = quote(player, fee, { stored, office });
  if (!parts) return null;
  const left = Payment.takeStored(stored, parts.stored);
  return { stored: left, lines: take(player, fee, parts, office) };
}

/** Takes `fee` from the first source that covers all of it (a service's part, see `gravestones:pay-fee`). */
function payFromOne(player, fee) {
  const available = funds(player, []);
  const source = ["coffer", "inventory", "bank"].find((name) => available[name] >= fee);
  if (!source) return null;
  const [message] = take(player, fee, { coffer: 0, inventory: 0, bank: 0, [source]: fee });
  return { source, message };
}

module.exports = { FREE_UNDER, feeValue, isPaid, graveFee, threshold, sendThresholds, officeFee, quote, pay, payFromOne };
