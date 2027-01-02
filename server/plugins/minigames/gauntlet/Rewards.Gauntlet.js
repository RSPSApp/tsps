"use strict";

/**
 * The reward chest in the lobby (Wiki, Reward Chest (The Gauntlet)):
 * - defeating the Crystalline Hunllef: 5-9 crystal shards and two rolls on the regular table;
 * - defeating the Corrupted Hunllef: 7-12 crystal shards, the Gauntlet cape if not owned, and
 *   three rolls on the corrupted table;
 * - otherwise, by the run's points: 50+ the incomplete table, 1-49 the junk table, 0 nothing.
 *   Leaving by the teleport platform gives nothing; escaping at the barrier is a normal loss.
 * - the tertiary items are rolled each on their own. A league's boosted drops ("drops:chance"
 *   with source "The Gauntlet" or "The Corrupted Gauntlet", the Wiki's Boosted drops rows) make
 *   the crystal seeds' own 1-in-n rolls that many times as likely; the clue and Youngllef are not.
 *   Reaching the Elite Combat Achievements tier makes the elite clue 5% likelier (the Wiki's
 *   Reward Chest (The Gauntlet) Tertiary footnotes: 1/25 to 1/23, 1/20 to 1/19).
 *
 * Points: a demi-boss or an attuned-to-perfected upgrade 10; a strong monster or a basic-to-
 * attuned upgrade 5; a weak monster or a basic item 2; cooking a paddlefish or adding crystals
 * to one 1 (the Wiki's worked example counts crystal paddlefish at 1).
 */

const Shared = require("./Shared.Gauntlet");

const ATTR_REWARD = "gauntlet:reward";
const INCOMPLETE_POINTS = 50;
const POINTS = { weak: 2, strong: 5, demi: 10, tiers: [2, 5, 10], cook: 1, comboFish: 1 };

const ID = {
  CRYSTAL_SHARD: 23962, GAUNTLET_CAPE: 23859, CLUE_ELITE: 12073,
  WEAPON_SEED: 4207, ARMOUR_SEED: 23956, ENHANCED_SEED: 25859, YOUNGLLEF: 23757, COINS: 995,
};

// [item id, min, max, weight, noted]; weights are halves of the Wiki's x/24 (so 0.5/24 is 1).
const MAIN = {
  regular: [
    [1391, 4, 8, 2, true], [1163, 2, 4, 2, true], [1113, 1, 2, 2, true], [1127, 1, 2, 2, true],
    [1079, 1, 2, 2, true], [1093, 1, 2, 2, true], [3202, 1, 2, 2, true], [1275, 1, 2, 2, true],
    [3204, 1, 1, 2, true],
    [564, 160, 240, 2], [561, 100, 140, 2], [563, 80, 140, 2], [562, 180, 300, 2], [560, 100, 160, 2],
    [565, 80, 140, 2], [888, 800, 1200, 2], [890, 400, 600, 2], [892, 200, 300, 2], [11212, 30, 85, 2],
    [1623, 20, 60, 2, true], [1621, 10, 50, 2, true], [1619, 5, 30, 2, true], [1617, 3, 7, 2, true],
    [ID.COINS, 20000, 80000, 2],
  ],
  corrupted: [
    [1391, 8, 12, 2, true], [1163, 3, 5, 2, true], [1113, 2, 3, 2, true], [1127, 2, 2, 2, true],
    [1079, 2, 3, 2, true], [1093, 2, 3, 2, true], [3202, 2, 3, 2, true], [1275, 2, 3, 2, true],
    [3204, 1, 2, 1, true],
    [564, 175, 250, 2], [561, 125, 150, 2], [563, 100, 150, 2], [562, 200, 350, 2], [560, 125, 175, 2],
    [565, 100, 150, 2], [888, 1000, 1500, 2], [890, 500, 750, 2], [892, 250, 450, 2], [11212, 50, 100, 2],
    [1623, 25, 65, 2, true], [1621, 15, 60, 2, true], [1619, 10, 40, 2, true], [1617, 5, 15, 2, true],
    [ID.COINS, 75000, 150000, 3],
  ],
};
const ROLLS = { regular: 2, corrupted: 3 };
const SHARDS = { regular: [5, 9], corrupted: [7, 12] };
// [item id, 1 in n]
const TERTIARY = {
  regular: [[ID.CLUE_ELITE, 25], [ID.WEAPON_SEED, 120], [ID.ARMOUR_SEED, 120], [ID.ENHANCED_SEED, 2000], [ID.YOUNGLLEF, 2000]],
  corrupted: [[ID.CLUE_ELITE, 20], [ID.WEAPON_SEED, 50], [ID.ARMOUR_SEED, 50], [ID.ENHANCED_SEED, 400], [ID.YOUNGLLEF, 800]],
};
// Each 1/27.
const INCOMPLETE = [
  [1211, 1, 1], [1161, 1, 1], [1430, 2, 3, true], [1271, 1, 1], [1123, 1, 1], [1073, 1, 1], [1091, 1, 1],
  [1331, 1, 1], [851, 7, 13, true], [853, 8, 11, true], [1159, 1, 1], [1428, 2, 5, true], [1121, 1, 1],
  [1071, 1, 1], [1085, 1, 1],
  [556, 200, 300], [559, 250, 350], [557, 200, 300], [554, 200, 300], [558, 300, 400], [555, 200, 300],
  [1891, 10, 20, true], [339, 75, 125, true], [333, 50, 100, true], [221, 300, 500, true],
  [2355, 15, 30, true], [1623, 1, 3, true],
];
// Iwan's flyer, Potion (Apothecary), Rotten tomato: each 1/3.
const JUNK = [[23670, 1, 1], [195, 1, 1], [2518, 1, 1]];

