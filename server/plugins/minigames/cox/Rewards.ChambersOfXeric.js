"use strict";

/**
 * The raid's end: completion counts and times, Challenge Mode's target time, the ancient chest's
 * loot, and Captain Rimor's capes.
 *
 * Wiki (Ancient chest; Chambers of Xeric/Challenge Mode; Captain Rimor):
 * - Every 8,676 team points is a 1% chance of a unique, at most 65.7% (570,000 points); points
 *   beyond roll a second unique the same way. The receiver is drawn by personal points; a
 *   raider who left keeps the chance but the item is discarded. A unique replaces the commons.
 * - Uniques (Normal / Challenge Mode weights): dexterous and arcane prayer scrolls 14 / 12,
 *   twisted buckler 4, dragon hunter crossbow 4, Dinh's bulwark 3, ancestral hat, top and
 *   bottom 4 each, dragon claws 3, elder maul 2, kodai insignia 2, twisted bow 2.
 * - Otherwise two different rolls of the common table, the amount by points (the table's
 *   maximum at 131,071 points); a third of herb drops come as seeds (7 or 8 herbs a seed). An
 *   ancient tablet (1 in 10, if not owned) replaces one roll.
 * - Always a dark journal unless banked; an elite clue 1 in 12 without a unique; the olmlet 1 in
 *   53 with one. Challenge Mode within its target time: the twisted ancestral colour kit 1 in
 *   75, metamorphic dust 1 in 400, and 5,000 more points each. Target times by team size: 1:
 *   70 min, 2: 65, 3: 50, 4: 45, 5-10: 42, 11-15: 45, 16-23: 60, 24+: 80.
 * - Unclaimed loot is placed on the ground on leaving.
 * - Capes by Challenge Mode completions: Xeric's guard 100, warrior 500, sentinel 1,000,
 *   general 1,500, champion 2,000.
 * rsprox captures: the reward interface (539: component 5 the items; inventory 581), the
 *   completion, count, "Special loot:" and target time messages word for word, jingle 152, and
 *   varbit 5456 (raids_client_rewardindicator): 2 for a unique's finder (820, 843, 3282, 3285,
 *   3389), 1 for common loot (the two CM runs). Varbit 5457 (raids_client_needsrewardbook) is
 *   set as the chest opens and cleared as its interface closes (3389), not when loot is
 *   claimed. The Challenge Timeboard's notice comes before the completion message (3389).
 * Not on the Wiki or in a capture: components 6 Bank-all, 8 Take-all, 10 Discard-all, the raid
 *   counts on the attributes.
 * Wiki-derived: a common amount is the table's maximum x points / 131,071 (at least 1).
 */

const Shared = require("./Shared.ChambersOfXeric");
const Raid = require("./RaidState.ChambersOfXeric");
const Timeboard = require("./Timeboard.ChambersOfXeric");
const Storage = require("./Storage.ChambersOfXeric");
const awardClue = require("../../treasuretrails/Award.ClueCapacity");

const INTERFACE = { REWARDS: 539, ITEMS: 5, BANK_ALL: 6, TAKE_ALL: 8, DISCARD_ALL: 10 };
const INVENTORY = 581;
const EMPTY_LINE = "The chest is empty.";
/**
 * rsprox captures: 2 for a unique's finder (820, 843, 3282, 3285, 3389), 1 for common loot (the CM runs). The Wiki (Ancient
 * chest): turquoise for the metamorphic dust, green for the twisted ancestral colour kit; the cache has those beams for 3 and 4.
 */
const LIGHT = { NONE: 0, WHITE: 1, PURPLE: 2, TURQUOISE: 3, GREEN: 4 };
/** Several of them alternate, 1,200 ms each in the Wiki's animation of a unique and a kit. */
const LIGHT_TICKS = 2;
/** rsprox captures: played with the completion message. */
const COMPLETE_JINGLE = 152;
const POINTS = { PER_PERCENT: 8676, CAP: 570000, COMMON_CAP: 131071, TARGET_BONUS: 5000 };
const ITEM = { DARK_JOURNAL: 20899, OLMLET: 20851, KIT: 24670, DUST: 22386, TABLET: 21046, ELITE_CLUE: 12073 };
const ATTR_TABLET = "cox:ancient-tablet";
const ATTR_BEST = "cox:best-times";
const ATTR_OWED = "cox:unclaimed-loot";
const RAID_NAME = "Chambers of Xeric";

