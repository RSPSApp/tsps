/**
 * Pickpocketing, driven by plugins/skills/data/pickpocketing.json (OSRS Wiki: Thieving#Pickpocketing,
 * each target's page, Coin pouch, Rogue equipment, Gloves of silence, Dodgy necklace, Thieving cape).
 *
 * The click sends the attempt message and starts the two-tick cooldown. Most successes resolve on
 * the next tick; the workman's recorded success takes three. A failure sends its message, and the 9-tick stun (8 without
 * pickpocketing) lands a tick later, the stun message and damage a tick after that.
 * The Ardougne Diary's +10% success and 56/84/140 coin pouches answer "thieving:pickpocket-target"
 * from plugins/items/diaryrewards/Pickpocketing.DiaryRewards.js.
 * The Wealthy citizen's urchin distraction and house key dry streak are WealthyCitizens.Thieving.js.
 * The H.A.M. Hideout's concussions, and being thrown out of it, are HamHideout.Thieving.js ("thieving:struck").
 *
 * rsprox captures (recordings 335, 338, 339, 691, 2601, 3059, 3228 and Leagues/Grid Master 95,
 * 1723, 3275): every line is a spam message except a target's own `channel` (the Digsite
 * workman's are game messages); the success line is followed by the loot's own lines: the
 * Master Farmer counts his seeds (`lootLines: "count"`), an entry's `steal` names its item,
 * and a clue scroll is always announced. Too low a level is a message box with its mesbox line.
 * A success reports its loot to the client's loot tracker (script 7192) after the sound.
 */
const { rollBoost } = require("../RollBoost");
const fs = require("fs");
const path = require("path");
const { actionExperience } = require("../SkillActions");
const awardClue = require("../../treasuretrails/Award.ClueCapacity");
const { onTheWay, taken } = require("../../world/Landing");

const THIEVING_ANIMATION = 881;
const PICKPOCKET_COOLDOWN_MS = 1200;
const PICKPOCKET_STUN_TICKS = 9;
const PICKPOCKET_STUN_LOCK_TICKS = 8;
// Ticks after the player's own attack in which a pickpocket does nothing at all, until something hits them (rsprox
// 241/911456 ticks 2199-2202: 2; 241/900064 ticks 246-250: 3, on another NPC than the one attacked).
const OWN_ATTACK_TICKS = 3;
const DEFAULT_CATCH_LINE = "What do you think you're doing?";
const CLUE_LINE = "You steal a clue scroll.";
// Capture (a hero, 2026-10-05): the stun graphic is stunned_thieving at height 124.
const STUN_GRAPHIC_ID = 245;

// Wiki (Coin pouch): 28 of a kind, then they must be opened.
const MAX_COIN_POUCHES = 28;
const POUCHES_FULL_SOUND = 2277; // pillory_wrong
// Wiki (Gloves of silence): +5% success; a pair breaks after 62 failed pickpockets.
const GLOVES_OF_SILENCE_BONUS = 105;
const GLOVES_OF_SILENCE_FAILURES = 62;
const GLOVES_OF_SILENCE_ATTRIBUTE = "thieving.gloves-of-silence-failures";
// Wiki (Thieving cape): +10% success, multiplied with the gloves; the max cape carries the perk.
const THIEVING_CAPE_BONUS = 110;
// Wiki (Dodgy necklace): 25% to avoid the stun and damage; 10 charges, kept on the player.
const DODGY_NECKLACE_CHANCE = 0.25;
const DODGY_NECKLACE_CHARGES = 10;
const DODGY_NECKLACE_ATTRIBUTE = "thieving.dodgy-necklace-charges";
// Wiki (Shadow Veil): 15% to avoid the stun, rolled before the necklace.
const SHADOW_VEIL_CHANCE = 0.15;
// Wiki (Rogue equipment): 15% double loot per piece; all five always double.
const ROGUE_PIECES = ["rogue mask", "rogue top", "rogue trousers", "rogue gloves", "rogue boots"];
/** The full Rogue kit in the equipment effects panel (enum 3047). */
const ROGUE_SET_TEXT = 22;
const ROGUE_SLOTS = ["HEAD_SLOT", "BODY_SLOT", "LEG_SLOT", "HANDS_SLOT", "FEET_SLOT"];
const ROGUE_CHANCE_PER_PIECE = 0.15;
const FIRE_CAPES = new Set(["fire cape", "fire max cape", "infernal cape", "infernal max cape"]);

const DATA = JSON.parse(fs.readFileSync(path.join(__dirname, "..", "data", "pickpocketing.json"), "utf8"));
const TARGETS = DATA.targets;
/** NPC name -> the targets that list it; a target with `ids` only claims those NPC ids. */
const TARGETS_BY_NAME = new Map();
for (const target of TARGETS) {
  for (const name of target.npcs) {
    if (!TARGETS_BY_NAME.has(name)) TARGETS_BY_NAME.set(name, []);
    TARGETS_BY_NAME.get(name).push(target);
  }
}
/** Coin pouch item id -> its coins (a number or [min, max]). */
const POUCH_COINS = new Map(TARGETS.filter((t) => t.coinPouch).map((t) => [t.coinPouch.id, t.coinPouch.coins]));

/**
 * When each player was last caught: no new attempt until the stun lands a tick later. A
 * timestamp rather than a flag, so a lost stun can never lock pickpocketing for good.
 */
const caughtAt = new WeakMap();
// The newest admitted attempt owns interaction cleanup and any requested repeat.
const latestAttempt = new WeakMap();
/** Each player's newest attempt, with its click marker or, once it asked for another go, the repeat waiting to start. */
const marked = new WeakMap();

/**
 * A refused Pickpocket click on the same NPC (a double click) is no reason to end a chain, though the click cancelled
 * the player's keyed tasks: mark the attempt again, or send its waiting repeat again. rsprox 1104 (Larcenist), ticks
 * 13967 and 34163: a click on the tick an attempt succeeds, and the next attempt still comes a tick later.
 */
function remark(player, npc) {
  const attempt = marked.get(player);
  if (attempt?.npc !== npc) return;
  if (attempt.repeat) {
    if (!attempt.repeat.isRunning()) attempt.goAgain();
  } else if (!attempt.unclicked.isRunning()) attempt.mark();
}
const CAUGHT_HOLD_TICKS = 3;

/**
 * From now on, whether `player` has neither died, nor been teleported or moved, nor begun a teleport. Their own walk
 * changes nothing: on live too an attempt resolves whatever walk is clicked meanwhile, though live holds the player on
 * the spot until the strike and this does not (rsprox.com 3bff7d1d321e45c3ad668aed1297a52e ticks 1608-1611, 1831-1834).
 * Ours: no public recording found shows a teleport, a death or a forced move in between.
 */
