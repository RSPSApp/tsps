"use strict";

/**
 * The reward pool in the Ruins of Unkah, the Spirit Angler's free net, and the pool's casket.
 *
 * Captures: Net plays `human_smallnet`; a permit goes (varbit 11936) on the third tick and the
 * loot comes as "You found some loot: <n> x <item>" ("You found some loot: Casket" for one).
 * Big-search takes five permits at once. Check: "There are <col=ef1020><n> rewards</col> for you
 * to find in the reward pool.". With no net the Spirit Angler says "A net may be of use to you.
 * Speak to me if you need one.". Opening a casket plays sound 52.
 * Wiki: a small or big net; 10 Fishing XP a reward; the tables in DATA.rewards (by base Fishing
 * level) and DATA.casketLoot; a second fish barrel or tackle box becomes 25 soaked pages.
 */

const Shared = require("./Shared.Tempoross");
const Records = require("./Records.Tempoross");
const awardClue = require("../../treasuretrails/Award.ClueCapacity");

const { DATA, ITEM, NPC } = Shared;
const R = DATA.rewards;

const ANIM_NET = 621;
const SOUND_CASKET = 52;
const NETS = ["SMALL_FISHING_NET", "BIG_FISHING_NET"];
const BIG_SEARCH = 5;
/** Empty pool 41296 through the fullest pool 41304. */
const POOL_VARIANTS = [41296, 41304];

function ids() {
  return Shared.core().ItemIdentifiers;
}

function between(min, max) {
  return Shared.randomInt(min, max);
}

function noted(id) {
  const note = Shared.core().ItemDefinition.forId(id)?.getNoteId?.() ?? -1;
  return note > 0 ? note : id;
}

function owned(player, id) {
  let count = player.getInventory().getAmount(id) + player.getEquipment().getAmount(id);
  for (const tab of player.getBanks?.() ?? []) count += tab?.getAmount?.(id) ?? 0;
  return count;
}

function weighted(entries, weightOf) {
  const total = entries.reduce((sum, entry) => sum + weightOf(entry), 0);
  let roll = Math.random() * total;
  for (const entry of entries) {
    roll -= weightOf(entry);
    if (roll < 0) return entry;
  }
  return entries[entries.length - 1];
}

/** The fish tier by base Fishing level (boosts don't count, Wiki). */
function rollFish(player) {
  const level = Shared.baseLevel(player, "FISHING");
  const tier = R.fish.find((entry) => level >= entry.minLevel);
  const { i } = weighted(R.fishWeights.map((weight, i) => ({ weight, i })), (entry) => entry.weight);
  const [name, min, max] = tier.items[i];
  return { id: noted(ids()[name]), amount: between(min, max) };
}

function rollMain(player) {
  const entry = weighted(R.main, (e) => e.weight);
  if (entry.table === "fish") return rollFish(player);
  const table = entry.table ? R[entry.table] : entry;
  const id = ids()[table.item];
  return { id: table.noted ? noted(id) : id, amount: between(table.min, table.max) };
}

/** The source the reward pool names on "drops:chance". */
const CHANCE_SOURCE = "Tempoross";

/**
 * "drops:chance" { player, source: "Tempoross", rules } (a league's boosted drops): an item's
 * multiplier, the matching rules' product; 1 without any.
 */
function dropBoost(player) {
  const rules = [];
  Shared.api()?.emitCustomEvent?.("drops:chance", { player, source: CHANCE_SOURCE, rules });
  if (rules.length === 0) return () => 1;
  return (id) => {
    const name = Shared.core().ItemDefinition.forId(id)?.getName?.() ?? "";
    return rules.reduce((value, rule) => (rule.pattern.test(name) ? value * rule.multiplier : value), 1);
  };
}

/**
 * One search: the uniques roll first (each on its own chance, `boost` times as likely), then
 * the main table.
 */
function roll(player, boost = dropBoost(player)) {
  for (const unique of R.uniques) {
    const id = ids()[unique.item];
    const multiplier = boost(id);
    if (multiplier === 1 ? Math.floor(Math.random() * unique.chance) !== 0 : Math.random() * unique.chance >= multiplier) continue;
    if (unique.duplicate && owned(player, id) > 0) {
      return { id: ids()[unique.duplicate[0]], amount: unique.duplicate[1] };
    }
    return { id, amount: 1, pet: unique.pet === true, unique: true };
  }
  const [numerator, denominator] = R.soakedPages.chance;
  if (Math.random() * denominator < numerator) {
    return { id: ids()[R.soakedPages.item], amount: between(R.soakedPages.min, R.soakedPages.max) };
  }
  return rollMain(player);
}

function itemName(id) {
  return Shared.core().ItemDefinition.forId(id)?.getName?.() ?? "item";
}

/**
 * Gives one reward; false when it can't fit, leaving the permit. `take` (optional) spends the permit once the reward
 * fits: rsprox 227/01858 [4120]/[4123] send tempoross_rewardpermits before the loot line.
 */