/** Weights: [Normal, Challenge Mode]. */
const UNIQUES = [
  { id: 21034, name: "Dexterous prayer scroll", weight: [14, 12] }, { id: 21079, name: "Arcane prayer scroll", weight: [14, 12] },
  { id: 21000, name: "Twisted buckler", weight: [4, 4] }, { id: 21012, name: "Dragon hunter crossbow", weight: [4, 4] },
  { id: 21015, name: "Dinh's bulwark", weight: [3, 3] }, { id: 21018, name: "Ancestral hat", weight: [4, 4] },
  { id: 21021, name: "Ancestral robe top", weight: [4, 4] }, { id: 21024, name: "Ancestral robe bottom", weight: [4, 4] },
  { id: 13652, name: "Dragon claws", weight: [3, 3] }, { id: 21003, name: "Elder maul", weight: [2, 2] },
  { id: 21043, name: "Kodai insignia", weight: [2, 2] }, { id: 20997, name: "Twisted bow", weight: [2, 2] },
];

/** The common table: item, its maximum (at 131,071 points), noted, and for herbs the seed. */
const COMMONS = [
  { id: 560, max: 3640 }, { id: 565, max: 4095 }, { id: 566, max: 6553 }, { id: 892, max: 9362 }, { id: 11212, max: 648 },
  { id: 207, max: 138, noted: true, seed: 5295, perSeed: 7 }, { id: 3049, max: 210, noted: true, seed: 5296, perSeed: 8 },
  { id: 209, max: 675, noted: true, seed: 5297, perSeed: 8 }, { id: 211, max: 337, noted: true, seed: 5298, perSeed: 8 },
  { id: 213, max: 289, noted: true, seed: 5299, perSeed: 8 }, { id: 3051, max: 84, noted: true, seed: 5300, perSeed: 7 },
  { id: 215, max: 330, noted: true, seed: 5301, perSeed: 8 }, { id: 2485, max: 442, noted: true, seed: 5302, perSeed: 8 },
  { id: 217, max: 546, noted: true, seed: 5303, perSeed: 8 }, { id: 219, max: 134, noted: true, seed: 5304, perSeed: 7 },
  { id: 442, max: 6553, noted: true }, { id: 453, max: 6553, noted: true }, { id: 444, max: 2978, noted: true },
  { id: 447, max: 4095, noted: true }, { id: 449, max: 789, noted: true }, { id: 451, max: 65, noted: true },
  { id: 1623, max: 697, noted: true }, { id: 1621, max: 923, noted: true }, { id: 1619, max: 541, noted: true },
  { id: 1617, max: 258, noted: true }, { id: 13391, max: 4681 }, { id: 7936, max: 65535, noted: true },
  { id: 13421, max: 4681, noted: true }, { id: 8780, max: 1365, noted: true }, { id: 8782, max: 550, noted: true },
  { id: 13573, max: 2427, noted: true }, { id: 21047, max: 1 }, { id: 21027, max: 1 },
];

/** Challenge Mode target times in minutes by team size. */
const TARGET_MINUTES = [[1, 70], [2, 65], [3, 50], [4, 45], [10, 42], [15, 45], [23, 60], [Infinity, 80]];

const CAPES = [[2000, 22396], [1500, 22394], [1000, 22392], [500, 22390], [100, 22388]];

/** The source the chest's unique rolls name on "drops:chance". */
const CHANCE_SOURCE = "Chambers of Xeric";

function targetTicks(size) {
  const minutes = TARGET_MINUTES.find(([most]) => size <= most)[1];
  return Math.round((minutes * 60) / 0.6);
}

/**
 * A unique roll: each 8,676 points 1%, up to 570,000 points a roll; the rest rolls again.
 * `boost` (a league's boosted drops, uniqueBoosts) multiplies each roll's chance.
 */
function uniqueRolls(totalPoints, random = Math.random, boost = 1) {
  const rolls = [];
  let left = totalPoints;
  while (left > 0) {
    const points = Math.min(POINTS.CAP, left);
    left -= points;
    rolls.push(random() * 100 < (points / POINTS.PER_PERCENT) * boost);
  }
  return rolls.filter(Boolean).length;
}

function pickWeighted(entries, weightOf, random = Math.random) {
  const total = entries.reduce((sum, entry) => sum + weightOf(entry), 0);
  let roll = random() * total;
  for (const entry of entries) {
    roll -= weightOf(entry);
    if (roll < 0) return entry;
  }
  return entries[entries.length - 1];
}