function stillAround(player) {
  const stayed = onTheWay(player);
  return () => stayed() && !taken(player);
}
/** The `catcher` NPCs walking towards a player, each to its approach task: one catch at a time. */
const approaching = new WeakMap();
/** The hits a failed attempt dealt: dying to one doesn't set Retribution off (Wiki: Retribution). */
const stunHits = new WeakSet();
/**
 * Active pickpocket stun per player: `{ timer, until, lockUntil }`.
 * Tracks the exact `Timer` instance for `TimerKey.STUN` so any other stun replacing or cancelling it
 * no longer counts as a pickpocket stun. `lockUntil` is extended when the player eats while stunned
 * (Wiki: Thieving#Pickpocketing).
 */
const pickpocketStuns = new WeakMap();

let core;
let pluginApi;

/** "5/128", "1/5.65", "Always" or "0" as a probability. */
function rateOf(rate) {
  if (rate === "Always") return 1;
  const [numerator, denominator] = String(rate).split("/").map(Number);
  return denominator ? numerator / denominator : Number(numerator) || 0;
}

function roll(amount, random = Math.random) {
  return Array.isArray(amount) ? amount[0] + Math.floor(random() * (amount[1] - amount[0] + 1)) : amount;
}

function wornName(player, slot) {
  const id = player.getEquipment().get(slot)?.getId?.() ?? -1;
  return id > 0 ? String(core.ItemDefinition.forId(id)?.getName?.() ?? "").toLowerCase() : "";
}

function questComplete(player, key) {
  const request = { player, key, complete: null };
  pluginApi.emitCustomEvent("quest:is-complete", request);
  return typeof request.complete === "boolean" ? request.complete : Number(player.getAttribute(`quest.${key}.stage`)) >= 2;
}

/** Started and not yet complete. */
function questInProgress(player, key) {
  const request = { player, key, started: null };
  pluginApi.emitCustomEvent("quest:is-started", request);
  const started = typeof request.started === "boolean" ? request.started : Number(player.getAttribute(`quest.${key}.stage`)) >= 1;
  return started && !questComplete(player, key);
}

function wearsThievingCape(player) {
  const request = { player, skill: "THIEVING", result: false };
  pluginApi?.emitCustomEvent("skillcape:has-perk", request);
  return request.result === true;
}

function hasFireCape(player) {
  if (FIRE_CAPES.has(wornName(player, core.Equipment.CAPE_SLOT))) return true;
  return player.getInventory().getItems().some((item) =>
    item?.getId?.() > 0 && FIRE_CAPES.has(String(core.ItemDefinition.forId(item.getId())?.getName?.() ?? "").toLowerCase()));
}

/** The target an NPC belongs to: one listing its id first, then one by name without an id list. */
function targetFor(name, npcId) {
  const targets = TARGETS_BY_NAME.get(name) ?? [];
  return targets.find((t) => t.ids?.includes(npcId)) ?? targets.find((t) => !t.ids) ?? null;
}

/**
 * How the messages name the NPC: "the man", "the Master Farmer", or a named NPC's own name.
 * `messageNames` names single NPCs, by id or by name ("Martin", "the woman").
 * `messageNamesByGameval` names them by a part of their gameval: rsprox captures 237/1098 and
 * 237/1102 show Varlamore citizens (varlamore_citizen_rich_m_4, _rich_f_2, _normal_f_4,
 * aldarin_citizen_normal_m_2) and a tourist (varlamore_tourist_m_1) as "the man" / "the woman".
 */
function messageName(target, npcName, npcId) {
  const named = target.messageNames?.[npcId] ?? target.messageNames?.[npcName] ?? nameByGameval(target, npcId);
  if (named) return named;
  if (target.properNames) return npcName;
  return `the ${target.messageName ?? npcName.toLowerCase()}`;
}

/** The `messageNamesByGameval` entry whose key is part of the NPC's gameval, or null. */
function nameByGameval(target, npcId) {
  if (!target.messageNamesByGameval) return null;
  const gameval = core.CacheDefinitions.getNpcNames().get(npcId);
  if (!gameval) return null;
  const key = Object.keys(target.messageNamesByGameval).find((part) => gameval.includes(part));
  return key ? target.messageNamesByGameval[key] : null;
}

/** A line in the target's channel (or `channel`'s): spam, or the game channel for `channel: "game"`. */
function say(player, target, text, channel = target.channel) {
  if (channel === "game") player.sendMessage(text);
  else player.getPacketSender().sendTypedMessage(core.ChatType.SPAM, text);
}

/** The line a piece of loot is announced with, or null. */
function lootLine(target, given) {
  if (given.clue) return CLUE_LINE;
  if (given.steal) return Array.isArray(given.steal) ? given.steal[given.amount === 1 ? 0 : 1] : given.steal;
  if (target.lootLines !== "count" || !given.name) return null;
  const name = given.stealName ?? given.name.charAt(0).toLowerCase() + given.name.slice(1);
  return `You steal ${given.amount} ${name}${given.amount === 1 ? "" : "s"}.`;
}

/** The loot entry's fields its line needs, carried with the rolled item. */
function rolled(entry, amount) {
  const item = { id: entry.id, amount };
  for (const key of ["name", "steal", "stealName", "channel"]) if (entry[key] !== undefined) item[key] = entry[key];
  return item;
}

/** Wiki (Module:Skilling success chart): low/high out of 256, scaled by each bonus and rounded down. */
function successChance(player, target) {
  // `fixedChance`: the chance whatever the level, gear or bonuses (the builder's boots: Wiki 'No fingers', Mod Ash's
  // "flat 1/4 roll regardless of skill or other buffs").
  if (target.fixedChance !== undefined) return target.fixedChance;
  const level = player.getSkillManager().getCurrentLevel(core.Skill.THIEVING) + rollBoost(pluginApi, player, core.Skill.THIEVING);
  let low = target.low;
  let high = target.high;
  const bonuses = [];
  if (wornName(player, core.Equipment.HANDS_SLOT) === "gloves of silence") bonuses.push(GLOVES_OF_SILENCE_BONUS);
  if (wearsThievingCape(player)) bonuses.push(THIEVING_CAPE_BONUS);
  // Content's bonus percent ("thieving:pickpocket-target" `chanceBonus`, a league fragment), stacking as the gloves do.
  if (target.chanceBonus > 0) bonuses.push(100 + target.chanceBonus);
  for (const bonus of bonuses) {
    low = Math.floor((low * bonus) / 100);
    high = Math.floor((high * bonus) / 100);
  }
  const value = Math.floor((low * (99 - level)) / 98 + (high * (level - 1)) / 98 + 0.5);
  return Math.max(0, Math.min(1, (1 + value) / 256));
}

function requirementMessage(player, target) {
  if (target.quest && !questComplete(player, target.quest.key)) {
    return `You need to complete ${target.quest.name} before you can do that.`;
  }
  if (target.requirement === "fireCape" && !hasFireCape(player)) {
    return "You need a fire cape to do that.";
  }
  return null;
}

