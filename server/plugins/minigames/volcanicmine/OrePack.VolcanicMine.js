"use strict";

/**
 * The ore pack from Petrified Pete's Ore Shop (item 27693), from the OSRS Wiki's
 * Ore pack (Volcanic Mine) page:
 * - 4,000 points, opened for an assortment of noted ores;
 * - 1/100 packs also contain a broken dragon pickaxe;
 * - the ore mix is the Wiki's sample estimate (6,406 packs): iron 20.06, coal 5.94,
 *   silver 5.37, gold 4.18, mithril 3.68, adamantite 1.55 and runite 0.45 an opening.
 *
 * The pack holds 41 ores so those averages stay in proportion; the exact total is not
 * published, so the count is ours and recorded in the progress note. The open line is
 * ours too: the Wiki transcript has no line for this pack.
 */

const Common = require("./Common.VolcanicMine");

const PACK_ID = 27693;
const BROKEN_PICKAXE_ID = 27695;
const ORES_PER_PACK = 41;
const PICKAXE_ONE_IN = 100;
const ORES = [
  ["IRON_ORE", 20.06],
  ["COAL", 5.94],
  ["SILVER_ORE", 5.37],
  ["GOLD_ORE", 4.18],
  ["MITHRIL_ORE", 3.68],
  ["ADAMANTITE_ORE", 1.55],
  ["RUNITE_ORE", 0.45],
];
const MESSAGE = {
  OPEN: "You open the pack and find some ores.",
  PICKAXE: "You also find a broken dragon pickaxe!",
  SPACE: (slots) => slots === 1
    ? "You need another free inventory space to open the pack."
    : `You need another ${slots} free inventory spaces to open the pack.`,
};

function pickOre(random) {
  const total = ORES.reduce((sum, [, weight]) => sum + weight, 0);
  let roll = random() * total;
  for (const [name, weight] of ORES) {
    roll -= weight;
    if (roll < 0) return name;
  }
  return ORES[ORES.length - 1][0];
}

/** The pack's contents as item-name -> amount, plus the broken pickaxe roll. */
function rollPack(random = Math.random) {
  const ores = new Map();
  for (let i = 0; i < ORES_PER_PACK; i++) {
    const name = pickOre(random);
    ores.set(name, (ores.get(name) ?? 0) + 1);
  }
  return { ores, pickaxe: random() < 1 / PICKAXE_ONE_IN };
}

function notedId(name) {
  const { ItemIdentifiers: Items, ItemDefinition } = Common.core;
  const id = Items[name];
  return ItemDefinition.forId(id)?.getNoteId?.() ?? id;
}

function openOrePack({ player, itemId }) {
  if (itemId !== PACK_ID) return false;
  const inventory = player.getInventory();
  const { ores, pickaxe } = rollPack();
  const rewards = [...ores].map(([name, amount]) => [notedId(name), amount]);
  if (pickaxe) rewards.push([BROKEN_PICKAXE_ID, 1]);
  // Opening frees the pack's own slot; every ore type not already held needs another.
  const needed = rewards.filter(([id]) => !inventory.contains(id)).length - 1;
  if (needed > inventory.getFreeSlots()) {
    player.sendMessage(MESSAGE.SPACE(needed - inventory.getFreeSlots()));
    return true;
  }
  inventory.delete(PACK_ID, 1);
  for (const [id, amount] of rewards) inventory.adds(id, amount);
  inventory.refreshItems();
  player.sendMessage(MESSAGE.OPEN);
  if (pickaxe) player.sendMessage(MESSAGE.PICKAXE);
  return true;
}

function attachOrePack(api) {
  api.onItemAction("Ore pack", { Open: openOrePack });
}

module.exports = { attachOrePack, openOrePack, rollPack, PACK_ID, ORES_PER_PACK, PICKAXE_ONE_IN, ORES };
