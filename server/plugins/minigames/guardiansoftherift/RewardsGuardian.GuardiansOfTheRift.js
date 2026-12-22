"use strict";

/**
 * The Rewards Guardian (Check, Search, Big-search), its loot, and the intricate pouch.
 *
 * rsprox captures (rev 241):
 * - Check: mesbox "You have 3 catalytic energy and 2 elemental energy. You can use them to search
 *   the rift 2 times. You have searched the rift 4,003 times."
 * - Search: picking_low_shorter a tick after the click, then a reward every 3 ticks (the animation
 *   again), "You found some loot: 125 x Chaos rune" (spam) and sound 2581, until the searches run
 *   out: mesbox "There doesn't seem to be anything else in the rift for you."
 * - Big-search: the animation, and three ticks later up to five rewards at once.
 * - With nothing to search: mesbox "There doesn't seem to be anything in the rift for you."
 * Wiki: a search costs an elemental and a catalytic point, and 25 abyssal pearls used on the
 * Rewards Guardian buy one more roll (Search and Big-search spend only points); the tables are in
 * data/guardians-of-the-rift-rewards.json (the rare table rolls apart from the main one; a pouch
 * the player lacks, else a reroll; Atlax's diary and the abyssal needle only once); a needle on the
 * Rewards Guardian makes an abyssal needle. The intricate pouch needs two free slots.
 */

const Shared = require("./Shared.GuardiansOfTheRift");
const Records = require("./Records.GuardiansOfTheRift");
const DATA = require("../data/guardians-of-the-rift-rewards.json");
const DIARY = require("../data/atlax-diary");
const { openIndexedBook } = require("../../quests/QuestRuntime");
const awardClue = require("../../treasuretrails/Award.ClueCapacity");

const BIG_SEARCH = 5;
const SEARCH_TICKS = 3;
const LOOT_SOUND = 2581;
const INTRICATE_FREE_SLOTS = 2;
/** Wiki: 25 abyssal pearls used on the Rewards Guardian buy one roll. */
const PEARL_SEARCH_COST = 25;
/** "once" rewards and the gotr_perm_0/gotr_rewards_perm varbits that remember them. */
const ONCE_VARBITS = {
  gotr_book: "gotr_book_obtained",
  abyssal_needle: "gotr_unlocked_needle",
  gotr_tarnished_locket: "gotr_locket_obtained",
  gotr_lost_bag: "gotr_bag_obtained",
};

function itemName(id) {
  return Shared.core().ItemDefinition.forId(id)?.getName?.() ?? "item";
}

function owns(player, itemId) {
  const { Bank } = Shared.core();
  return player.getInventory().contains(itemId) || player.getEquipment().contains(itemId)
    || player.getBanks().some((bank, tab) => tab !== Bank.BANK_SEARCH_TAB_INDEX && bank?.contains?.(itemId));
}

function questDone(player, key) {
  const request = { player, key, complete: false };
  Shared.api().emitCustomEvent("quest:is-complete", request);
  return request.complete === true;
}

function hadOnce(player, item) {
  return Records.setting(player, ONCE_VARBITS[item]) === 1;
}

// ------------------------------------------------------------------ rolls

function amountOf(entry) {
  return entry.amount ? Shared.random(entry.amount[0], entry.amount[1]) : 1;
}

function pickWeighted(entries, total, random = Math.random) {
  let roll = random() * total;
  for (const entry of entries) {
    roll -= entry.weight;
    if (roll < 0) return entry;
  }
  return entries[entries.length - 1];
}

/** The pouch the player is next missing, small to giant (Wiki: else the table rolls again). */
function missingPouch(player) {
  return DATA.search.pouches.find((pouch) => !owns(player, Shared.obj(pouch))) ?? null;
}

function runeAmount(player, entry) {
  const amount = amountOf(entry);
  if (!entry.level || Shared.runecraftLevel(player) >= entry.level) return amount;
  return Math.max(1, Math.floor(amount / 3));
}