function randomInt(random, min, max) {
  return min + Math.floor(random() * (max - min + 1));
}

function entry([id, min, max, , noted], random) {
  return { id, amount: randomInt(random, min, max), noted: !!noted };
}

function rollWeighted(table, random) {
  const total = table.reduce((sum, row) => sum + row[3], 0);
  let roll = Math.floor(random() * total);
  for (const row of table) {
    if (roll < row[3]) return entry(row, random);
    roll -= row[3];
  }
  return entry(table[table.length - 1], random);
}

/** What a run earned: "completed", "incomplete", "junk" or null. */
function rewardFor(run, reason) {
  if (reason === "completed") return "completed";
  if (reason === "exit") return null;
  const points = run.points ?? 0;
  if (points >= INCOMPLETE_POINTS) return "incomplete";
  return points > 0 ? "junk" : null;
}

/** The source a completed run's tertiary rolls name on "drops:chance". */
const CHANCE_SOURCE = Object.freeze({ regular: "The Gauntlet", corrupted: "The Corrupted Gauntlet" });

/** "drops:chance" for a completed run: an item id's multiplier, or null when nothing is boosted. */
function dropBoost(player, mode) {
  const rules = [];
  Shared.api()?.emitCustomEvent?.("drops:chance", { player, source: CHANCE_SOURCE[mode], rules });
  if (rules.length === 0) return null;
  return (id) => {
    const name = Shared.core().ItemDefinition.forId(id)?.getName?.() ?? "";
    return rules.reduce((value, rule) => (rule.pattern.test(name) ? value * rule.multiplier : value), 1);
  };
}

/** Whether the player has reached the Elite Combat Achievements tier (its current points, as Sailing's salvage clues ask). */
function eliteCaMet(player) {
  const request = { player, tier: "elite", currentThresholdMet: false };
  Shared.api()?.emitCustomEvent?.("combat-achievements:tier", request);
  return request.currentThresholdMet === true;
}

/** The items a waiting reward gives, as { id, amount, noted }; `boost(id)` is dropBoost's. */
function rollReward(reward, ownsCape, random = Math.random, boost = null, eliteCa = false) {
  const items = [];
  if (reward.kind === "completed") {
    items.push({ id: ID.CRYSTAL_SHARD, amount: randomInt(random, ...SHARDS[reward.mode]) });
    if (reward.mode === "corrupted" && !ownsCape) items.push({ id: ID.GAUNTLET_CAPE, amount: 1 });
    for (let i = 0; i < ROLLS[reward.mode]; i++) items.push(rollWeighted(MAIN[reward.mode], random));
    for (const [id, chance] of TERTIARY[reward.mode]) {
      const effective = id === ID.CLUE_ELITE && eliteCa ? Math.floor(chance * 95 / 100) : chance;
      const multiplier = boost ? boost(id) : 1;
      const hit = multiplier > 1 ? random() * effective < multiplier : Math.floor(random() * effective) === 0;
      if (hit) items.push({ id, amount: 1 });
    }
  } else if (reward.kind === "incomplete") {
    items.push(entry(INCOMPLETE[Math.floor(random() * INCOMPLETE.length)], random));
  } else if (reward.kind === "junk") {
    items.push(entry(JUNK[Math.floor(random() * JUNK.length)], random));
  }
  return items;
}

function waitingReward(player) {
  const reward = player.getAttribute(ATTR_REWARD);
  return reward && reward.kind && reward.mode ? reward : null;
}

/** The chest shows open (with loot) while a reward waits (varbit 9179). */
function sendChest(player) {
  player.getPacketSender().sendVarbit(Shared.VARBIT.REWARD, waitingReward(player) ? 1 : 0);
}

function setReward(player, mode, kind, echoDrops = null) {
  player.setAttribute(ATTR_REWARD, kind ? { mode, kind, ...(echoDrops ? { echo: true, echoDrops } : {}) } : null);
  sendChest(player);
}