/** Two different common drops, their amounts by personal points. */
function commonLoot(points, random = Math.random) {
  const share = Math.min(POINTS.COMMON_CAP, Math.max(0, points)) / POINTS.COMMON_CAP;
  const first = COMMONS[Math.floor(random() * COMMONS.length)];
  const rest = COMMONS.filter((entry) => entry !== first);
  const picks = [first, rest[Math.floor(random() * rest.length)]];
  return picks.map((entry) => {
    let amount = Math.max(1, Math.floor(entry.max * share));
    if (entry.seed && random() < 1 / 3) {
      amount = Math.max(1, Math.floor(amount / entry.perSeed));
      return { id: entry.seed, amount, noted: false };
    }
    return { id: entry.id, amount, noted: !!entry.noted };
  });
}

function itemName(id) {
  return Shared.core().ItemDefinition.forId(id)?.getName?.() ?? `Item ${id}`;
}

/**
 * Held in the inventory, worn, in any bank tab but the search tab (as the diary rewards check), or in the raids private
 * storage (where unclaimed loot goes on leaving: an ancient tablet stored there never set the taken flag). This passed
 * a bare id to Bank.contains, which wants an Item: it threw, the catch said no, and only the inventory ever counted,
 * so a banked or worn Xeric's cape (or dark journal) was handed out again and again.
 */
function owns(player, id) {
  return Shared.core().Bank.owns(player, id) || Storage.privatelyHeld(player, id);
}

/** The noted form of an item, if it has one. */
function notedId(id) {
  const { ItemDefinition } = Shared.core();
  const note = ItemDefinition.forId(id)?.getNoteId?.();
  return Number.isInteger(note) && note >= 0 && ItemDefinition.forId(note)?.isNoted?.() ? note : id;
}

function rewardsOf(raid) {
  raid.rewards ??= new Map();
  return raid.rewards;
}

function give(raid, username, id, amount = 1) {
  const list = rewardsOf(raid).get(username) ?? [];
  list.push({ id, amount });
  rewardsOf(raid).set(username, list);
}

// ---------------------------------------------------------------- completion

/** Everyone the raid is still for: those inside, and those logged out who may come back to it. */
function everyone(raid) {
  return [...raid.players, ...(raid.absent?.values() ?? [])];
}

const beatTarget = (raid) => raid.challenge && raid.duration <= targetTicks(raid.scale);

function targetMessage(player) {
  player.sendMessage("Your team beat the challenge target time and you earned an extra 5000 points.");
}

function completed(raid) {
  const inTime = beatTarget(raid);
  if (inTime) {
    for (const player of raid.players) targetMessage(player);
    for (const player of everyone(raid)) raid.addPoints(player, POINTS.TARGET_BONUS);
  }
  // rsprox 3389: the Timeboard notice comes after the target-time message, before the completion one.
  Timeboard.record(raid);
  for (const player of [...raid.players]) credit(raid, player, inTime);
  generate(raid, inTime);
}

/**
 * Back in the raid after it was completed without them (Wiki: "logging out until the raid party has all left" is what
 * takes a raider out of it): their count and messages, and the chest's light if their loot is in it.
 */
function returned(raid, player) {
  const inTime = beatTarget(raid);
  if (inTime) targetMessage(player);
  credit(raid, player, inTime);
  const name = player.getUsername();
  if (rewardsOf(raid).get(name)?.length) lightChest(raid, player);
}

/** One raider's jingle, best, count and events. */
function credit(raid, player, inTime) {
  const size = raid.scale;
  // Live goes silent for it rather than send the Olm's track again.
  player.getPacketSender().sendJingle(COMPLETE_JINGLE, 0, { silenceFirst: true });
  // rsprox captures 843, 3389, 820 (a new best) and the two CM runs (not), word for word, closing tags included.
  const previous = recordBest(player, raid);
  const best = previous == null ? " (new personal best)</col>" : ` Personal best: </col><col=ff0000>${Shared.formatTicks(previous, player)}</col>`;
  Shared.raidNotice(player, `<col=ef20ff>Congratulations - your raid is complete!</col><br>Team size: <col=ff0000>${teamSize(size)}</col> Duration:</col> <col=ff0000>${Shared.formatTicks(raid.duration, player)}</col>${best}`);
  const attribute = raid.challenge ? Shared.ATTR.CHALLENGE_KILLS : Shared.ATTR.KILLS;
  const count = (Number(player.getAttribute(attribute)) || 0) + 1;
  player.setAttribute(attribute, count);
  player.sendMessage(`Your completed Chambers of Xeric${raid.challenge ? " Challenge Mode" : ""} count is: <col=ff0000>${count}</col>.`);
  // For content that asks how the raid went (a league's timed raid tasks).
  Shared.api().emitCustomEvent("cox:completed", { player, challenge: raid.challenge === true, solo: size === 1, ticks: raid.duration, inTime });
  Shared.api().emitCustomEvent("diary:task", { player, diary: "kourend", task: "complete-a-raid-in-the-chambers-of-xeric" });
}