function mainReward(player) {
  const table = DATA.search;
  const pouch = missingPouch(player);
  const entries = pouch ? table.main : table.main.filter((entry) => entry.table !== "pouch");
  const total = entries.reduce((sum, entry) => sum + entry.weight, 0);
  const entry = pickWeighted(entries, total);
  if (entry.table === "pouch") return { item: pouch, amount: 1 };
  if (entry.table === "talisman") return talisman(player);
  return { item: entry.item, amount: runeAmount(player, entry) };
}

function talisman(player) {
  const entry = pickWeighted(DATA.search.talismans.entries, DATA.search.talismans.total);
  if (entry.quest && !questDone(player, entry.quest)) return { item: "cert_air_talisman", amount: 1 };
  return { item: entry.item, amount: 1 };
}

/** The source the Rewards Guardian's search names on "drops:chance". */
const CHANCE_SOURCE = "Guardians of the Rift";

/**
 * "drops:chance" { player, source: "Guardians of the Rift", rules } (a league's boosted drops):
 * an item's multiplier by its name, the matching rules' product; 1 without any.
 */
function dropBoost(player) {
  const rules = [];
  Shared.api()?.emitCustomEvent?.("drops:chance", { player, source: CHANCE_SOURCE, rules });
  if (rules.length === 0) return () => 1;
  return (item) => {
    const name = itemName(Shared.obj(item));
    return rules.reduce((value, rule) => (rule.pattern.test(name) ? value * rule.multiplier : value), 1);
  };
}

/** The rare table, each row on its own chance; `boost` makes a row that many times as likely. */
function rareReward(player, boost = dropBoost(player)) {
  for (const entry of DATA.search.rare) {
    if (entry.once && hadOnce(player, entry.item)) continue;
    if (Math.random() * entry.chance < boost(entry.item)) return { item: entry.item, amount: 1, once: entry.once };
  }
  return null;
}

/** One search's rewards: the rare table, the main table and the pet, rolled apart (Wiki). */
function rollSearch(player) {
  const rewards = [];
  const rare = rareReward(player);
  if (rare) rewards.push(rare);
  rewards.push(mainReward(player));
  if (Math.random() * DATA.search.pet.chance < 1) rewards.push({ item: DATA.search.pet.item, amount: 1, pet: true });
  return rewards;
}

// ------------------------------------------------------------------ giving

/** The intricate pouch's hard clue scroll. */
const HARD_CLUE = "trail_clue_hard_map001";

/** Free slots a set of rewards needs: none for a stack already held (a pet may need one). */
function slotsNeeded(player, rewards) {
  const inventory = player.getInventory();
  return rewards.filter((reward) => {
    const itemId = Shared.obj(reward.item);
    return !(Shared.core().ItemDefinition.forId(itemId)?.isStackable?.() && inventory.contains(itemId));
  }).length;
}

/** Gives one reward the inventory has been checked to hold. */
function give(player, reward) {
  const itemId = Shared.obj(reward.item);
  if (reward.pet) {
    const event = { player, drops: [{ itemId, amount: 1 }] };
    Shared.api().emitCustomEvent("npc-drops:roll", event);
    if (event.drops.length === 0) return true;
  }
  // The loot line goes out before the inventory update: RuneLite's loot tracker snapshots the
  // inventory on it and records what the next update adds.
  Shared.spam(player, `You found some loot: ${reward.amount} x ${itemName(itemId)}`);
  hand(player, reward, itemId);
  return true;
}

function hand(player, reward, itemId = Shared.obj(reward.item)) {
  player.getInventory().adds(itemId, reward.amount);
  player.getInventory().refreshItems();
  if (reward.once && ONCE_VARBITS[reward.item]) Records.setSetting(player, ONCE_VARBITS[reward.item], 1);
  Shared.api().emitCustomEvent("collection-log:obtain", { player, itemId, amount: reward.amount });
}

function searchesLeft(player) {
  const points = Records.points(player);
  return Math.min(points.elemental, points.catalytic);
}

/** Search and Big-search spend a point of each type; pearls pay only when used on the rift (Wiki). */
function canSearch(player) {
  return searchesLeft(player) > 0;
}