/** Only coins (as a coin pouch) can come from this target. */
function onlyPouchLoot(target) {
  const entries = [...(target.always ?? []), ...(target.first ?? []), ...(target.table ?? [])];
  return Boolean(target.coinPouch) && entries.every((entry) => entry.id === core.ItemIdentifiers.COINS);
}

function tableRate(player, target, entry) {
  if (entry.farmingRate) {
    const farming = Math.min(85, player.getSkillManager().getMaxLevel(core.Skill.FARMING));
    return entry.farmingRate.base + entry.farmingRate.perLevel * farming;
  }
  if (entry.rateAfterQuest !== undefined && target.lootQuest && questComplete(player, target.lootQuest.key)) {
    return rateOf(entry.rateAfterQuest);
  }
  return rateOf(entry.rate);
}

/** Any of these items carried, worn or banked: a target that hands out one at a time refuses. */
function ownsAny(player, ids) {
  const wanted = new Set(ids);
  const holds = (container) => container?.getItems?.().some((item) => item?.getAmount?.() > 0 && wanted.has(item.getId()));
  return holds(player.getInventory()) || holds(player.getEquipment()) ||
    Array.from({ length: core.Bank.TOTAL_BANK_TABS }, (_, tab) => player.getBank(tab)).some(holds);
}

/**
 * "drops:chance" for a target with a `dropSource` (a league's boosted drops: vyres' blood shard,
 * Prifddinas elves' teleport seed): an item name's multiplier, or null when nothing is boosted.
 */
function dropBoost(player, target) {
  if (!target.dropSource) return null;
  const rules = [];
  pluginApi?.emitCustomEvent?.("drops:chance", { player, source: target.dropSource, rules });
  if (rules.length === 0) return null;
  return (name) => rules.reduce((value, rule) => (rule.pattern.test(name) ? value * rule.multiplier : value), 1);
}

/** The loot of one successful pickpocket: [{ id, amount, clue? }]; a `first` roll takes dropBoost's multiplier. */
function rollLoot(player, target, random = Math.random) {
  const loot = (target.always ?? []).map((entry) => rolled(entry, roll(entry.amount, random)));
  const boost = dropBoost(player, target);
  for (const entry of target.first ?? []) {
    const multiplier = boost && entry.name ? boost(entry.name) : 1;
    if (random() >= rateOf(entry.rate) * multiplier) continue;
    if (entry.clue) {
      // Wiki: rolling a clue the player can hold no more of gives nothing.
      const id = awardClue(pluginApi, player, entry.clue, core.ItemIdentifiers[`CLUE_SCROLL_${entry.clue.toUpperCase()}_`]);
      return id === null ? loot : [...loot, { id, amount: 1, clue: true }];
    }
    return [...loot, rolled(entry, roll(entry.amount, random))];
  }
  // Wiki (H.A.M. Member): during the quest, one time in five one of these table items, each as likely.
  const { duringQuest } = target;
  if (duringQuest && questInProgress(player, duringQuest.key) && random() < rateOf(duringQuest.rate)) {
    const id = duringQuest.ids[Math.floor(random() * duringQuest.ids.length)];
    const entry = target.table.find((row) => row.id === id);
    return [...loot, rolled(entry, roll(entry.amount, random))];
  }
  let pick = random();
  for (const entry of target.table ?? []) {
    pick -= tableRate(player, target, entry);
    if (pick < 0) return [...loot, rolled(entry, roll(entry.amount, random))];
  }
  return loot;
}

function rogueDoubleChance(player) {
  const pieces = ROGUE_SLOTS.filter((slot, i) => wornName(player, core.Equipment[slot]) === ROGUE_PIECES[i]).length;
  return pieces === ROGUE_PIECES.length ? 1 : pieces * ROGUE_CHANCE_PER_PIECE;
}

/**
 * Wiki (Gem bag): an open bag takes gems stolen from people too, TzHaar-Hur and Vyre among them.
 * Transcript:Gem bag gives the find line first, and alone when the bag has no room (`announce`).
 */
function storedGems(player, id, amount) {
  if (!String(core.ItemDefinition.forId(id)?.getName?.() ?? "").startsWith("Uncut ")) return 0;
  const request = { player, itemId: id, amount, stored: 0, announce: true };
  pluginApi.emitCustomEvent("storage:gather", request);
  return request.stored;
}

/**
 * Hands the loot over: coins as the target's coin pouch; the rogue outfit may double it, and
 * content's `multiplier` (a league fragment's double loot) multiplies it again. Clues and a content's `single` item (a
 * medallion fragment, of which a player holds one) are never more.
 * What the inventory has no room for (a doubled pouch's coins, a doubled item) falls to the floor.
 * Returns the loot as given (amounts doubled), for its lines.
 */
function giveLoot(player, target, loot, random = Math.random, multiplier = 1, extraPouchCoins = false, stackedLine = null) {
  // `single` loot is never doubled.
  const rogueDoubled = !target.single && random() < rogueDoubleChance(player);
  const times = target.single ? 1 : (rogueDoubled ? 2 : 1) * Math.max(1, multiplier | 0);
  // After the success line, before the loot (https://rsprox.com/recordings/669231df71e54e08b040dac9666a414d/?from=7030&to=7032#t7031).
  // Ours: nothing is said when there is only a clue or a `single` item, which are never doubled.
  if (rogueDoubled && loot.some(({ clue, single }) => !clue && !single)) {
    say(player, target, "Your rogue clothing allows you to steal twice as much loot!");
    if (stackedLine) say(player, target, stackedLine);
  }
  const inventory = player.getInventory();
  const given = [];
  for (const item of loot) {
    const { id, amount } = item;
    if (id === core.ItemIdentifiers.COINS && target.coinPouch) {
      // The full-inventory check ran at the click; worn gear taken off before this resolves can fill the last slot.
      inventory.forceAdd(player, new core.Item(target.coinPouch.id, 1));
      // Wiki (Coin pouch): a doubled pouch gives one pouch plus its coins directly - "the normal amount", so a ranged
      // pouch's extra coins are rolled like an opened pouch's, not its minimum.
      let coins = 0;
      for (let extra = 1; extra < times; extra++) coins += roll(target.coinPouch.coins, random);
      if (coins > 0) inventory.forceAdd(player, new core.Item(core.ItemIdentifiers.COINS, coins));
      if (extraPouchCoins) {
        extraPouchCoins = false;
        const bonus = new core.Item(core.ItemIdentifiers.COINS, roll(target.coinPouch.coins, random));
        if (inventory.getAddableAmount(bonus) >= bonus.getAmount()) {
          inventory.addItem(bonus);
          coins += bonus.getAmount();
        }
      }
      const tracked = [[target.coinPouch.id, 1]];
      if (coins > 0) tracked.push([core.ItemIdentifiers.COINS, coins]);
      given.push({ ...item, amount: 1, tracked });
      continue;
    }
    const total = item.clue || item.single ? amount : amount * times;
    const left = total - storedGems(player, id, total);
    // Wiki (Seed box): "Seeds pickpocketed from Master Farmers will now be directly placed into an open seed box."
    const request = { player, itemId: id, amount: left, stored: 0 };
    if (target.key === "master_farmer") pluginApi.emitCustomEvent("seed-box:gather", request);
    // Wiki (Rune pouch), 25 February 2026: stolen runes go into the pouch when it already holds them and has room.
    else pluginApi.emitCustomEvent("rune-pouch:gather", request);
    if (left > request.stored) inventory.forceAdd(player, new core.Item(id, left - request.stored));
    given.push({ ...item, amount: total });
  }
  return given;
}