/** Team size as the completion message has it: "Solo", "24+ players" (captures); the rest by the Wiki's target-time bands. */
function teamSize(size) {
  if (size === 1) return "Solo";
  if (size <= 10) return `${size} players`;
  if (size <= 15) return "11-15 players";
  if (size <= 23) return "16-23 players";
  return "24+ players";
}

/**
 * Cache script 2735: the shared category displays CM first (2048), then Normal (2941).
 */
function collectionLogCount(request) {
  if (request?.category !== RAID_NAME) return;
  request.count = Number(request.player.getAttribute(Shared.ATTR.CHALLENGE_KILLS)) || 0;
  request.extraCounts = [Number(request.player.getAttribute(Shared.ATTR.KILLS)) || 0];
}

/**
 * Bests saved before team-size names were used ("cm:3") move to theirs ("cm:3 players"),
 * keeping the faster where two land on one name.
 */
function migrateBests(bests) {
  const migrated = {};
  for (const [key, ticks] of Object.entries(bests)) {
    const old = /^(cm|normal):(\d+)$/.exec(key);
    const name = old ? `${old[1]}:${teamSize(Number(old[2]))}` : key;
    if (migrated[name] == null || ticks < migrated[name]) migrated[name] = ticks;
  }
  return migrated;
}

/**
 * Personal bests by mode and team size: the previous best in ticks, or null when this run is a
 * new one. rsprox (Chambers of Xeric (Team Size: 3 players)): the clan broadcast names the size
 * as the completion message does.
 */
function recordBest(player, raid) {
  const bests = migrateBests(player.getAttribute(ATTR_BEST) ?? {});
  const size = teamSize(raid.scale);
  const key = `${raid.challenge ? "cm" : "normal"}:${size}`;
  const previous = bests[key];
  if (previous == null || raid.duration < previous) {
    bests[key] = raid.duration;
    Shared.api().emitCustomEvent("boss:personal-best", { player, boss: `${RAID_NAME}${raid.challenge ? " Challenge Mode" : ""} (Team Size: ${size})`, ticks: raid.duration });
  }
  player.setAttribute(ATTR_BEST, bests);
  return previous == null || raid.duration < previous ? null : previous;
}

/**
 * Each raider's unique multiplier: "drops:chance" { player, source: "Chambers of Xeric", rules }
 * (a league's boosted drops), the rules naming a unique. A raider who left counts 1.
 */
function uniqueBoosts(raiders) {
  const boosts = new Map();
  for (const player of raiders) {
    const rules = [];
    Shared.api()?.emitCustomEvent?.("drops:chance", { player, source: CHANCE_SOURCE, rules });
    const boost = rules.reduce((value, rule) => (UNIQUES.some((entry) => rule.pattern.test(entry.name)) ? value * rule.multiplier : value), 1);
    if (boost !== 1) boosts.set(player.getUsername(), boost);
  }
  return boosts;
}

/** The light over the chest: white, or the colours of the raider's special loot in turn. */
function lightChest(raid, player) {
  const colours = raid.lights?.get(player.getUsername()) ?? [LIGHT.WHITE];
  player.getPacketSender().sendVarbit(Shared.VARBIT.REWARD_LIGHT, colours[Math.floor(raid.ticks / LIGHT_TICKS) % colours.length]);
}

/** Each tick after the raid: the next colour for those with several, while there is loot in their chest. */
function alternateLights(raid) {
  if (!raid.lights || raid.ticks % LIGHT_TICKS !== 0) return;
  for (const player of raid.players) {
    const name = player.getUsername();
    if (raid.lights.get(name)?.length > 1 && rewardsOf(raid).get(name)?.length) lightChest(raid, player);
  }
}