/** The pearls a search finds, after "minigame:points" (a game mode's boost). */
function boostedPearls(player, amount) {
  const request = { player, minigame: "guardians-of-the-rift-pearls", points: amount };
  Shared.api().emitCustomEvent("minigame:points", request);
  return request.points;
}

function payWithPoints(player) {
  const points = Records.points(player);
  if (points.elemental <= 0 || points.catalytic <= 0) return false;
  Records.setPoints(player, points.elemental - 1, points.catalytic - 1);
  return true;
}

function payWithPearls(player) {
  return Records.spendPearls(player, PEARL_SEARCH_COST);
}

/**
 * One search: the whole roll must fit before anything is given, then it is paid for and every
 * reward handed over. False when it can't be paid for or there's no room.
 */
function searchOnce(player, pay = payWithPoints) {
  if (pay === payWithPoints ? !canSearch(player) : Records.pearls(player) < PEARL_SEARCH_COST) return false;
  const rewards = rollSearch(player);
  for (const reward of rewards) if (reward.item === Shared.ITEM.PEARL) reward.amount = boostedPearls(player, reward.amount);
  if (slotsNeeded(player, rewards) > player.getInventory().getFreeSlots()) {
    player.getInventory().full();
    return false;
  }
  if (!pay(player)) return false;
  Records.addSearches(player, 1);
  for (const reward of rewards) give(player, reward);
  return true;
}

function emptied(player) {
  Shared.statement(player, "There doesn't seem to be anything else in the rift for you.");
}

function isRift(objectId) {
  return Shared.isLoc(objectId, "gotr_reward_rift");
}

function search({ player, objectId }) {
  if (!isRift(objectId)) return false;
  // The Bank PIN guards this (Wiki: Bank_PIN); a locked PIN asks first, then reopens it.
  const pin = { player, feature: "rewards-guardian", resume: () => search({ player, objectId }) };
  Shared.api().emitCustomEvent("bank-pin:guard", pin);
  if (pin.locked) return true;
  if (!canSearch(player)) {
    Shared.statement(player, "There doesn't seem to be anything in the rift for you.");
    return true;
  }
  let next = 1;
  Shared.startAction(player, "search", (ticks) => {
    if (ticks === 1) Shared.animate(player, "picking_low_shorter");
    if (ticks < next + SEARCH_TICKS) return true;
    next = ticks;
    Shared.animate(player, "picking_low_shorter");
    if (!searchOnce(player)) return false;
    Shared.sound(player, LOOT_SOUND);
    if (canSearch(player)) return true;
    emptied(player);
    return false;
  });
  return true;
}

function bigSearch({ player, objectId }) {
  if (!isRift(objectId)) return false;
  // The Bank PIN guards this (Wiki: Bank_PIN); a locked PIN asks first, then reopens it.
  const pin = { player, feature: "rewards-guardian", resume: () => bigSearch({ player, objectId }) };
  Shared.api().emitCustomEvent("bank-pin:guard", pin);
  if (pin.locked) return true;
  if (!canSearch(player)) {
    Shared.statement(player, "There doesn't seem to be anything in the rift for you.");
    return true;
  }
  Shared.startAction(player, "big-search", (ticks) => {
    if (ticks === 1) Shared.animate(player, "picking_low_shorter");
    if (ticks < 1 + SEARCH_TICKS) return true;
    let searched = 0;
    while (searched < BIG_SEARCH && searchOnce(player)) searched++;
    if (searched > 0) Shared.sound(player, LOOT_SOUND);
    if (!canSearch(player)) emptied(player);
    return false;
  });
  return true;
}

/**
 * Abyssal pearls used on the Rewards Guardian: 25 of them buy one roll (Wiki), searched as Search
 * searches once. The message for too few pearls is ours: no capture or Wiki text gives it.
 */
function pearlsOnRift({ player, objectId }) {
  if (!isRift(objectId)) return false;
  const pin = { player, feature: "rewards-guardian", resume: () => pearlsOnRift({ player, objectId }) };
  Shared.api().emitCustomEvent("bank-pin:guard", pin);
  if (pin.locked) return true;
  if (Records.pearls(player) < PEARL_SEARCH_COST) {
    player.sendMessage(`You need ${PEARL_SEARCH_COST} abyssal pearls to search the rift with them.`);
    return true;
  }
  Shared.startAction(player, "pearl-search", (ticks) => {
    if (ticks === 1) Shared.animate(player, "picking_low_shorter");
    if (ticks < 1 + SEARCH_TICKS) return true;
    if (searchOnce(player, payWithPearls)) Shared.sound(player, LOOT_SOUND);
    return false;
  });
  return true;
}