/** In the inventory, worn or in a bank tab (Bank.owns: a bank placeholder, the id at amount 0, owns nothing). */
function ownsItem(player, id) {
  return Shared.core().Bank.owns(player, id);
}

const OPEN_ANIMATION = 536; // human_openchest
const OPEN_SOUND = 2402;
const CHEST_TASK_KEY = "gauntlet:reward-chest";
/** Players whose chest open is waiting for its delivery tick. */
const OPENING = new WeakSet();

/** Opens the chest: one free slot is needed; whatever doesn't fit goes on the ground. */
function openChest(player, random = Math.random) {
  const reward = waitingReward(player);
  // An open in its gap tick is still being delivered: a second click doesn't open it again.
  if (OPENING.has(player)) return;
  if (!reward) {
    player.sendMessage("There is nothing waiting for you in this chest.");
    return;
  }
  const inventory = player.getInventory();
  if (inventory.getFreeSlots() <= 0) {
    player.sendMessage("You need a free inventory space for whatever you may find in the chest.");
    return;
  }
  // Live: "You open the chest.", human_openchest and sound 2402 on the open tick; the loot, its drop and collection
  // log lines and "You find some treasure in the chest!" one tick later (126 of 126 recorded opens, e.g.
  // 237/01158 t6313-t6314, 235/03285 t1451-t1452). Not keyed to the player, so a click in that tick can't cancel it. The reward stays saved until the delivery
  // takes it, so a player who logs out in that tick keeps it for their next login.
  const attribute = player.getAttribute(ATTR_REWARD);
  player.sendMessage("You open the chest.");
  player.performAnimation(new (Shared.core().Animation)(OPEN_ANIMATION));
  player.getPacketSender().sendSound?.(OPEN_SOUND, 1, 0);
  OPENING.add(player);
  Shared.later(CHEST_TASK_KEY, 1, () => {
    OPENING.delete(player);
    // Gone (logged out) or the reward changed meanwhile: nothing is taken, the saved reward still waits.
    if (player.isRegistered?.() === false || player.getAttribute(ATTR_REWARD) !== attribute) return;
    deliverChest(player, reward, random);
  });
}

function deliverChest(player, reward, random) {
  setReward(player, null, null);
  const inventory = player.getInventory();
  const { Item, ItemDefinition } = Shared.core();
  const boost = reward.kind === "completed" ? dropBoost(player, reward.mode) : null;
  const items = rollReward(reward, ownsItem(player, ID.GAUNTLET_CAPE), random, boost,
    reward.kind === "completed" && eliteCaMet(player));
  if (reward.echo && Array.isArray(reward.echoDrops)) items.push(...reward.echoDrops.map(drop => ({ ...drop, id: drop.id ?? drop.itemId })));
  // Pets turns a rolled Youngllef into a follower/backpack item and removes it here; a completed
  // Corrupted Gauntlet names its boss as the source (league echo orbs).
  const source = !reward.echo && reward.kind === "completed" && reward.mode === "corrupted" ? "Corrupted Hunllef" : undefined;
  Shared.api().emitCustomEvent("npc-drops:roll", { player, drops: items, source });
  const tracked = [];
  for (const entry of items) {
    const noteId = entry.noted ? ItemDefinition.forId(entry.id)?.getNoteId?.() ?? -1 : -1;
    const id = noteId >= 0 ? noteId : entry.id;
    if (entry.amount > 0) tracked.push([id, entry.amount]);
    const room = inventory.getAddableAmount(new Item(id, entry.amount));
    if (room > 0) inventory.adds(id, room);
    if (room < entry.amount) {
      // A reward that brings its own ground options (a league echo orb's) keeps them on the floor.
      Shared.api().getItemOnGroundManager().registerLocation(player, new Item(id, entry.amount - room), player.getLocation().clone(), undefined, entry.ground ?? {});
    }
  }
  inventory.refreshItems();
  if (tracked.length > 0) {
    // Enum 4976: 12 = "The Gauntlet", 76 = "The Corrupted Gauntlet" (category 3 matches minigame sources on live)
    Shared.api().emitCustomEvent("loot-tracker:add", {
      player,
      source: reward.mode === "corrupted" ? 76 : 12,
      category: 3,
      items: tracked,
    });
  }
  if (items.length > 0) player.sendMessage("You find some treasure in the chest!");
}

module.exports = {
  ATTR_REWARD, POINTS, INCOMPLETE_POINTS, ID, MAIN, TERTIARY, INCOMPLETE, JUNK, SHARDS, ROLLS,
  CHANCE_SOURCE, rewardFor, rollReward, dropBoost, waitingReward, setReward, sendChest, openChest,
};