function generate(raid, inTime) {
  const raiders = everyone(raid);
  const named = new Map(raiders.map((player) => [player.getUsername(), player]));
  const entrants = [...raid.original];
  const mode = raid.challenge ? 1 : 0;
  const special = [];
  const uniques = new Set();
  // Boosted, each raider's share of the unique chance is that many times as large, so the
  // rolls' chance grows by the points-weighted mean and the receiver is drawn by boosted points.
  const boosts = uniqueBoosts(raiders);
  const share = (name) => Math.max(0, raid.points.get(name) ?? 0);
  const boosted = (name) => share(name) * (boosts.get(name) ?? 1);
  const shares = entrants.reduce((sum, name) => sum + share(name), 0);
  const boost = boosts.size && shares > 0 ? entrants.reduce((sum, name) => sum + boosted(name), 0) / shares : 1;
  for (let i = uniqueRolls(raid.totalPoints, Math.random, boost); i > 0; i--) {
    const receiver = pickWeighted(entrants, boost === 1 ? share : boosted);
    // "cox:unique-weights" { player, challenge, weights }: content may reweigh uniques by item id (a league's rarer Challenge Mode scrolls).
    const table = { player: named.get(receiver), challenge: raid.challenge === true, weights: {} };
    Shared.api()?.emitCustomEvent?.("cox:unique-weights", table);
    const item = pickWeighted(UNIQUES, (entry) => table.weights[entry.id] ?? entry.weight[mode]);
    // Wiki: a raider who left keeps the chance, but the item is discarded.
    if (!named.has(receiver)) continue;
    // "drops:rolled" { player, source, drops }: content may change the unique before it is kept (a league's finished items).
    const drops = [{ id: item.id, amount: 1 }];
    Shared.api()?.emitCustomEvent?.("drops:rolled", { player: named.get(receiver), source: CHANCE_SOURCE, drops });
    for (const drop of drops) {
      uniques.add(receiver);
      give(raid, receiver, drop.id, drop.amount);
      special.push([receiver, drop.id]);
      Shared.api()?.emitCustomEvent?.("cox:unique-received", { player: named.get(receiver), itemId: drop.id, table: UNIQUES.map(row => row.id) });
    }
    if (Shared.random(1, 53) === 1) {
      give(raid, receiver, ITEM.OLMLET);
      special.push([receiver, ITEM.OLMLET]);
    }
  }
  for (const player of raiders) {
    const name = player.getUsername();
    if (!uniques.has(name)) {
      const loot = commonLoot(raid.pointsOf(player));
      if (Shared.random(1, 10) === 1 && !player.getAttribute(ATTR_TABLET) && !owns(player, ITEM.TABLET)) loot[1] = { id: ITEM.TABLET, amount: 1, noted: false };
      for (const drop of loot) give(raid, name, drop.noted ? notedId(drop.id) : drop.id, drop.amount);
      if (Shared.random(1, 12) === 1) {
        const clue = awardClue(Shared.api(), player, "elite", ITEM.ELITE_CLUE);
        if (clue !== null) give(raid, name, clue);
      }
    }
    if (inTime) {
      if (Shared.random(1, 75) === 1) {
        give(raid, name, ITEM.KIT);
        special.push([name, ITEM.KIT]);
      }
      if (Shared.random(1, 400) === 1) {
        give(raid, name, ITEM.DUST);
        special.push([name, ITEM.DUST]);
      }
    }
  }
  const found = (name, id) => special.some(([finder, item]) => finder === name && item === id);
  raid.lights = new Map(special.map(([name]) => [name, [
    ...(uniques.has(name) ? [LIGHT.PURPLE] : []),
    ...(found(name, ITEM.DUST) ? [LIGHT.TURQUOISE] : []),
    ...(found(name, ITEM.KIT) ? [LIGHT.GREEN] : []),
  ]]).filter(([, colours]) => colours.length > 0));
  for (const player of raid.players) lightChest(raid, player);
  if (special.length) {
    for (const player of raid.players) {
      Shared.raidMessage(player, "Special loot:");
      for (const [name, id] of special) Shared.raidNotice(player, `<col=ef20ff>${Shared.displayName(named.get(name))} -</col> <col=ff0000>${itemName(id)}</col>`);
    }
  }
}

// ---------------------------------------------------------------- the chest

/**
 * raids_client_needsrewardbook: while set, the client itself draws the dark journal in slot 5 of the rewards, so it is
 * never in the reward list (rsprox 3285: clicking slot 5 gives the journal and clears the varbit; listing it too drew
 * it twice). Cleared as the rewards close.
 */
const VARBIT_NEEDS_REWARD_BOOK = 5457;
const BOOK_SLOT = 5;

/** A raider with loot here who has no dark journal yet. */
function bookDue(player, raid) {
  return rewardsOf(raid).has(player.getUsername()) && !owns(player, ITEM.DARK_JOURNAL);
}

function takeBook(player, raid) {
  if (!bookDue(player, raid)) return;
  const { Item } = Shared.core();
  const inventory = player.getInventory();
  if (inventory.getAddableAmount(new Item(ITEM.DARK_JOURNAL, 1)) <= 0) {
    player.sendMessage("You don't have enough inventory space.");
    return;
  }
  inventory.add(new Item(ITEM.DARK_JOURNAL, 1), true);
  player.getPacketSender().sendVarbit(VARBIT_NEEDS_REWARD_BOOK, 0);
  Shared.api().emitCustomEvent("collection-log:obtain", { player, itemId: ITEM.DARK_JOURNAL, amount: 1 });
}