/**
 * Wiki (Gloves of silence): Check names the wear, which belongs to the player (every pair shows the same), by the
 * failures left: each line from 62, 61, 33, 19, 9 and 1 left down to the next (the table keeps each line's lowest).
 */
const GLOVES_CONDITION = [
  [GLOVES_OF_SILENCE_FAILURES, "Your gloves are new."],
  [34, "Your gloves are in good condition."],
  [20, "Your gloves are starting to look quite shabby."],
  [10, "Your gloves are starting to need repair."],
  [2, "Your gloves are in need of repair!"],
  [1, "Your gloves are about to fall apart!"],
];

function glovesFailuresLeft(player) {
  return GLOVES_OF_SILENCE_FAILURES - (Number(player.getAttribute(GLOVES_OF_SILENCE_ATTRIBUTE)) || 0);
}

function checkGloves({ player }) {
  const left = glovesFailuresLeft(player);
  player.sendMessage((GLOVES_CONDITION.find(([atLeast]) => left >= atLeast) ?? GLOVES_CONDITION.at(-1))[1]);
}

/** The necklace's charges, the player's own (Wiki: "all dodgy necklaces will show the same charge when checked"). */
function dodgyNecklaceCharges(player) {
  const stored = player.getAttribute(DODGY_NECKLACE_ATTRIBUTE);
  return stored === undefined || stored === null ? DODGY_NECKLACE_CHARGES : Number(stored);
}

/** Check, carried or worn. No recording or Wiki quote gives the line: it follows the protect line's wording. */
function checkDodgyNecklace({ player }) {
  const charges = dodgyNecklaceCharges(player);
  player.sendMessage(`Your dodgy necklace has ${charges} charge${charges === 1 ? "" : "s"} left.`);
}

function showNecklaceStatement(player, text) {
  player.getDialogueManager().startDialogues(new core.DialogueChainBuilder().add(
    new core.ItemStatementDialogue(0, core.ItemIdentifiers.DODGY_NECKLACE, text),
  ));
}

/** Confirmed Break: the necklace is looked up again, since the menu may have stayed open. */
function shatterDodgyNecklace(player, necklace) {
  const inventory = player.getInventory();
  const slot = inventory.getItems().indexOf(necklace);
  if (slot < 0 || inventory.getItems()[slot]?.getId?.() !== core.ItemIdentifiers.DODGY_NECKLACE) return;
  inventory.deleteAtSlot(slot, 1);
  player.setAttribute(DODGY_NECKLACE_ATTRIBUTE, DODGY_NECKLACE_CHARGES);
  showNecklaceStatement(player,
    `The necklace shatters. Your next dodgy necklace will start afresh from ${DODGY_NECKLACE_CHARGES} charges.`);
}

/**
 * Inventory Break (Wiki options; its update history adds it): a full necklace is refused; a used one
 * asks, then shatters. No recording has it: the flow is the recorded ring of recoil's (1001536) and
 * amulet of chemistry's (4211).
 */
function breakDodgyNecklace({ player, item, interfaceId }) {
  if (item?.getId?.() !== core.ItemIdentifiers.DODGY_NECKLACE || interfaceId === core.Equipment.INVENTORY_INTERFACE_ID) return false;
  const left = dodgyNecklaceCharges(player);
  if (left >= DODGY_NECKLACE_CHARGES) {
    showNecklaceStatement(player, "The necklace is fully charged. There would be no point in breaking it.");
    return;
  }
  player.getDialogueManager().startDialogues(new core.DialogueChainBuilder().add(
    new core.OptionDialogue(0, {
      executeOption(option) {
        player.getPacketSender().sendInterfaceRemoval();
        if (Number(option) === 1) shatterDodgyNecklace(player, item);
      },
    }, "Break the necklace.", "Cancel.").setTitle(`Status: ${left} charge${left === 1 ? "" : "s"} left.`),
  ));
}

function wearOutGloves(player) {
  if (wornName(player, core.Equipment.HANDS_SLOT) !== "gloves of silence") return;
  const failures = (Number(player.getAttribute(GLOVES_OF_SILENCE_ATTRIBUTE)) || 0) + 1;
  if (failures < GLOVES_OF_SILENCE_FAILURES) {
    player.setAttribute(GLOVES_OF_SILENCE_ATTRIBUTE, failures);
    // Wiki (Gloves of silence): with one failure left, a chatbox warning.
    if (failures === GLOVES_OF_SILENCE_FAILURES - 1) player.sendMessage("Your gloves of silence are going to fall apart!");
    return;
  }
  player.setAttribute(GLOVES_OF_SILENCE_ATTRIBUTE, 0);
  player.getEquipment().set(core.Equipment.HANDS_SLOT, new core.Item(-1));
  player.getEquipment().refreshItems();
  player.sendMessage("Your gloves of silence have worn out.");
}

/** Wiki (Dodgy necklace): one charge per stun it prevents; the last one crumbles it. */
function dodgyNecklaceProtects(player, random = Math.random) {
  if (wornName(player, core.Equipment.AMULET_SLOT) !== "dodgy necklace" || random() >= DODGY_NECKLACE_CHANCE) return false;
  const charges = dodgyNecklaceCharges(player) - 1;
  if (charges <= 0) {
    player.setAttribute(DODGY_NECKLACE_ATTRIBUTE, DODGY_NECKLACE_CHARGES);
    player.getEquipment().set(core.Equipment.AMULET_SLOT, new core.Item(-1));
    player.getEquipment().refreshItems();
    player.sendMessage("Your dodgy necklace protects you. It then crumbles to dust.");
  } else {
    player.setAttribute(DODGY_NECKLACE_ATTRIBUTE, charges);
    player.sendMessage(`Your dodgy necklace protects you. It has ${charges} charge${charges === 1 ? "" : "s"} left.`);
  }
  return true;
}

