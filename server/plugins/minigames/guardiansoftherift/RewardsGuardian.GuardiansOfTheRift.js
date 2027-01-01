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
 * - Big-search: the animation, two ticks later up to five rewards at once, then five more every 3 ticks
 *   (the animation again with each batch but the last) until the searches run out (rev 243, rsprox.com e8076e34 t7974-7993).
 * - With nothing to search: mesbox "There doesn't seem to be anything in the rift for you."
 * - Every search needs two free slots, even for runes already held: a Big-search stops at its third
 *   reward with the mesbox "You'll need two free inventory spaces to keep searching the rift." (1840 t9559).
 * Wiki: a search costs an elemental and a catalytic point, and 25 abyssal pearls used on the
 * Rewards Guardian buy one more roll (Search and Big-search spend only points); the tables are in
 * data/guardians-of-the-rift-rewards.json (the rare table rolls apart from the main one; a pouch
 * the player lacks, else a reroll; Atlax's diary and the abyssal needle only once); a regular needle
 * replaces a lost abyssal needle or colossal pouch after the unlock. The intricate pouch needs two free slots.
 */

const { ownsAnywhere } = require("../../quests/OwnedItems.Quests");
const Shared = require("./Shared.GuardiansOfTheRift");
const Records = require("./Records.GuardiansOfTheRift");
const DATA = require("../data/guardians-of-the-rift-rewards.json");
const DIARY = require("../data/atlax-diary");
const { openIndexedBook } = require("../../quests/QuestRuntime");
const awardClue = require("../../treasuretrails/Award.ClueCapacity");
const { missingPouch } = require("../../skills/runecrafting/Pouches.Runecrafting");

// rsprox.com 05fd6b2600734df79cdd5d99ecaa21a1 t6555: three separate keys for one Big-search.
const REWARDS_GUARDIAN_SOURCE = 6;
const REWARD_CATEGORY = 3;
const BIG_SEARCH = 5;
const SEARCH_TICKS = 3;
const LOOT_SOUND = 2581;
/** The turn of the first reward; the animation is on turn 1. Big-search: rsprox.com 6358fd9e t8684-8686, e8076e34 t7976-7978. */
const FIRST_REWARD = 4;
const FIRST_BIG_REWARD = 3;
/**
 * The searches left are told each time they reach or pass a multiple of this many turns' worth: 25 for Big-search,
 * 5 for Search. rsprox.net 1840, a Leagues V world (rev 227): a Big-search from 64 says 49 and 24 (t9519-9544), a
 * Search from 16 says 15 and 10 (t3196-3216). Normal world, rsprox.com e8076e34 t7990: from 47, only 22.
 */
const TOLD_EVERY_TURNS = 5;
const INTRICATE_FREE_SLOTS = 2;
/** One for the rare table and one for the main table; the Pets plugin places a pet itself. */
const SEARCH_FREE_SLOTS = 2;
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

/** Gives one reward of a search. */
function give(player, reward) {
  const itemId = Shared.obj(reward.item);
  if (reward.pet) {
    const event = { player, drops: [{ itemId, amount: 1 }] };
    Shared.api().emitCustomEvent("npc-drops:roll", event);
    if (event.drops.length === 0) return 1;
  }
  return hand(player, reward, itemId, true);
}

function hand(player, reward, itemId = Shared.obj(reward.item), announce = false) {
  const { Item, ItemOnGroundManager } = Shared.core();
  const inventory = player.getInventory();
  const amount = inventory.getAddableAmount(new Item(itemId, reward.amount));
  if (amount < reward.amount) {
    ItemOnGroundManager.registerLocation(player, new Item(itemId, reward.amount - amount), player.getLocation().clone());
    player.sendMessage("Some of your reward wouldn't fit and has been placed on the ground.");
  }
  if (!amount) return 0;
  // RuneLite snapshots the inventory on the loot line, before the update.
  if (announce) {
    const quantity = amount === 1 ? "" : `${amount} x `;
    Shared.spam(player, `You found some loot: ${quantity}${itemName(itemId)}`);
  }
  inventory.adds(itemId, amount);
  inventory.refreshItems();
  if (reward.once && ONCE_VARBITS[reward.item]) Records.setSetting(player, ONCE_VARBITS[reward.item], 1);
  Shared.api().emitCustomEvent("collection-log:obtain", { player, itemId, amount });
  return amount;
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

function hasRoom(player) {
  if (player.getInventory().getFreeSlots() >= SEARCH_FREE_SLOTS) return true;
  Shared.statement(player, "You'll need two free inventory spaces to keep searching the rift.");
  return false;
}

/**
 * One search: the free slots are asked for first, then it is paid for, rolled and every reward
 * handed over. False when it can't be paid for or there's no room.
 */
function searchOnce(player, pay = payWithPoints) {
  if (pay === payWithPoints ? !canSearch(player) : Records.pearls(player) < PEARL_SEARCH_COST) return false;
  if (!hasRoom(player) || !pay(player)) return false;
  const rewards = rollSearch(player);
  for (const reward of rewards) if (reward.item === Shared.ITEM.PEARL) reward.amount = boostedPearls(player, reward.amount);
  Records.addSearches(player, 1);
  const items = [];
  for (const reward of rewards) {
    const amount = give(player, reward);
    if (amount) items.push([Shared.obj(reward.item), amount]);
  }
  if (items.length) Shared.api().emitCustomEvent("loot-tracker:add", {
    player, source: REWARDS_GUARDIAN_SOURCE, category: REWARD_CATEGORY, items,
  });
  return true;
}

function emptied(player) {
  Shared.statement(player, "There doesn't seem to be anything else in the rift for you.");
}

function isRift(objectId) {
  return Shared.isLoc(objectId, "gotr_reward_rift");
}

function search(event) {
  return requestSearch(event, "search");
}

function bigSearch(event) {
  return requestSearch(event, "big-search");
}

function pearlsOnRift(event) {
  return requestSearch(event, "pearl-search");
}

function requestSearch({ player, objectId }, mode) {
  if (!isRift(objectId)) return false;
  // The right PIN goes on with this click, unless another has come since or the player has been taken away.
  const current = Shared.requestAction(player);
  if (!current) return true;
  const resume = () => { if (current()) beginSearch(player, mode); };
  const pin = { player, feature: "rewards-guardian", delay: 0, resume };
  Shared.api().emitCustomEvent("bank-pin:guard", pin);
  if (!pin.locked) resume();
  return true;
}

function beginSearch(player, mode) {
  const pearls = mode === "pearl-search";
  if (pearls && Records.pearls(player) < PEARL_SEARCH_COST) {
    player.sendMessage(`You need ${PEARL_SEARCH_COST} abyssal pearls to search the rift with them.`);
    return;
  }
  if (!pearls && !canSearch(player)) {
    Shared.statement(player, "There doesn't seem to be anything in the rift for you.");
    return;
  }
  if (!hasRoom(player)) return;
  const limit = mode === "big-search" ? BIG_SEARCH : 1;
  const pay = pearls ? payWithPearls : payWithPoints;
  const first = mode === "big-search" ? FIRST_BIG_REWARD : FIRST_REWARD;
  const every = TOLD_EVERY_TURNS * limit;
  Shared.startAction(player, mode, (ticks, perform) => {
    if (ticks === 1) perform("picking_low_shorter");
    if (ticks < first || (ticks - first) % SEARCH_TICKS !== 0) return true;
    if (mode === "search") perform("picking_low_shorter");
    const before = searchesLeft(player);
    let searched = 0;
    while (searched < limit && searchOnce(player, pay)) searched++;
    if (!searched) return false;
    const left = searchesLeft(player);
    if (!pearls && left > 0 && Math.ceil(before / every) > Math.ceil(left / every)) {
      player.sendMessage(`You can find ${left} more rewards in the rift.`);
    }
    Shared.sound(player, LOOT_SOUND);
    if (pearls) return false;
    if (!canSearch(player)) emptied(player);
    const more = searched === limit && canSearch(player);
    // rsprox.com 6358fd9ecf394b8d9339fe19af6e3a97 t8686, t8689: again with each batch but the last (t8692).
    if (more && mode === "big-search") perform("picking_low_shorter");
    return more;
  });
}

function check({ player, objectId }) {
  if (!isRift(objectId)) return false;
  const points = Records.points(player);
  const n = Shared.formatNumber;
  Shared.statement(player, `You have ${n(points.catalytic)} catalytic energy and ${n(points.elemental)} elemental energy. `
    + `You can use them to search the rift ${n(searchesLeft(player))} times. You have searched the rift ${n(Records.searches(player))} times.`);
  return true;
}

// Wiki: Abyssal needle, 9 December 2026. Temple Supplies purchases unlock the
// same replacement as a drop. Omnishop announces a unit only after payment and delivery.
function boughtNeedle({ player, shop, itemId }) {
  if (!shop?.startsWith("gotr_reward_shop_") || itemId !== Shared.obj("abyssal_needle")) return;
  Records.setSetting(player, ONCE_VARBITS.abyssal_needle, 1);
}

function unlockedNeedle(player) {
  if (hadOnce(player, "abyssal_needle")) return true;
  // A purchase predating the shop hook may have only a collection log entry.
  const query = { player, itemId: Shared.obj("abyssal_needle"), count: 0 };
  Shared.api().emitCustomEvent("collection-log:obtained", query);
  return query.count > 0;
}

function stillOwned(player) {
  return ["abyssal_needle", "rcu_pouch_colossal", "rcu_pouch_colossal_degrade"]
    .some(name => ownsAnywhere(Shared.api(), player, Shared.obj(name)));
}

/** A replacement, never a first unlock. The refusal lines are local. */
function needleOnRift({ player, objectId, itemId, itemSlot }) {
  if (!isRift(objectId) || !Shared.inTemple(player.getLocation()) || itemId !== Shared.obj("needle")) return false;
  const inventory = player.getInventory();
  const needle = inventory.getItems()[itemSlot];
  if (!needle || needle.getId() !== itemId || needle.getAmount() < 1) return true;
  if (!unlockedNeedle(player)) {
    player.sendMessage("You haven't unlocked the abyssal needle yet.");
    return true;
  }
  if (stillOwned(player)) {
    player.sendMessage("You already have an abyssal needle or a colossal pouch.");
    return true;
  }
  // Regular needles stack. Only the last one frees its slot for the unstackable replacement.
  if (needle.getAmount() > 1 && inventory.getFreeSlots() === 0) {
    player.sendMessage("You need a free inventory space for the abyssal needle.");
    return true;
  }
  inventory.deleteAtSlot(itemSlot, 1, false);
  inventory.adds(Shared.obj("abyssal_needle"), 1);
  inventory.refreshItems();
  Records.setSetting(player, ONCE_VARBITS.abyssal_needle, 1);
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
    api.onCustomEvent("omnishop:bought", boughtNeedle);
    api.onItemOnObject("Needle", "<col=ffff00>Rewards Guardian</col>", needleOnRift);
    api.onItemOnObject("Abyssal pearls", "<col=ffff00>Rewards Guardian</col>", pearlsOnRift);
    api.onItemAction("Intricate pouch", { Open: openPouch });
    api.onItemAction("Atlax's diary", { Read: readDiary });
  },
};