/** Pet ownership/delivery belongs to Pets, never the chest's bank/inventory/ground paths. */
function claimPetLoot(player, raid) {
  const items = rewardsOf(raid).get(player.getUsername()) ?? [];
  for (let index = items.length - 1; index >= 0; index--) {
    const entry = items[index];
    if (entry?.id !== ITEM.OLMLET) continue;
    const drops = [{ itemId: ITEM.OLMLET, amount: 1 }];
    Shared.api().emitCustomEvent("npc-drops:roll", { player, drops });
    // An unconsumed row means Pets is disabled: retain the ordinary-loot fallback.
    const remaining = items.indexOf(entry);
    if (drops.length === 0 && remaining !== -1) items.splice(remaining, 1);
  }
}

/** The collection log takes the raid's own weapon, also when a league got it as the megarare voucher (rsprox 227/01757 t26210). */
function loggedId(id) {
  const { CacheDefinitions, ItemIdentifiers } = Shared.core();
  return id === CacheDefinitions.getObjId("leagues_megarare_voucher") ? ItemIdentifiers.TWISTED_BOW : id;
}

/**
 * The chest's loot reaches the collection log when it is opened, as the Tombs' and Theatre's do.
 * The Olmlet is left to the pet delivery (`npc-drops:roll`), which already logs it, so it is not
 * counted twice. `loggedAmount` is marked, so reopening a part-claimed chest adds nothing.
 */
function logRewards(player, raid) {
  const items = rewardsOf(raid).get(player.getUsername()) ?? [];
  const tracked = [];
  for (const entry of items) {
    const seen = Math.min(entry.amount, Number(entry.loggedAmount) || 0);
    const amount = entry.amount - seen;
    if (amount > 0 && entry.id !== ITEM.OLMLET) {
      tracked.push([entry.id, amount]);
      Shared.api().emitCustomEvent("collection-log:obtain", { player, itemId: loggedId(entry.id), amount });
    }
    entry.loggedAmount = entry.amount;
  }
  if (tracked.length > 0) {
    // Enum 4976: 70 = "Chambers of Xeric" (category 3 matches minigame sources on live)
    Shared.api().emitCustomEvent("loot-tracker:add", { player, source: 70, category: 3, items: tracked });
  }
}

function openChest(event) {
  const { player } = event;
  const raid = Raid.raidOf(player);
  if (!raid) return false;
  claimPetLoot(player, raid);
  logRewards(player, raid);
  const items = rewardsOf(raid).get(player.getUsername()) ?? [];
  const book = bookDue(player, raid);
  if (items.length === 0 && !book) {
    Shared.statement(player, EMPTY_LINE);
    return true;
  }
  const sender = player.getPacketSender();
  // rsprox captures: the varbit is set, then the rewards open with slots 0-5 clickable.
  sender.sendVarbit(VARBIT_NEEDS_REWARD_BOOK, book ? 1 : 0);
  sender.sendInterface(INTERFACE.REWARDS);
  sender.sendInventory(INVENTORY, Math.max(items.length, 9), items);
  sender.sendInterfaceFlagsRange((INTERFACE.REWARDS << 16) | INTERFACE.ITEMS, 0, Math.max(items.length - 1, 5),
    Shared.EVENT.OP1 | (1 << 10));
  return true;
}

/**
 * rsprox 3389: raids_client_needsrewardbook goes back to 0 as the rewards close, a tick before
 * the interface is taken down; claiming an item leaves it set (5083 keeps it at 1).
 */
function chestClosed(event) {
  if (event.interfaceId !== INTERFACE.REWARDS) return;
  event.player.getPacketSender().sendVarbit(VARBIT_NEEDS_REWARD_BOOK, 0);
}

function refreshChest(player, raid) {
  const items = rewardsOf(raid).get(player.getUsername()) ?? [];
  player.getPacketSender().sendInventory(INVENTORY, Math.max(items.length, 9), items);
  player.getInventory().refreshItems();
  if (items.length === 0) player.getPacketSender().sendVarbit(Shared.VARBIT.REWARD_LIGHT, LIGHT.NONE);
}

function takeItem(player, raid, index) {
  const items = rewardsOf(raid).get(player.getUsername()) ?? [];
  const entry = items[index];
  if (!entry) return false;
  if (entry.id === ITEM.OLMLET) {
    claimPetLoot(player, raid);
    if (!items.includes(entry)) return true;
  }
  const { Item } = Shared.core();
  const inventory = player.getInventory();
  const moved = inventory.getAddableAmount(new Item(entry.id, entry.amount));
  if (moved <= 0) {
    player.sendMessage("You don't have enough inventory space.");
    return false;
  }
  inventory.add(new Item(entry.id, moved), true);
  entry.amount -= moved;
  if (entry.amount <= 0) items.splice(index, 1);
  if (entry.id === ITEM.TABLET) player.setAttribute(ATTR_TABLET, true);
  return true;
}