function succeed(player, npc, target, name, npcId) {
  player.performAnimation(new core.Animation(target.pickpocketAnimation ?? THIEVING_ANIMATION));
  // Content may change the loot before it is handed over ("thieving:loot", a league relic's doubled or noted loot),
  // or multiply it as the rogue outfit does (`multiplier`, a league fragment's double loot).
  const coinOnly = onlyPouchLoot(target);
  const loot = { player, npc, target: target.name, loot: rollLoot(player, target), multiplier: 1,
    coinOnly, extraPouchCoins: false };
  pluginApi.emitCustomEvent("thieving:loot", loot);
  // RuneLite snapshots the inventory when it sees the success message.
  say(player, target, target.successLine ?? `You pick ${name}'s pocket.`);
  const given = giveLoot(player, target, loot.loot, Math.random, loot.multiplier, coinOnly && loot.extraPouchCoins === true, loot.stackedLine);
  // `thieving:looted` { player, npc, target, loot }: the loot as handed over, after every "thieving:loot" listener
  // has changed it (a wealthy citizen's dry-streak key, a relic's doubling).
  pluginApi.emitCustomEvent("thieving:looted", { player, npc, target: target.name, loot: given.map((item) => ({ id: item.id, amount: item.amount })) });
  for (const item of given) {
    const line = lootLine(target, item);
    if (line) say(player, target, line, item.channel ?? target.channel);
  }
  // The blood shard and the enhanced crystal teleport seed fill their collection log slots on the loot's tick (recordings
  // 234/3273 ticks 9939 and 10510, 237/1140 tick 28246, 237/1104 tick 13369). A relic may have noted the loot.
  for (const { id, amount } of given) {
    pluginApi.emitCustomEvent("collection-log:obtain", { player, itemId: core.ItemDefinition.forId(id)?.unNote?.() ?? id, amount });
  }
  core.Sounds.sendSound(player, core.Sound.THIEVING_PICKPOCKET);
  // The client's loot tracker gets the loot as it landed, one entry per success.
  if (target.lootTracker !== false) pluginApi.emitCustomEvent("loot-tracker:add-npc", { player, npcId, items: given.flatMap((item) => item.tracked ?? [[item.id, item.amount]]) });
  player.getSkillManager().addExperiences(core.Skill.THIEVING, actionExperience(pluginApi, player, "THIEVING", null, target.xp));
  pluginApi.emitCustomEvent("thieving:success", { player, skill: core.Skill.THIEVING, petBase: target.petBase, method: "pickpocket", target: target.name, npcId });
}

/** Caught: the message and the NPC's line now (no pickpocket animation); the stun follows. */
function fail(player, npc, target, name, npcId) {
  // `thieving:failure` { player, method, target, npcId, npc }: a pick that failed, noticed or not (a league's
  // "10 times in a row without failing" starts again; a H.A.M. storeroom guard stops attacking).
  pluginApi.emitCustomEvent("thieving:failure", { player, method: "pickpocket", target: target.name, npcId, npc });
  if (core.ArceuusSpells.hasShadowVeil(player) && Math.random() < SHADOW_VEIL_CHANCE) {
    player.sendMessage("Your shadow veil prevents you from being noticed.");
    return null;
  }
  say(player, target, target.failLine ?? `You fail to pick ${name}'s pocket.`);
  if (target.catchSound) core.Sounds.sendSound(player, new core.Sound(target.catchSound, 1, 0, 0));
  wearOutGloves(player);
  const catcher = catcherOf(player, npc, target);
  // With no `catcher` in reach, nobody catches the player, as at a stall no guard watches.
  if (target.catcher && !catcher) return null;
  const striker = catcher ?? npc;
  let line = target.catchLines?.[npcId] ?? target.catchLine ?? DEFAULT_CATCH_LINE;
  if (Array.isArray(line)) line = line[Math.floor(Math.random() * line.length)];
  if (typeof line === "string" && line.includes("[Fremennik name]")) {
    // The saved name is an index; the Trials plugin resolves it.
    const request = { player };
    pluginApi.emitCustomEvent("fremennik-trials:name", request);
    line = line.replace("[Fremennik name]", request.name ?? player.getUsername?.() ?? "traveller");
  }
  // `catchLine` false: nobody says anything (Movario: no source gives a line).
  if (line !== false) striker.forceChat(line);
  caughtAt.set(player, core.World.getProcessCycle());
  const task = catcher ? approachTask(player, catcher, target) : caughtTask(player, striker, target);
  core.TaskManager.submit(task);
  return task;
}

/**
 * `catcher` { ids, radius }: an NPC that catches the player instead of the target, by the id the player sees (Movario's
 * bodyguard Darve, Wiki: Darve), as a stall guard does: when it is within `radius` tiles of the player and can see them
 * (rsprox 1554, 1098; Wiki: Thieving, stalls), and is not already walking up to someone it can still step towards.
 */
function catcherOf(player, npc, target) {
  if (!target.catcher) return null;
  return core.World.getNpcsNear(player.getLocation(), target.catcher.radius, player.getPrivateArea())
    .find((other) => other !== npc && other.isRegistered() && (!approaching.has(other) || approaching.get(other).held)
      && target.catcher.ids.includes(other.getContentId(player)) && watches(other, player, target)) ?? null;
}

/** Whether `npc` is within `catcher.radius` tiles of `player` and can see them. */
function watches(npc, player, target) {
  const at = npc.getLocation();
  const there = player.getLocation();
  return at.getZ() === there.getZ() && (npc.getPrivateArea() ?? null) === (player.getPrivateArea() ?? null)
    && Math.max(Math.abs(at.getX() - there.getX()), Math.abs(at.getY() - there.getY())) <= target.catcher.radius
    && core.RegionManager.canProjectileAttackBounds(at, there, npc.getSize(), npc.getSize(), 1, 1, player.getPrivateArea());
}

/**
 * One step of `npc` towards where it can strike `player`, as the engine's NPC pursuit steps: to
 * `PathFinder.naiveEntityDestination`, diagonally, else along x, else along y, onto a tile it can walk to (as
 * `MovementQueue.validatedStep`). Returns true when the step reaches that tile, false when it doesn't, and null when every
 * step is blocked.
 */
function stepToward(npc, player) {
  const at = npc.getLocation();
  const goal = core.PathFinder.naiveEntityDestination(npc, player);
  if (at.equals(goal)) return true;
  const dx = Math.sign(goal.getX() - at.getX());
  const dy = Math.sign(goal.getY() - at.getY());
  const queue = npc.getMovementQueue();
  const steps = [];
  if (dx !== 0 && dy !== 0) steps.push([dx, dy]);
  if (dx !== 0) steps.push([dx, 0]);
  if (dy !== 0) steps.push([0, dy]);
  for (const [x, y] of steps) {
    const next = new core.Location(at.getX() + x, at.getY() + y, at.getZ());
    if (!queue.canWalkTo(next)) continue;
    queue.reset();
    queue.walkStep(x, y);
    return next.equals(goal);
  }
  return null;
}