function giveReward(player, reward, take) {
  const inventory = player.getInventory();
  const stackable = Shared.core().ItemDefinition.forId(reward.id)?.isStackable?.();
  if (inventory.getFreeSlots() <= 0 && !(stackable && inventory.contains(reward.id))) {
    inventory.full();
    return false;
  }
  take?.();
  if (reward.pet) {
    const event = { player, drops: [{ itemId: reward.id, amount: 1 }] };
    Shared.api().emitCustomEvent("npc-drops:roll", event);
    if (event.drops.length === 0) return true;
  }
  // rsprox (227/00552, 227/01858, 234/03275): spam, "You found some loot: 60 x Spirit flakes" / "...: Casket"; soaked
  // pages and uniques a game message, red: "...: <col=ef1020>9 x Soaked page</col>", "...: <col=ef1020>Tackle box</col>"
  // (227/01858.txt:126143; the other uniques are not recorded and follow it). The line goes before the inventory
  // update (227/01858 [4120]): RuneLite's loot tracker snapshots the inventory on it and records what the update adds.
  const text = reward.amount > 1 ? `${reward.amount.toLocaleString("en-US")} x ${itemName(reward.id)}` : itemName(reward.id);
  if (reward.unique || reward.id === Shared.core().ItemIdentifiers.SOAKED_PAGE) player.sendMessage(`You found some loot: <col=ef1020>${text}</col>`);
  else Shared.spam(player, `You found some loot: ${text}`);
  inventory.adds(reward.id, reward.amount);
  inventory.refreshItems();
  Shared.api().emitCustomEvent("collection-log:obtain", { player, itemId: reward.id, amount: reward.amount });
  return true;
}

function hasNet(player) {
  return NETS.some((name) => Shared.hasItem(player, ids()[name]));
}

function search(player, perAction) {
  if (Records.permits(player) <= 0) {
    player.sendMessage("There are no rewards for you to find in the reward pool.");
    return;
  }
  if (!hasNet(player)) {
    Shared.npcSays(player, NPC.REWARD_ANGLER, "A net may be of use to you. Speak to me if you need one.");
    return;
  }
  Shared.animate(player, ANIM_NET);
  Shared.startAction(player, "reward-pool", (ticks) => {
    if (ticks % DATA.ticks.rewardNet !== 0) return true;
    for (let i = 0; i < perAction; i++) {
      if (Records.permits(player) <= 0) return false;
      const reward = roll(player);
      if (!giveReward(player, reward, () => {
        Records.setPermits(player, Records.permits(player) - 1);
        Records.addPermitClaimed(player);
      })) return false;
      Shared.addXp(player, "FISHING", R.xp);
    }
    if (Records.permits(player) <= 0) return false;
    Shared.animate(player, ANIM_NET);
    return true;
  });
}

/** The pool is a multiloc on the permits varbit; a click names the parent or its variant. */
function isPool(objectId) {
  return objectId === Shared.LOC.REWARD_POOL || (objectId >= POOL_VARIANTS[0] && objectId <= POOL_VARIANTS[1]);
}

function net({ player, objectId }) {
  if (!isPool(objectId)) return false;
  // The Bank PIN guards this (Wiki: Bank_PIN); a locked PIN asks first, then reopens it.
  const pin = { player, feature: "tempoross-reward-pool", resume: () => net({ player, objectId }) };
  Shared.api().emitCustomEvent("bank-pin:guard", pin);
  if (pin.locked) return true;
  search(player, 1);
  return true;
}

function bigSearch({ player, objectId }) {
  if (!isPool(objectId)) return false;
  // The Bank PIN guards this (Wiki: Bank_PIN); a locked PIN asks first, then reopens it.
  const pin = { player, feature: "tempoross-reward-pool", resume: () => bigSearch({ player, objectId }) };
  Shared.api().emitCustomEvent("bank-pin:guard", pin);
  if (pin.locked) return true;
  search(player, BIG_SEARCH);
  return true;
}

function check({ player, objectId }) {
  if (!isPool(objectId)) return false;
  const count = Records.permits(player);
  player.sendMessage(`There are <col=ef1020>${count} reward${count === 1 ? "" : "s"}</col> for you to find in the reward pool.`);
  return true;
}

function takeNet({ player }) {
  const id = ids().SMALL_FISHING_NET;
  if (player.getInventory().contains(id)) {
    player.sendMessage("You already have a small fishing net.");
    return true;
  }
  if (player.getInventory().getFreeSlots() <= 0) {
    player.getInventory().full();
    return true;
  }
  player.getInventory().adds(id, 1);
  player.getInventory().refreshItems();
  return true;
}

// ------------------------------------------------------------------ the casket

function rollCasket() {
  const loot = DATA.casketLoot;
  const [name, min, max] = weighted(loot.items, (entry) => entry[3]);
  const id = ids()[name];
  return { id: name === "COINS" ? id : noted(id), amount: between(min, max) };
}

function openCasket(event) {
  const { player } = event;
  if (event.itemId !== ITEM.CASKET) return false;
  const inventory = player.getInventory();
  if (inventory.getFreeSlots() <= 0) {
    inventory.full();
    return true;
  }
  inventory.delete(ITEM.CASKET, 1);
  player.getPacketSender().sendSound(SOUND_CASKET, 100, 0);
  const reward = rollCasket();
  inventory.adds(reward.id, reward.amount);
  for (const [tier, numerator, denominator] of DATA.casketLoot.clues) {
    if (Math.random() * denominator >= numerator) continue;
    const clue = awardClue(Shared.api(), player, tier.toLowerCase(), ids()[`CLUE_SCROLL_${tier.toUpperCase()}_`]);
    // Without a slot left it falls to the floor, as a fished clue does.
    if (clue !== null) inventory.forceAdd(player, new (Shared.core().Item)(clue, 1));
  }
  inventory.refreshItems();
  return true;
}

function attachRewards(api) {
  api.onObjectInteraction("Reward pool", { Net: net, Check: check, "Big-search": bigSearch });
  api.onObjectInteraction("Empty pool", { Net: net });
  api.onNpcInteraction("Spirit Angler", { "Take-net": takeNet });
  api.onItemAction("Casket", { Open: openCasket });
}

module.exports = { attachRewards, dropBoost, roll, rollCasket, giveReward };
