"use strict";

const Interactions = require("./Interactions.BountyHunter");

/**
 * Opening bounty crates (OSRS Wiki: Bounty crate (tier 1) ... (tier 9)): coins and noted blighted
 * super restores always, one noted blighted food, and a 1/10 roll on the ancient artefacts table.
 */

const CRATES = require("./data/bounty-crates.json");

let core;
let api;

function between([min, max], random) {
  return min + Math.floor(random() * (max - min + 1));
}

function pickWeighted(entries, random) {
  let roll = random() * entries.reduce((sum, [, weight]) => sum + weight, 0);
  for (const [name, weight] of entries) {
    roll -= weight;
    if (roll < 0) return name;
  }
  return entries[entries.length - 1][0];
}

/** The crate's loot as [ItemIdentifiers name, amount, noted] rows. */
function rollCrate(tier, random = Math.random) {
  const table = CRATES.tiers[tier - 1];
  const loot = [
    ["COINS", between(table.coins, random), false],
    [CRATES.restore, between(table.restores, random), true],
    [CRATES.food[Math.floor(random() * CRATES.food.length)], between(table.food, random), true],
  ];
  if (random() * CRATES.artefactChance < 1) loot.push([pickWeighted(CRATES.artefacts, random), 1, false]);
  return loot;
}

function lootItem(name, amount, noted) {
  const id = core.ItemIdentifiers[name];
  return new core.Item(noted ? core.ItemDefinition.forId(id).getNoteId() : id, amount);
}

/**
 * Whether the fullest roll fits once the crate has left its slot. Asked before rolling: refusing a roll that doesn't
 * fit would throw away the artefact in it, as the next click rolls again.
 */
function hasRoom(player, slot, tier) {
  const table = CRATES.tiers[tier - 1];
  const plan = new core.Inventory(player).setItems(player.getInventory().getCopiedItems());
  plan.setItem(slot, new core.Item(-1, 0));
  const fits = item => plan.getAddableAmount(item) >= item.getAmount();
  for (const item of [lootItem("COINS", table.coins[1], false), lootItem(CRATES.restore, table.restores[1], true),
    lootItem(CRATES.artefacts[0][0], 1, false)]) {
    if (!fits(item)) return false;
    plan.add(item, false);
  }
  return CRATES.food.every(name => fits(lootItem(name, table.food[1], true)));
}

function openCrate({ player, itemId, slot, item }) {
  const tier = Number(/\(tier (\d+)\)/.exec(core.ItemDefinition.forId(itemId).getName())?.[1]);
  if (!tier) return false;
  const inventory = player.getInventory();
  // NetworkBuilder resolves item when processing the action. Identity starts at this hook,
  // so a same-ID swap before dispatch is indistinguishable from opening the replacement.
  const crate = inventory.get(slot);
  if (!Interactions.backpack(player) || (item && item !== crate) || crate?.getId() !== itemId || crate.getAmount() !== 1) return true;
  if (!hasRoom(player, slot, tier)) {
    player.sendMessage("You don't have enough inventory space.");
    return true;
  }
  const loot = rollCrate(tier);
  inventory.setItem(slot, new core.Item(-1, 0));
  for (const row of loot) inventory.add(lootItem(...row), false);
  for (const [name, amount] of loot) {
    // The ancient artefacts are in the collection log.
    api.emitCustomEvent("collection-log:obtain", { player, itemId: core.ItemIdentifiers[name], amount });
  }
  inventory.refreshItems();
  return true;
}

module.exports = function attachBountyHunterCrates(pluginApi) {
  api = pluginApi;
  core = api.core;
  for (let tier = 1; tier <= CRATES.tiers.length; tier++) {
    api.onItemAction(`Bounty crate (tier ${tier})`, { Open: openCrate });
  }
};
Object.assign(module.exports, { rollCrate });