/**
 * A `catcher` walks up as a stall guard does (rsprox 1554 tick 1128, 1098 tick 14190): from the tick after the failure a
 * tile a tick, striking on the tick it arrives, and with no wandering meanwhile. A step that is blocked waits, as a
 * blocked guard does (rsprox 1104 tick 10620, 1102 tick 17789); once the player is out of its reach or sight it gives
 * up and nobody strikes. The player is free meanwhile, as the stall thief is, and may walk; one who is taken away
 * after the failure is let go, wherever they end up. A new failure takes over a catcher whose every step is blocked.
 */
function approachTask(player, npc, target) { return new (class extends core.Task {
  constructor() {
    super(1);
    this.stillAround = stillAround(player);
    this.caught = caughtAt.get(player);
    this.scripted = approaching.get(npc)?.scripted ?? npc.isScriptedMovement();
    approaching.set(npc, this);
    npc.setScriptedMovement(true);
  }

  release() {
    if (approaching.get(npc) === this) {
      approaching.delete(npc);
      npc.setScriptedMovement(this.scripted);
    }
    this.stop();
  }

  execute() {
    if (this.struck || !player.isRegistered() || player.getHitpoints() <= 0 || !npc.isRegistered() || approaching.get(npc) !== this) {
      this.release();
      return;
    }
    if (!this.stillAround()) {
      // This failure's hold only: a later one keeps its own.
      if (caughtAt.get(player) === this.caught) caughtAt.delete(player);
      this.release();
      return;
    }
    if (!core.PathFinder.naiveEntityDestination(npc, player).equals(npc.getLocation())) {
      // Ours: he holds while the player stays in the reach and sight a catch starts from (1104: a blocked guard held
      // about 95 ticks).
      if (!watches(npc, player, target)) {
        this.release();
        return;
      }
      const stepped = stepToward(npc, player);
      this.held = stepped === null;
      if (this.held) npc.getMovementQueue().reset();
      if (stepped !== true) return;
    } else npc.getMovementQueue().reset();
    this.held = false;
    // Released on the next tick, so no wander walk replaces the last step in this tick's movement.
    this.struck = true;
    core.TaskManager.submit(caughtTask(player, npc, target, { now: true, around: this.stillAround }));
  }
})(); }

/**
 * Capture (a hero, 2026-10-05): a tick after the failure the NPC turns and strikes, and the
 * player blocks under the stun graphic as the 9-tick stun starts; "You've been stunned!" and the
 * damage come a tick after that. `now`: a `catcher` strikes as it arrives; `around`: its check, taken at the failure.
 */
function caughtTask(player, npc, target, { now = false, around = stillAround(player) } = {}) { return new (class extends core.Task {
  constructor(player, npc, target) {
    // Not keyed to the player: a new click cancels the player's keyed tasks, but OSRS still
    // resolves an attempt (and its stun) while the player clicks on.
    super(1, now);
    this.player = player;
    this.npc = npc;
    this.target = target;
    this.stunned = false;
    this.stillAround = around;
  }

  execute() {
    const { player, npc, target } = this;
    if (!player.isRegistered() || player.getHitpoints() <= 0) {
      caughtAt.delete(player);
      this.stop();
      return;
    }
    if (this.stunned) {
      player.getPacketSender().sendTypedMessage(core.ChatType.SPAM, "You've been stunned!");
      if (!target.painless) {
        const hit = new core.HitDamage(roll(target.stunDamage), core.HitMask.RED);
        stunHits.add(hit);
        player.getCombat().getHitQueue().addPendingDamage([hit]);
      }
      this.stop();
      return;
    }
    // Once the blow has landed its message and damage follow, wherever the player is by then.
    if (!this.stillAround()) {
      caughtAt.delete(player);
      this.stop();
      return;
    }
    if (npc.isRegistered()) {
      npc.setPositionToFace(player.getLocation());
      // `catchAnimation` -1: the NPC doesn't strike (the Tower of Life builders, Bandit-HaxUnit's local rsprox recording 1002189).
      if (target.catchAnimation !== -1) npc.performAnimation(new core.Animation(target.catchAnimation ?? npc.getAttackAnim()));
    }
    caughtAt.delete(player);
    if (dodgyNecklaceProtects(player)) {
      this.stop();
      this.afterStrike?.(false);
      return;
    }
    const outcome = { player, npc, prevented: false };
    pluginApi.emitCustomEvent("thieving:stun-outcome", outcome);
    if (outcome.prevented === true) {
      this.stop();
      this.afterStrike?.(false);
      return;
    }
    // `thieving:struck` { player, npc, target }: the NPC's blow lands (the H.A.M. Hideout's concussions).
    pluginApi.emitCustomEvent("thieving:struck", { player, npc, target });
    player.performAnimation(new core.Animation(player.getBlockAnim()));
    core.Sounds.sendSound(player, core.Sound.THIEVING_STUNNED);
    const timers = player.getTimers?.();
    const stunBefore = timers?.timers?.()?.get(core.TimerKey.STUN) ?? null;
    core.CombatFactory.stunTicks(player, PICKPOCKET_STUN_TICKS, true, { graphic: new core.Graphic(STUN_GRAPHIC_ID, 0, 124), message: false });
    const stunAfter = timers?.timers?.()?.get(core.TimerKey.STUN) ?? null;
    if (!timers?.timers || (stunAfter && stunAfter !== stunBefore)) {
      pickpocketStuns.set(player, {
        timer: stunAfter,
        until: core.World.getProcessCycle() + PICKPOCKET_STUN_TICKS,
        lockUntil: -Infinity,
      });
    }
    this.stunned = true;
    this.afterStrike?.(true);
    // `stunTogether` (the Desert Phoenix, rsprox rec 3168 tick 526): the message and damage land with the strike.
    if (target.stunTogether) this.execute();
  }
})(player, npc, target); }