function check({ player, objectId }) {
  if (!isRift(objectId)) return false;
  const points = Records.points(player);
  const n = Shared.formatNumber;
  Shared.statement(player, `You have ${n(points.catalytic)} catalytic energy and ${n(points.elemental)} elemental energy. `
    + `You can use them to search the rift ${n(searchesLeft(player))} times. You have searched the rift ${n(Records.searches(player))} times.`);
  return true;
}

/** Wiki: a needle used on the Rewards Guardian becomes an abyssal needle. */
function needleOnRift({ player }) {
  if (!Shared.inTemple(player.getLocation())) return false;
  const inventory = player.getInventory();
  inventory.delete(Shared.obj("needle"), 1);
  inventory.adds(Shared.obj("abyssal_needle"), 1);
  inventory.refreshItems();
  Records.setSetting(player, "gotr_unlocked_needle", 1);
  return true;
}

// ------------------------------------------------------------------ the intricate pouch

function rollIntricate(player) {
  const table = DATA.intricatePouch;
  const rewards = [];
  for (const entry of table.preroll) {
    if (entry.once && hadOnce(player, entry.item)) continue;
    if (Math.random() * entry.chance < 1) {
      rewards.push({ item: entry.item, amount: 1, once: entry.once });
      break;
    }
  }
  if (rewards.length === 0) {
    const entry = pickWeighted(table.main, table.total);
    rewards.push({ item: entry.item, amount: amountOf(entry) });
  }
  for (const entry of table.tertiary) {
    if (Math.random() * entry.chance < 1) rewards.push({ item: entry.item, amount: 1 });
  }
  return rewards;
}

/**
 * No loot line, unlike the rift. A clue: "You find a clue scroll at the bottom of the pouch." (spam, for a scroll box
 * too), and the item box shows it beside the other item (rsprox 243/921873 t12463, 243/923088 t4581).
 */
function openPouch({ player }) {
  const inventory = player.getInventory();
  if (inventory.getFreeSlots() < INTRICATE_FREE_SLOTS) {
    player.sendMessage("You need at least two free inventory spaces to open this pouch.");
    return true;
  }
  const rewards = rollIntricate(player);
  inventory.delete(Shared.obj("gotr_intricate_pouch"), 1);
  let clue = null;
  for (const reward of rewards) {
    if (reward.item !== HARD_CLUE) {
      hand(player, reward);
      continue;
    }
    clue = awardClue(Shared.api(), player, "hard", Shared.obj(HARD_CLUE));
    if (clue === null) continue;
    Shared.spam(player, "You find a clue scroll at the bottom of the pouch.");
    hand(player, reward, clue);
  }
  // The box shows what was inside, not the pouch.
  Shared.itemStatement(player, rewards[0].item, "You open the intricate pouch and find something inside!", clue);
  return true;
}

/** Atlax's diary: Read opens the indexed book with its 24 captured pages. */
function readDiary({ player }) {
  Shared.animate(player, "human_readbook");
  openIndexedBook(player, DIARY);
  return true;
}

module.exports = {
  DATA, dropBoost, rareReward, rollSearch, rollIntricate, missingPouch, searchesLeft, canSearch, PEARL_SEARCH_COST,
  attach(api) {
    api.onObjectInteraction("<col=ffff00>Rewards Guardian</col>", { Search: search, Check: check, "Big-search": bigSearch });
    api.onItemOnObject("Needle", "<col=ffff00>Rewards Guardian</col>", needleOnRift);
    api.onItemOnObject("Abyssal pearls", "<col=ffff00>Rewards Guardian</col>", pearlsOnRift);
    api.onItemAction("Intricate pouch", { Open: openPouch });
    api.onItemAction("Atlax's diary", { Read: readDiary });
  },
};