function clickReward(event) {
  const { player } = event;
  const raid = Raid.raidOf(player);
  if (!raid) return true;
  const items = rewardsOf(raid).get(player.getUsername()) ?? [];
  const entry = items[event.slot ?? -1];
  if (!entry) {
    if (event.slot === BOOK_SLOT && (event.opId ?? event.action) !== 10) takeBook(player, raid);
    return true;
  }
  if ((event.opId ?? event.action) === 10) {
    player.sendMessage(Shared.core().ItemDefinition.forId(entry.id)?.getExamine?.() ?? "");
    return true;
  }
  takeItem(player, raid, event.slot);
  refreshChest(player, raid);
  return true;
}

function takeAll({ player }) {
  const raid = Raid.raidOf(player);
  if (!raid) return true;
  const items = rewardsOf(raid).get(player.getUsername()) ?? [];
  for (let index = items.length - 1; index >= 0; index--) takeItem(player, raid, index);
  takeBook(player, raid);
  refreshChest(player, raid);
  return true;
}

function bankAll({ player }) {
  const raid = Raid.raidOf(player);
  if (!raid || !Shared.core().Bank.takesDeliveries(player)) return true;
  claimPetLoot(player, raid);
  const { Item, Bank, ItemDefinition } = Shared.core();
  const items = rewardsOf(raid).get(player.getUsername()) ?? [];
  for (let index = items.length - 1; index >= 0; index--) {
    const entry = items[index];
    // A bank holds the item itself, never its note, as an ordinary deposit does it.
    const id = ItemDefinition.forId(entry.id).unNote();
    const bank = player.getBank(Bank.getTabForItem(player, id));
    const banked = bank.getAddableAmount(new Item(id, entry.amount));
    if (banked <= 0) continue;
    bank.add(new Item(id, banked), false);
    if (entry.id === ITEM.TABLET) player.setAttribute(ATTR_TABLET, true);
    entry.amount -= banked;
    if (entry.amount <= 0) items.splice(index, 1);
  }
  if (items.length) player.sendMessage("Not enough space in your bank.");
  refreshChest(player, raid);
  return true;
}

function discardAll({ player }) {
  const raid = Raid.raidOf(player);
  if (!raid) return true;
  claimPetLoot(player, raid);
  Shared.options(player, "Discard all the remaining loot?",
    "Yes, discard it all.", () => {
      rewardsOf(raid).set(player.getUsername(), []);
      refreshChest(player, raid);
      player.getPacketSender().sendInterfaceRemoval();
    },
    "No.", () => {});
  return true;
}

/** The mountain's private storage unit: the most it holds (Storage's own view of it). */
const MOUNTAIN_STORAGE_SIZE = 120;
const MAX_STACK = 2147483647;

/**
 * Wiki (Chambers of Xeric, 26 January 2017): "If you leave a raid before collecting your reward, they are now sent
 * to your raids private storage", "providing there is space. If not they are still dropped on the floor". Logging
 * out leaves the raid too, and the private storage is saved (logout saves after this hook), so nothing is lost when
 * the raid closes behind the player. Ultimate Ironmen can't use the storage: theirs drop (27 July 2022). With
 * a logout "Unique items are deleted" and the rest drops "upon logging in" (Wiki: Ultimate Ironman Mode, oldid 15266339).
 */
function unclaimedLoot(raid, player, logout) {
  if (!raid.rewards) return;
  claimPetLoot(player, raid);
  const items = raid.rewards.get(player.getUsername()) ?? [];
  if (items.length === 0) return;
  raid.rewards.delete(player.getUsername());
  const dropped = [];
  let stored = false;
  const ultimate = Storage.isUltimateIronman(player);
  const storage = ultimate ? null : Storage.privateItems(player);
  for (const entry of items) {
    if (ultimate && logout && UNIQUES.some(({ id }) => id === entry.id)) continue;
    const kept = storage ? Storage.addTo(storage, MOUNTAIN_STORAGE_SIZE, entry.id, entry.amount) : 0;
    if (kept > 0) stored = true;
    if (kept < entry.amount) dropped.push({ id: entry.id, amount: entry.amount - kept });
  }
  if (stored) player.sendMessage("Your unclaimed loot from the chest has been placed in your private storage.");
  if (dropped.length === 0) return;
  player.setAttribute(ATTR_OWED, [...owedLoot(player), ...dropped]);
  if (!logout) dropOwedLoot(player);
}