/** The attempt message goes out on the click; successful outcomes may take longer. */
function pickpocketTask(player, npc, target, name, event) { return new (class extends core.Task {
  constructor(player, npc, target, name, event) {
    // Not keyed to the player: a new click cancels the player's keyed tasks, but OSRS still
    // resolves an attempt (and its stun) while the player clicks on.
    super(1);
    this.player = player;
    this.npc = npc;
    this.target = target;
    this.name = name;
    this.event = event;
    this.stillAround = stillAround(player);
    // Every click cancels the player's keyed tasks, a Talk-to on the same NPC too: while this one runs, no click came.
    this.mark();
    marked.set(player, this);
  }

  mark() {
    this.unclicked = Object.assign(new core.CountdownTask(this.player.getIndex(), 100, () => {}), { clickMarker: true });
    core.TaskManager.submit(this.unclicked);
  }

  /** The next attempt, a tick later; keyed to the player, so any click cancels it. */
  goAgain() {
    this.repeat = new core.CountdownTask(this.player.getIndex(), 1, () => pickpocketAgain(this.event));
    core.TaskManager.submit(this.repeat);
  }

  /** Ends the attempt with `show`'s refusal, and the player stops tracking the NPC. */
  refuse(show) {
    const { player, npc } = this;
    this.stop();
    if (latestAttempt.get(player) === this) latestAttempt.delete(player);
    show();
    if (player.getInteractingMobile?.() === npc) player.setMobileInteraction(null);
  }

  execute() {
    const { player, npc, target, name, event } = this;
    if (!player.isRegistered() || !npc.isRegistered() || player.getHitpoints() <= 0) {
      this.stop();
      if (latestAttempt.get(player) === this) latestAttempt.delete(player);
      return;
    }
    // A player who was taken away gets nothing of it: no roll, no line, no loot, no stun.
    if (!this.stillAround()) {
      this.unclicked.stop();
      this.refuse(() => {});
      return;
    }
    // `owned.box` (the Digsite student, rsprox 3228 tick 3024): a tick after the player arrives, a message box refuses,
    // with no roll, animation or sound, and the player stops tracking the NPC.
    if (this.succeeded === undefined && target.owned?.box && ownsAny(player, target.owned.ids)) {
      this.refuse(() => refusalBox(player, target.owned.line));
      return;
    }
    // The workman capture establishes a delayed success, but does not establish failure timing.
    if (this.succeeded === undefined) this.succeeded = Math.random() < successChance(player, target);
    if (this.succeeded && (this.ticks = (this.ticks ?? 0) + 1) < (target.successTicks ?? 1)) return;
    // `owned.later` (Movario: "The dark wizard's pockets are empty." after the attempt line, as the player crouches, in a
    // 2020 video): a success refuses in a chat line with the pickpocket animation, and a failure fails (Wiki: Movario,
    // oldid 1365943: "you can still successfully check the contents of his pockets").
    if (this.succeeded && target.owned?.later && ownsAny(player, target.owned.ids)) {
      this.refuse(() => {
        player.performAnimation(new core.Animation(target.pickpocketAnimation ?? THIEVING_ANIMATION));
        say(player, target, target.owned.line);
      });
      return;
    }
    this.stop();
    const succeeded = this.succeeded;
    // The task that will strike, when caught; null when nobody will (not noticed, or no catcher in reach).
    const caught = succeeded ? null : fail(player, npc, target, name, event.npcId);
    if (succeeded) succeed(player, npc, target, name, event.npcId);
    // Content may ask for another go ("thieving:done", a league relic that keeps pickpocketing): the same click, a tick later.
    // `unstunned`: a failure nobody will punish. `againIfUnstunned`: another go if the strike is then blocked.
    const done = { player, kind: "pickpocket", npc, succeeded, unstunned: !succeeded && !caught, again: false, againIfUnstunned: false };
    pluginApi.emitCustomEvent("thieving:done", done);
    if (latestAttempt.get(player) !== this) return;
    latestAttempt.delete(player);
    // Leagues VI captures (recs 1104-1106, Larcenist): the player keeps facing the NPC and follows it as it
    // wanders, with no clicks of their own, an attempt every 2 ticks for hundreds of attempts. The repeat is the
    // player's action, keyed by their index, so any click (MovementQueue.walkToReset) ends the chain; and only
    // while the player still tracks this NPC, since a click between the attempt and this outcome (a Walk) has
    // already cleared that, and this task, not keyed to the player, still resolves.
    if (done.again && this.unclicked.isRunning() && player.getInteractingMobile?.() === npc) {
      this.goAgain();
      return;
    }
    // Not for a `catcher`: one still walking up never reports back, so its blocked strike ends the chain.
    if (done.againIfUnstunned && caught && !target.catcher && player.getInteractingMobile?.() === npc) {
      caught.afterStrike = (stunned) => {
        if (!this.unclicked.isRunning() || player.getInteractingMobile?.() !== npc) return;
        if (stunned) player.setMobileInteraction(null);
        else this.goAgain();
        this.unclicked.stop();
      };
      return;
    }
    this.unclicked.stop();
    // Capture (a hero): with the outcome the player stops tracking the NPC and keeps facing the
    // tile it stood on, so a walking NPC isn't followed round.
    if (player.getInteractingMobile?.() === npc) player.setMobileInteraction(null);
    player.setPositionToFace(npc.getLocation());
  }
})(player, npc, target, name, event); }

/**
 * The next attempt of a repeating pickpocket: walk up to the NPC wherever it has wandered and try
 * again on arrival (the same tick when one step does it, so the 2-tick cadence holds). Ends when
 * the NPC is gone or can't be reached (walkToEntity's own checks) or the attempt is refused.
 */
function pickpocketAgain(event) {
  event.player.getMovementQueue().walkToEntity(event.npc, () => pickpocket({ ...event, repeat: true }));
}

/** Whether an owned item refuses on the outcome tick (`owned.box`, `owned.later`) rather than on the click. */
function refusesLater(target) {
  return Boolean(target.owned?.box || target.owned?.later);
}

/** A refusal in a message box, with its text as a mesbox line in the chat history: too low a level, or `owned.box`. */
function refusalBox(player, text) {
  player.getDialogueManager().startDialogues(new core.DialogueChainBuilder().add(new core.StatementDialogue(0, text)));
}

