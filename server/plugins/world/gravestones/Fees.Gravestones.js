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

/**
 * What each untradeable is made of: `[item id, quantity]` parts, from the Wiki's recipes, or the
 * tradeable new version of a used one (osrsreboxed-db `docs/untradeable-components.json`).
 */
const COMPONENTS = require("../../../data/definitions/untradeable-components.json");
/** What the guide risk value counts some untradeables as, by ItemIdentifiers name (`riskValues`). */
const RISK_VALUES = require("../data/guide-risk-values.json");

/** Ornamented item id -> its plain item and kit (`riskWorth`), for the ones COMPONENTS leaves out. */
const KIT_PARTS = new Map(require("../../items/data/ornament-kits.json").kits
  .map(({ result, base, kit }) => [result, kit > 0 ? [[base, 1], [kit, 1]] : [[base, 1]]]));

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

/**
 * Untradeables live leaves free although COMPONENTS gives them tradeable parts: the Rune pouch, made
 * by redeeming a Rune pouch note, free in 16 Items Kept on Death recordings (228/02286 to 239/04266),
 * and the Eternal teleport crystal (237/04060, 238/01240, 238/01244), with their other ids.
 */
const PARTS_NOT_WORTH = new Set([12791, 24416, 27086, 23946]);

let riskIds = null;

/**
 * RISK_VALUES by item id, looked up on first use, when Common has the api: `recorded`, the value a recording shows, and
 * `forms`, a charged or restyled untradeable -> the tradeable item it is without that.
 */
function riskValues() {
  if (riskIds) return riskIds;
  const { ItemIdentifiers } = Common.core();
  const idOf = (name) => {
    if (!Number.isInteger(ItemIdentifiers[name])) throw new Error(`guide-risk-values.json: unknown item ${name}`);
    return ItemIdentifiers[name];
  };
  riskIds = {
    recorded: new Map(Object.entries(RISK_VALUES.recorded).map(([name, worth]) => [idOf(name), worth])),
    forms: new Map(Object.entries(RISK_VALUES.forms).map(([name, form]) => [idOf(name), idOf(form)])),
  };
  return riskIds;
}

function discount(fee, iron) {
  return iron ? Math.floor(fee / 2) : fee;
}

/**
 * A tradeable item's official Grand Exchange guide price (item-guide-prices.json; the live buy
 * quote when there is no guide price), else its cache value; untradeables below. Live prices by
 * the guide price: 243/940003's faceguard is a 10,000 band item, its basilisk jaw guided under
 * 10m while the live quote was over it.
 */
function feeValue(id) {
  const definition = Common.definition(id);
  if (!definition.isTradeable()) return untradeableValue(id, definition);
  return definition.hasGuidePrice() ? Math.max(0, definition.getGuidePrice()) : Common.value(id);
}

/**
 * An untradeable is worth the most of its cache value and either Perdu's repair cost, when it is a
 * breakable (`broken-items:repair-cost`, broken-items.json), or else what it is made of (COMPONENTS),
 * each part at its own fee value. Live charges an infernal cape, a fire cape, a fighter torso, a
 * dragon defender, elite void and the Pest Control helms, whose cache values are under 100,000,
 * values a faceguard as its helm and basilisk jaw, and keeps a breakable avernic defender in the
 * 1m to 10m band its cache value gives, not its hilt's (docs/gravestones.md, "Item values").
 */
function untradeableValue(id, definition, seen = new Set(), risk = false) {
  let worth = Common.value(id);
  const repair = { itemId: id, cost: null };
  Common.api().emitCustomEvent("broken-items:repair-cost", repair);
  const breakable = repair.cost != null;
  if (breakable && !REPAIR_COST_NOT_WORTH.has(id) && repair.cost > worth) worth = repair.cost;
  const made = risk ? riskParts(id, definition) : COMPONENTS[id]?.components ?? [];
  const parts = breakable || PARTS_NOT_WORTH.has(id) ? [] : made;
  if (parts.length > 0 && !seen.has(id)) {
    seen.add(id);
    const sum = parts.reduce((total, [part, quantity]) => total + partValue(part, seen, risk) * quantity, 0);
    seen.delete(id);
    if (sum > worth) worth = sum;
  }
  return worth;
}

/** A part's fee value; an untradeable part follows its own parts, once each along the way. */
function partValue(id, seen, risk) {
  const definition = Common.definition(id);
  return definition.isTradeable() ? feeValue(id) : untradeableValue(id, definition, seen, risk);
}

/**
 * What the risk value counts an untradeable as: a charged or restyled item as its tradeable form, a used Barrows piece
 * as its broken one, which a killer gets, and any other as its parts, or as its plain item and ornament kit. A stackable
 * one has only its cache value: COMPONENTS has what one crafting action uses, not how many it makes (15 broad arrows).
 */
function riskParts(id, definition) {
  if (definition.isStackable()) return [];
  const { forms } = riskValues();
  if (forms.has(id)) return [[forms.get(id), 1]];
  if (COMPONENTS[id]) return COMPONENTS[id].components; // first: Echo Ahrim's pieces are Barrows ones with a kit
  const { Barrows } = Common.core();
  const base = Barrows.baseItemId(id);
  return base == null ? KIT_PARTS.get(id) ?? [] : [[Barrows.stageItemId(base, 4), 1]];
}

/**
 * What an untradeable lost whole adds to the Items Kept on Death screen's guide risk value: what a recording shows or,
 * without one, what its fee value works out to from `riskParts`, or the price a death ranks it by (its Grand Exchange
 * price, else its alchemy value) if that is more: blood money. A tradeable item adds the price a death ranks it by, but
 * for coins, which the screen counts at face value. The fees leave a charged item at its cache value: a Scythe of vitur
 * is 4,000,000 to a grave, and 954m to the player who loses it.
 */
function riskWorth(id) {
  const recorded = riskValues().recorded.get(id);
  if (recorded != null) return recorded;
  const { Item, PlayerDeathTask } = Common.core();
  const definition = Common.definition(id);
  const ranked = Math.max(0, Number(PlayerDeathTask.keepValue(new Item(id, 1))) || 0);
  return definition.isTradeable() ? ranked : Math.max(ranked, untradeableValue(id, definition, new Set(), true));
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

/** Takes `fee` from the first source that covers all of it (a service's part, see `gravestones:pay-fee`). `check` only names it. */
function payFromOne(player, fee, check = false) {
  const available = funds(player, []);
  const source = ["coffer", "inventory", "bank"].find((name) => available[name] >= fee);
  if (!source) return null;
  if (check) return { source, message: null };
  const [message] = take(player, fee, { coffer: 0, inventory: 0, bank: 0, [source]: fee });
  return { source, message };
}

module.exports = { FREE_UNDER, feeValue, riskWorth, isPaid, graveFee, threshold, sendThresholds, officeFee, quote, pay, payFromOne };