/** Loot from the chest that still has to be put at the raider's feet: `[{ id, amount }]`. */
function owedLoot(player) {
  const saved = player.getAttribute(ATTR_OWED);
  const { ItemDefinition } = Shared.core();
  return (Array.isArray(saved) ? saved : []).filter((entry) =>
    Number.isInteger(entry?.id) && entry.id > 0 && ItemDefinition.forId(entry.id)?.getId?.() === entry.id &&
    Number.isInteger(entry.amount) && entry.amount > 0 && entry.amount <= MAX_STACK);
}

/**
 * Puts it there three ticks on, once they are out of the raid or back in the game. Not while they are being moved out:
 * the floor there goes with the raid. With the connection gone, also when a fight still holds them, they get it at the
 * next login.
 */
function dropOwedLoot(player, ticks = 3) {
  if (owedLoot(player).length === 0) return;
  Shared.later({}, ticks, () => {
    if (player.isRegistered?.() === false || player.isQueuedToLeave?.() === true) return;
    if (Raid.leaving.has(player) || player.getPrivateArea?.()?.contains?.(player.getLocation()) === false) {
      dropOwedLoot(player, 1);
      return;
    }
    const owed = owedLoot(player);
    player.setAttribute(ATTR_OWED, null);
    if (owed.length === 0) return;
    const { Item, ItemOnGroundManager } = Shared.core();
    for (const entry of owed) ItemOnGroundManager.registerLocation(player, new Item(entry.id, entry.amount), player.getLocation().clone());
    player.sendMessage("Your unclaimed loot from the chest has been placed on the ground.");
  });
}

function loggedIn({ player }) {
  dropOwedLoot(player);
}

/** Theirs in the chest or still owed: a clue among it counts as one they have. */
function unclaimedItems({ player, items }) {
  items.push(...(Raid.raidOf(player)?.rewards?.get(player.getUsername()) ?? []), ...owedLoot(player));
}

// ---------------------------------------------------------------- Captain Rimor's capes

function claimCape(event) {
  const { player } = event;
  const count = Number(player.getAttribute(Shared.ATTR.CHALLENGE_KILLS)) || 0;
  const earned = CAPES.find(([needed]) => count >= needed);
  if (!earned) {
    Shared.statement(player, "You need to complete at least 100 Challenge Mode raids before I can give you a cape.");
    return true;
  }
  const [, cape] = earned;
  if (owns(player, cape)) {
    player.sendMessage("You already have the cape you have earned.");
    return true;
  }
  if (player.getInventory().getFreeSlots() <= 0) {
    player.sendMessage("You need some free inventory space for the cape.");
    return true;
  }
  Shared.give(player, cape);
  // A lost cape is given again, so it counts once.
  Shared.api().emitCustomEvent("collection-log:obtain", { player, itemId: cape, ensure: true });
  player.sendMessage(`Captain Rimor hands you ${itemName(cape)}.`);
  return true;
}

module.exports = function registerCoxRewards(api) {
  Shared.bind(api);
  api.persistAttribute(ATTR_TABLET);
  api.persistAttribute(ATTR_BEST);
  api.persistAttribute(ATTR_OWED);
  api.onPlayerLogin(loggedIn);
  Raid.onComplete(completed);
  Raid.onTick(alternateLights);
  Raid.onReturn(returned);
  Raid.onLeave(unclaimedLoot);
  api.onCustomEvent("collection-log:category-count", collectionLogCount);
  api.onCustomEvent("treasure-trails:unclaimed", unclaimedItems);
  api.onObjectInteraction("Ancient chest", { Search: openChest });
  api.onCustomEvent("interface:closed", chestClosed);
  api.onInterfaceActionButton((INTERFACE.REWARDS << 16) | INTERFACE.ITEMS, clickReward);
  api.onInterfaceActionButton((INTERFACE.REWARDS << 16) | INTERFACE.TAKE_ALL, takeAll);
  api.onInterfaceActionButton((INTERFACE.REWARDS << 16) | INTERFACE.BANK_ALL, bankAll);
  api.onInterfaceActionButton((INTERFACE.REWARDS << 16) | INTERFACE.DISCARD_ALL, discardAll);
  api.onNpcInteraction("Captain Rimor", { "Claim-cape": claimCape });
};

Object.assign(module.exports, { uniqueRolls, uniqueBoosts, commonLoot, targetTicks, teamSize, EMPTY_LINE, INVENTORY, collectionLogCount, generate, completed, openChest, logRewards, chestClosed, clickReward, unclaimedLoot, claimCape, UNIQUES, COMMONS, INTERFACE });