function pickpocket(event) {
  const { player, npc } = event;
  const npcName = event.definition.getName();
  const request = { ...event, target: targetFor(npcName, event.npcId), unconscious: false, alwaysSucceeds: false, pouchLimit: MAX_COIN_POUCHES,
    chanceBonus: 0, painless: false };
  pluginApi.emitCustomEvent("thieving:pickpocket-target", request);
  const target = request.target;
  if (!target) return false;
  event.handled = true;

  if (!event.repeat && !player.getClickDelay().elapsedTime(PICKPOCKET_COOLDOWN_MS)) return remark(player, npc);
  const name = messageName(target, npcName, event.npcId);
  if (target.owned && !refusesLater(target) && ownsAny(player, target.owned.ids)) {
    player.sendMessage(target.owned.line);
    return;
  }
  if (player.getSkillManager().getCurrentLevel(core.Skill.THIEVING) < target.level) {
    refusalBox(player, `You need level ${target.level} thieving to pick ${name}'s pocket.`);
    return;
  }
  const missing = requirementMessage(player, target);
  if (missing) {
    // A quest-gated target with its own refusal (Wiki, every Fremennik citizen before the
    // Trials): the overhead first, then the suspicious message, never the attempt.
    if (target.questRefusal) {
      npc.forceChat(target.questRefusal.line);
      player.sendMessage(target.questRefusal.message);
      return;
    }
    player.sendMessage(missing);
    return;
  }
  // The stun's last tick still holds the player in place but no longer stops a pickpocket,
  // unless eating while stunned extended the pickpocket lock past it (Wiki: Thieving#Pickpocketing).
  const pickpocketLock = pickpocketStuns.get(player)?.lockUntil ?? -Infinity;
  if (core.World.getProcessCycle() - (caughtAt.get(player) ?? -Infinity) < CAUGHT_HOLD_TICKS
    || core.World.getProcessCycle() < pickpocketLock
    || player.getTimers().getTicks(core.TimerKey.STUN) > PICKPOCKET_STUN_TICKS - PICKPOCKET_STUN_LOCK_TICKS) return remark(player, npc);
  if (player.getCombat?.().ticksSinceSwing?.() <= OWN_ATTACK_TICKS && !core.CombatFactory.isBeingAttacked(player)) return;
  if (core.CombatFactory.inCombat(player)) {
    player.sendMessage("You can't pickpocket during combat.");
    return;
  }
  if (core.CombatFactory.inCombat(npc)) {
    player.sendMessage("That npc is currently in combat and cannot be pickpocketed.");
    return;
  }
  const pouches = target.coinPouch ? player.getInventory().getAmount(target.coinPouch.id) : 0;
  if (!request.unconscious && pouches >= Math.max(1, request.pouchLimit | 0)) {
    player.sendMessage("You need to empty your coin pouches before you can continue pickpocketing.");
    player.getPacketSender().sendSoundEffect(POUCHES_FULL_SOUND, 1, 0, 1);
    return;
  }
  // An `owned.box` or `owned.later` target decides on the outcome tick, full inventory or not.
  const refusedLater = refusesLater(target) && ownsAny(player, target.owned.ids);
  if (player.getInventory().isFull() && !refusedLater && !(pouches > 0 && onlyPouchLoot(target)) && !(request.unconscious && player.getInventory().getAmount(core.ItemIdentifiers.COINS) > 0)) {
    player.getInventory().full();
    return;
  }

  request.onAttempt?.();
  player.getMovementQueue().reset();
  player.setPositionToFace(npc.getLocation());
  // `attemptLine` false: the Digsite student's pickpocket has none (rsprox 3228 tick 2864).
  if (target.attemptLine !== false) say(player, target, target.attemptLine ?? `You attempt to pick ${name}'s pocket.`);
  player.getClickDelay().reset();
  npc.getTimers().registers(core.TimerKey.ATTACK_IMMUNITY, 10);
  // `alwaysSucceeds` (a league relic) lands every attempt as an unconscious target does, coin pouches kept;
  // `chanceBonus` raises the success chance by that percent and `painless` stuns without the damage (a league fragment).
  const tuned = request.chanceBonus > 0 || request.painless ? { ...target, chanceBonus: Math.max(0, request.chanceBonus | 0), painless: request.painless === true || target.painless === true } : target;
  const rolled = request.unconscious ? { ...tuned, low: 256, high: 256, coinPouch: null } : request.alwaysSucceeds ? { ...tuned, low: 256, high: 256 } : tuned;
  const task = pickpocketTask(player, npc, rolled, name, event);
  latestAttempt.set(player, task);
  core.TaskManager.submit(task);
}

/** Coins in one pouch of this kind (a range rolls per pouch). */
function pouchCoins(pouchId, random = Math.random) {
  const coins = POUCH_COINS.get(pouchId);
  return coins === undefined ? 0 : roll(coins, random);
}

/** "retribution:trigger": a death from a failed pickpocket doesn't set Retribution off. */
function stunDeathSkipsRetribution(check) {
  if (stunHits.has(check.hit)) check.allow = false;
}

function addRogueSetText(request) {
  const player = request?.player;
  if (!player?.getEquipment || !core) return;
  if (ROGUE_SLOTS.every((slot, i) => wornName(player, core.Equipment[slot]) === ROGUE_PIECES[i])) request.setTexts?.push(ROGUE_SET_TEXT);
}

/** Whether `player`'s active `TimerKey.STUN` is from a failed pickpocket (and not replaced by another stun). */
function isPickpocketStunned(player) {
  const stun = pickpocketStuns.get(player);
  if (!stun) return false;
  const timers = player.getTimers?.();
  if (!timers?.has?.(core.TimerKey.STUN)) return false;
  if (stun.timer) return timers.timers?.()?.get(core.TimerKey.STUN) === stun.timer;
  return core.World.getProcessCycle() < stun.until;
}

/** "stun:allow-consume": failed pickpockets still let the player eat food and drink potions (Wiki: Thieving#Pickpocketing). */
function allowConsumeDuringPickpocketStun(request) {
  if (request?.player && isPickpocketStunned(request.player)) request.allowed = true;
}

/** "food:eaten": eating while stunned from pickpocketing (or while the extended lock still runs) extends the pickpocket lock by the food's attack delay (Wiki: Thieving#Pickpocketing). */
function delayPickpocketAfterEat(event) {
  const player = event?.player;
  const delay = event?.attackDelay | 0;
  const stun = player && pickpocketStuns.get(player);
  const now = core.World.getProcessCycle();
  const stunned = Boolean(player && isPickpocketStunned(player));
  if (!stun || delay <= 0 || (!stunned && now > stun.lockUntil)) return;
  const stunLockRemaining = stunned
    ? Math.max(0, player.getTimers().getTicks(core.TimerKey.STUN) - (PICKPOCKET_STUN_TICKS - PICKPOCKET_STUN_LOCK_TICKS))
    : 0;
  stun.lockUntil = Math.max(stun.lockUntil, now + stunLockRemaining) + delay;
}

function register(api) {
  core = api.core;
  pluginApi = api;
  api.onCustomEvent("retribution:trigger", stunDeathSkipsRetribution);
  api.onCustomEvent("equipment:effects", addRogueSetText);
  api.onCustomEvent("stun:allow-consume", allowConsumeDuringPickpocketStun);
  api.onCustomEvent("food:eaten", delayPickpocketAfterEat);
  // The gloves' wear and the necklace's charges outlast a relog (Wiki: both wear out on use, not per session).
  api.persistAttribute(GLOVES_OF_SILENCE_ATTRIBUTE, 0);
  api.persistAttribute(DODGY_NECKLACE_ATTRIBUTE, DODGY_NECKLACE_CHARGES);
  api.onNpcsInteraction([...new Set(TARGETS.filter((t) => !t.option).flatMap((t) => t.npcs))], { Pickpocket: pickpocket });
  // Targets stolen from under another option: the Digsite workman's Steal-from, the Desert Phoenix's Grab-feather.
  for (const target of TARGETS.filter((t) => t.option)) {
    for (const name of target.npcs) api.onNpcInteraction(name, { [target.option]: pickpocket });
  }
  api.onItemAction("Dodgy necklace", { Check: checkDodgyNecklace, Break: breakDodgyNecklace });
  api.onItemAction("Gloves of silence", { Check: checkGloves });
}

module.exports = {
  register,
  pouchCoins,
  POUCH_COINS,
  TARGETS,
  targetFor,
  _test: { addRogueSetText, stunHits, stunDeathSkipsRetribution, pickpocket, successChance, rollLoot, dropBoost, giveLoot, lootLine, targetFor, messageName, dodgyNecklaceProtects, wearOutGloves, checkGloves, checkDodgyNecklace, breakDodgyNecklace, rateOf },
};
