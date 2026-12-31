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

function openCrate({ player, itemId, slot, item }) {
  const tier = Number(/\(tier (\d+)\)/.exec(core.ItemDefinition.forId(itemId).getName())?.[1]);
  if (!tier) return false;
  const inventory = player.getInventory();
  // NetworkBuilder resolves item when processing the action. Identity starts at this hook,
  // so a same-ID swap before dispatch is indistinguishable from opening the replacement.
  const crate = inventory.get(slot);
  if (!Interactions.backpack(player) || (item && item !== crate) || crate?.getId() !== itemId || crate.getAmount() !== 1) return true;
  const plan = new core.Inventory(player).setItems(inventory.getCopiedItems());
  plan.setItem(slot, new core.Item(-1, 0));
  const loot = rollCrate(tier).map(([name, amount, noted]) => {
    const id = core.ItemIdentifiers[name];
    return { id, amount, item: new core.Item(noted ? core.ItemDefinition.forId(id).getNoteId() : id, amount) };
  });
  for (const { item } of loot) {
    if (plan.getAddableAmount(item) < item.getAmount()) {
      player.sendMessage("You don't have enough inventory space.");
      return true;
    }
    plan.add(item.clone(), false);
  }
  inventory.setItem(slot, new core.Item(-1, 0));
  for (const { item } of loot) inventory.add(item, false);
  for (const { id, amount } of loot) {
    // The ancient artefacts are in the collection log.
    api.emitCustomEvent("collection-log:obtain", { player, itemId: id, amount });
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
