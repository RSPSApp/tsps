"use strict";

/**
 * The ore pack from Petrified Pete's Ore Shop (item 27693), from the OSRS Wiki's
 * Ore pack (Volcanic Mine) page:
 * - 4,000 points, opened for an assortment of noted ores;
 * - 1/100 packs also contain a broken dragon pickaxe;
 * - "the total point value, had they been purchased directly from the shop instead,
 *   never exceeds 3,300", filled with the Wiki's ore type distribution (3,193 packs):
 *   iron 20.06, coal 5.94, silver 5.37, gold 4.18, mithril 3.68, adamantite 1.55 and
 *   runite 0.45 an opening.
 *
 * The pack is filled up to that shop-point budget with the same weighted pick and the loot
 * table's per-ore maximums, so the exact count follows from the prices instead of a separate
 * total. Recording 227/910574 (2026-11-14): a pack that gives only ores says nothing (the ores just arrive); one with the
 * broken pickaxe says "You find something unexpected in the ore pack... it's a broken pickaxe!" and shows it in an item box
 * ("...broken pickaxe, cool!", tick 7697) and in the collection log; a pack that does not fit says "You will need another [2 free inventory spaces|free
 * inventory space] before you can open the pack." (ticks 6645 and 6651).
 */

const fs = require("fs");
const path = require("path");
const Common = require("./Common.VolcanicMine");

const PACK_ID = 27693;
const BROKEN_PICKAXE_ID = 27695;
const PICKAXE_ONE_IN = 100;
/** Petrified Pete's Ore Shop in shops.json; its prices define the pack's budget. */
const SHOP_ID = 1457;
const BUDGET = 3300;
const ORES = [
  ["IRON_ORE", 20.06],
  ["COAL", 5.94],
  ["SILVER_ORE", 5.37],
  ["GOLD_ORE", 4.18],
  ["MITHRIL_ORE", 3.68],
  ["ADAMANTITE_ORE", 1.55],
  ["RUNITE_ORE", 0.45],
];
/** The loot table's maximum quantities per pack (Wiki: iron 0-71 … runite 0-3). */
const MAX_AMOUNT = {
  IRON_ORE: 71,
  COAL: 10,
  SILVER_ORE: 10,
  GOLD_ORE: 8,
  MITHRIL_ORE: 7,
  ADAMANTITE_ORE: 6,
  RUNITE_ORE: 3,
};
const MESSAGE = {
  PICKAXE: "You find something unexpected in the ore pack... it's a broken pickaxe!",
  PICKAXE_BOX: "You find something unexpected in the ore pack... it's a broken pickaxe, cool!",
  SPACE: (slots) => slots === 1
    ? "You will need another free inventory space before you can open the pack."
    : `You will need another ${slots} free inventory spaces before you can open the pack.`,
};

let prices = null;
let emit = null;

/** Petrified Pete's shop prices by ore name; the Wiki's cap is priced at the same shop. */
function orePrices() {
  if (prices) return prices;
  const { GameConstants, ItemIdentifiers } = Common.core;
  const shops = JSON.parse(fs.readFileSync(path.join(GameConstants.DEFINITIONS_DIRECTORY, "shops.json"), "utf8"));
  const shop = shops.find((entry) => entry.id === SHOP_ID);
  prices = new Map();
  for (const [name] of ORES) {
    const row = shop?.originalStock?.find((entry) => entry.id === ItemIdentifiers[name]);
    if (!row) throw new Error(`Petrified Pete's Ore Shop has no price for ${name}`);
    prices.set(name, row.price);
  }
  return prices;
}

/** The pickaxe's chance for this player: content's chance rules ("drops:chance", a league's boosted drops). */
function pickaxeChance(player) {
  const rules = [];
  emit?.("drops:chance", { player, source: "Ore pack (Volcanic Mine)", rules });
  const name = Common.core.ItemDefinition.forId(BROKEN_PICKAXE_ID)?.getName?.() ?? "";
  const multiplier = rules.reduce((value, rule) => (rule.pattern.test(name) ? value * rule.multiplier : value), 1);
  return multiplier / PICKAXE_ONE_IN;
}

/** One of `entries` by weight: [name, weight] pairs. */
function pickOre(random, entries = ORES) {
  const total = entries.reduce((sum, [, weight]) => sum + weight, 0);
  let roll = random() * total;
  for (const [name, weight] of entries) {
    roll -= weight;
    if (roll < 0) return name;
  }
  return entries[entries.length - 1][0];
}

/** The shop value of an ore map, the quantity the Wiki caps at 3,300. */
function packValue(ores) {
  const price = orePrices();
  return [...ores].reduce((sum, [name, amount]) => sum + price.get(name) * amount, 0);
}

/**
 * The pack's contents as item-name -> amount, plus the broken pickaxe roll. Ores are drawn
 * until the shop budget or the loot table's per-ore maximum no longer fits, so the shop value
 * never exceeds the Wiki's cap and no quantity exceeds its table.
 */
function rollPack(random = Math.random, pickaxeChance = 1 / PICKAXE_ONE_IN) {
  const price = orePrices();
  const ores = new Map();
  let left = BUDGET;
  for (;;) {
    const fits = ORES.filter(([name]) => price.get(name) <= left && (ores.get(name) ?? 0) < MAX_AMOUNT[name]);
    if (!fits.length) break;
    const name = pickOre(random, fits);
    ores.set(name, (ores.get(name) ?? 0) + 1);
    left -= price.get(name);
  }
  return { ores, pickaxe: random() < pickaxeChance };
}

function notedId(name) {
  const { ItemIdentifiers: Items, ItemDefinition } = Common.core;
  const id = Items[name];
  return ItemDefinition.forId(id)?.getNoteId?.() ?? id;
}

function openOrePack({ player, itemId }) {
  if (itemId !== PACK_ID) return false;
  const inventory = player.getInventory();
  const { ores, pickaxe } = rollPack(Math.random, pickaxeChance(player));
  const rewards = [...ores].map(([name, amount]) => [notedId(name), amount]);
  // "drops:rolled" { player, source, drops }: content may change the pickaxe before it is given (Raging Echoes' comes repaired).
  const drops = pickaxe ? [{ id: BROKEN_PICKAXE_ID, amount: 1 }] : [];
  if (pickaxe) emit?.("drops:rolled", { player, source: "Ore pack", drops });
  rewards.push(...drops.map((drop) => [drop.id, drop.amount]));
  // Opening frees the pack's own slot. Live asks for room for everything the pack can hold, not for what this one rolled
  // (recording 227/910574 ticks 6645-6651: seven spaces with 5 and 6 free): a slot for each of the seven noted ores
  // and the broken pickaxe, less the pack's own. A noted ore already held stacks, so it needs none (no refusal with
  // ores held is recorded: ours); the broken pickaxe never stacks, even beside another one.
  const possible = [...ORES.map(([name]) => notedId(name)), BROKEN_PICKAXE_ID];
  const needed = possible.filter((id) =>
    !(inventory.contains(id) && Common.core.ItemDefinition.forId(id)?.isStackable?.())).length - 1;
  if (needed > inventory.getFreeSlots()) {
    player.sendMessage(MESSAGE.SPACE(needed - inventory.getFreeSlots()));
    return true;
  }
  inventory.delete(PACK_ID, 1);
  for (const [id, amount] of rewards) inventory.adds(id, amount);
  inventory.refreshItems();
  if (!pickaxe) return true;
  // Recording 227/910574 tick 7697 (Raging Echoes, whose pack gives the finished pickaxe, 11920): the line, the item box
  // and the log's popup, all on this tick, are the broken pickaxe's. It has its own collection log slot.
  player.sendMessage(MESSAGE.PICKAXE);
  emit?.("collection-log:obtain", { player, itemId: BROKEN_PICKAXE_ID, amount: 1 });
  Common.itemBox(player, BROKEN_PICKAXE_ID, MESSAGE.PICKAXE_BOX);
  return true;
}

function attachOrePack(api) {
  emit = api.emitCustomEvent?.bind(api) ?? null;
  api.onItemAction("Ore pack", { Open: openOrePack });
}

module.exports = {
  attachOrePack, openOrePack, rollPack, pickOre, packValue, orePrices,
  PACK_ID, BUDGET, PICKAXE_ONE_IN, ORES, MAX_AMOUNT,
};
