"use strict";

/**
 * Barbarian Assault gambles: the reward shop's (interface 491) rows 14-16.
 *
 * - Tiers, costs, wave and Queen requirements, the three 32-row tables, the high gamble's two
 *   1/16,000 rares, its elite clue (1/15) and pet (1/1000): Wiki, Barbarian Assault/Gambles
 *   (oldid 15338353). The shop's own script 1369 offers the low gamble from wave 3, the medium
 *   one from wave 6 and the high one at 500 points in one role; enum 1404 flags the high row
 *   with the Queen kill.
 * - The conversation: Wiki, Transcript:Commander Connad (oldid 15123652), "Gambling/Lucky dip
 *   dialogue": the role choice, his opening line, one of three reveals, then the item box with
 *   the tier's count.
 * Ours (no recording on hand shows a gamble, and the Wiki has no refusal lines):
 * - The role pays, the item is rolled and handed over, and the count goes up when the role is
 *   chosen; the reveal and the box follow, so closing the chat early loses nothing.
 * - A full inventory refuses before any points are spent: one free slot for a low or medium
 *   gamble, two for a high one (its drop and a clue). So does a held stack that one of the
 *   tier's prizes could push past 2,147,483,647, where `Inventory.adds` would cut the prize
 *   short. Every row is checked before the roll, so a refusal never depends on what would have
 *   been rolled and a full stack can't be used to skip a row for free.
 * - The refusals reuse the shop's wording where there is one ("You don't have enough inventory
 *   space.", as Pest Control's and the generic shops'), else name the missing requirement.
 */
const Visit = require("./Visit.BarbarianAssault");
const data = require("./Data.BarbarianAssault");
const Points = require("./Points.BarbarianAssault");
const awardClue = require("../../treasuretrails/Award.ClueCapacity");

const PENANCE_PET_ITEM_ID = 12703;
const PET_CHANCE = 1 / 1000;
const CLUE_CHANCE = 1 / 15;
const RARE_CHANCE = 1 / 16000;

/** [identifier, lowest, highest, noted]: one row of a table, each at 1/32. */
const row = (item, lowest, highest = lowest, noted = false) => Object.freeze({ item, lowest, highest, noted });
const NOTED = true;

const TABLES = Object.freeze({
  low: Object.freeze([
    row("HARRALANDER", 15, 25, NOTED), row("TOADFLAX", 15, 25, NOTED), row("IRIT_LEAF", 15, 25, NOTED),
    row("HARRALANDER_SEED", 5, 7), row("TOADFLAX_SEED", 5, 7), row("IRIT_SEED", 5, 7),
    row("STRAWBERRY_SEED", 20), row("PINEAPPLE_SEED", 1, 2), row("MAPLE_SEED", 1, 2),
    row("RUNE_AXE", 1), row("RUNE_MED_HELM", 1), row("RUNE_DAGGER_P_PLUS_PLUS_", 1),
    row("LAVA_BATTLESTAFF", 1), row("ADAMANT_SQ_SHIELD", 1),
    row("IRON_ORE", 200, 200, NOTED), row("FEATHER", 500, 750), row("COAL", 150, 150, NOTED),
    row("MITHRIL_ORE", 20, 20, NOTED), row("MITHRIL_BAR", 15, 15, NOTED), row("FLAX", 50, 75, NOTED),
    row("BLUE_DRAGONHIDE", 10, 20, NOTED), row("UNCUT_EMERALD", 25, 30, NOTED), row("MAPLE_LOGS", 150, 200, NOTED),
    row("OAK_PLANK", 60, 80, NOTED), row("MITHRIL_ARROW", 300, 400), row("RAW_LOBSTER", 125, 150, NOTED),
    row("TUNA", 90, 110, NOTED), row("COSMIC_RUNE", 150, 200), row("CHAOS_RUNE", 150, 200),
    row("LIMPWURT_ROOT", 10, 15, NOTED), row("UNICORN_HORN", 10, 15, NOTED), row("COINS", 15000, 20000),
  ]),
  medium: Object.freeze([
    row("AVANTOE", 25, 35, NOTED), row("KWUARM", 25, 35, NOTED), row("DWARF_WEED", 25, 35, NOTED),
    row("AVANTOE_SEED", 10, 14), row("KWUARM_SEED", 10, 14), row("DWARF_WEED_SEED", 10, 14),
    row("WATERMELON_SEED", 20), row("PAPAYA_TREE_SEED", 1, 2), row("YEW_SEED", 1, 2),
    row("RUNE_BATTLEAXE", 1), row("RUNE_SQ_SHIELD", 1), row("RUNE_FULL_HELM", 1),
    row("MYSTIC_LAVA_STAFF", 1), row("LOOP_HALF_OF_KEY", 1), row("TOOTH_HALF_OF_KEY", 1),
    row("FEATHER", 1200, 1500), row("COAL", 400, 400, NOTED), row("ADAMANTITE_ORE", 40, 40, NOTED),
    row("ADAMANTITE_BAR", 25, 25, NOTED), row("BIG_BONES", 120, 120, NOTED), row("RED_DRAGONHIDE", 20, 30, NOTED),
    row("UNCUT_RUBY", 25, 30, NOTED), row("YEW_LOGS", 150, 200, NOTED), row("TEAK_PLANK", 60, 80, NOTED),
    row("ADAMANT_ARROW", 400, 500), row("NATURE_RUNE", 250, 300), row("DEATH_RUNE", 250, 300),
    row("RAW_SWORDFISH", 180, 210, NOTED), row("SWORDFISH", 90, 110, NOTED),
    row("LIMPWURT_ROOT", 20, 30, NOTED), row("UNICORN_HORN", 20, 30, NOTED), row("COINS", 30000, 40000),
  ]),
  high: Object.freeze([
    row("RANARR_WEED", 20, 30, NOTED), row("SNAPDRAGON", 20, 30, NOTED), row("TORSTOL", 20, 30, NOTED),
    row("RANARR_SEED", 3, 4), row("SNAPDRAGON_SEED", 3, 4), row("TORSTOL_SEED", 3, 4),
    row("WATERMELON_SEED", 50), row("PALM_TREE_SEED", 1, 2), row("MAGIC_SEED", 1),
    row("ARCHER_HELM", 1), row("BERSERKER_HELM", 1), row("WARRIOR_HELM", 1), row("FARSEER_HELM", 1),
    row("GRANITE_SHIELD", 1), row("GRANITE_HELM", 1), row("RUNE_KITESHIELD", 1),
    row("COAL", 750, 750, NOTED), row("RUNITE_ORE", 20, 20, NOTED), row("RUNITE_BAR", 15, 15, NOTED),
    row("DRAGON_BONES", 50, 75, NOTED), row("BLACK_DRAGONHIDE", 30, 50, NOTED), row("UNCUT_DIAMOND", 25, 30, NOTED),
    row("MAGIC_LOGS", 50, 100, NOTED), row("MAHOGANY_PLANK", 60, 80, NOTED), row("RUNE_ARROW", 400, 500),
    row("RAW_SHARK", 250, 300, NOTED), row("SHARK", 75, 125, NOTED), row("LAW_RUNE", 250, 300),
    row("BLOOD_RUNE", 250, 300), row("LIMPWURT_ROOT", 30, 50, NOTED), row("UNICORN_HORN", 30, 50, NOTED),
    row("COINS", 50000, 75000),
  ]),
});

/** The high table's rares, each 1/16,000 before the table is rolled. DRAGON_CHAINBODY_2 is 3140, the tradeable one. */
const RARES = Object.freeze([row("DRAGON_MED_HELM", 1), row("DRAGON_CHAINBODY_2", 1)]);

/**
 * Wiki: the gambles' collection log items are the granite helm, the dragon chainbody and the pet
 * (the pet credits itself through the pet system).
 */
const LOGGED = Object.freeze(["GRANITE_HELM", "DRAGON_CHAINBODY_2"]);

const TIERS = Object.freeze({
  low: Object.freeze({ name: "low", label: "Low", cost: 200, wave: 3, queen: false, slots: 1 }),
  medium: Object.freeze({ name: "medium", label: "Medium", cost: 400, wave: 6, queen: false, slots: 1 }),
  high: Object.freeze({ name: "high", label: "High", cost: 500, wave: 1, queen: true, slots: 2 }),
});

/** Transcript:Commander Connad (oldid 15123652), "Gambling/Lucky dip dialogue" (desktop). */
const PROMPT = "Which points would you like to spend?";
const ROLE_OPTIONS = Object.freeze([
  [data.ROLE.ATTACKER, "Attacker Honour Points"],
  [data.ROLE.DEFENDER, "Defender Honour Points"],
  [data.ROLE.COLLECTOR, "Collector Honour Points"],
  [data.ROLE.HEALER, "Healer Honour Points"],
]);
const OPENING = "Gamble, you say! Let me take something from my big bag of prizes!";
const REVEALS = Object.freeze([
  Object.freeze(["Let's see...", "Got something!", "You've won..."]),
  Object.freeze(["Okay, here we go...", "I've got my hand on something!", "Hmmm, not bad, it's..."]),
  Object.freeze(["What can I find?", "Ah, found something!", "You've got..."]),
]);

const QUEEN_REFUSAL = "You need to defeat the Penance Queen before you can take a high gamble, soldier.";
const SPACE_REFUSAL = "You don't have enough inventory space.";

let api = null;
let core = null;

function identifier(name) {
  const id = core?.ItemIdentifiers?.[name];
  if (!Number.isInteger(id)) throw new Error(`Barbarian Assault gambles: no item identifier ${name}`);
  return id;
}

function itemName(id) {
  return core?.ItemDefinition?.forId?.(id)?.getName?.() ?? String(id);
}

/** The item a row hands over: its noted form when the Wiki says "(noted)". */
function delivered(entry) {
  const base = identifier(entry.item);
  if (!entry.noted) return base;
  const noted = core.ItemDefinition.forId(base).getNoteId();
  if (!Number.isInteger(noted) || noted < 0) throw new Error(`Barbarian Assault gambles: ${entry.item} has no noted form`);
  return noted;
}

/** A whole number in [lowest, highest] from one draw. */
function between(random, lowest, highest) {
  return lowest + Math.min(highest - lowest, Math.floor(random() * (highest - lowest + 1)));
}

/** One roll of the tier's table: the high table's rares first, then one of its 32 rows. */
function rollTable(tier, random = Math.random) {
  if (tier === "high") {
    const rare = random();
    for (const [index, entry] of RARES.entries()) {
      if (rare < RARE_CHANCE * (index + 1)) return { entry, rare: true };
    }
  }
  const table = TABLES[tier];
  return { entry: table[Math.min(table.length - 1, Math.floor(random() * table.length))], rare: false };
}

/**
 * Whether some prize the tier can hand over would not fit whole, such as a row's highest amount
 * on top of a stack already near 2,147,483,647. Checked for every row (and the high table's
 * rares) before the roll, so the answer is the same whatever would have been rolled.
 */
function overflows(player, tier) {
  const inventory = player.getInventory?.();
  if (typeof inventory?.getAddableAmount !== "function") return false;
  const entries = tier === "high" ? [...RARES, ...TABLES.high] : TABLES[tier];
  return entries.some((entry) => inventory.getAddableAmount(new core.Item(delivered(entry), entry.highest)) < entry.highest);
}

/** Why the gamble can't happen now, or null. `role` undefined asks whether any role could pay. */
function refusal(player, tier, role) {
  const rules = TIERS[tier];
  if (!rules) return { reason: "tier", message: null };
  if (rules.queen && !Points.queenKilled(player)) return { reason: "queen", message: QUEEN_REFUSAL };
  if (Points.wave(player) < rules.wave) {
    return { reason: "wave", message: `You need to reach wave ${rules.wave} before you can take a ${tier} gamble, soldier.` };
  }
  if (role === undefined) {
    if (!data.ROLES.some((each) => Points.points(player, each) >= rules.cost)) {
      return { reason: "points", message: `You need ${rules.cost} Honour Points in one role for a ${tier} gamble.` };
    }
  } else if (!data.ROLE_LABEL[role]) {
    return { reason: "role", message: null };
  } else if (Points.points(player, role) < rules.cost) {
    return { reason: "points", message: `You need ${rules.cost} ${data.ROLE_LABEL[role]} Honour Points for a ${tier} gamble.` };
  }
  if ((player.getInventory?.()?.getFreeSlots?.() ?? 0) < rules.slots) return { reason: "space", message: SPACE_REFUSAL };
  if (overflows(player, tier)) return { reason: "space", message: SPACE_REFUSAL };
  return null;
}

/**
 * The elite clue as Treasure Trails hands one out (as the Barrows chest does): none, with the
 * tier's warning, while the player can hold no more, a scroll box once boxes are unlocked.
 */
function giveClue(player) {
  const itemId = awardClue(api, player, "elite", identifier("CLUE_SCROLL_ELITE_"));
  if (itemId !== null) player.getInventory().adds(itemId, 1);
  return itemId;
}

/**
 * One gamble: `role` pays the tier's cost, one roll of its table goes into the inventory and the
 * tier's count goes up; a high gamble also rolls the elite clue and the pet. A refusal spends
 * nothing and says why in the chat.
 */
function gamble(player, tier, role, random = Math.random) {
  if (!player) return { allowed: false, reason: "player" };
  const rules = TIERS[tier];
  // No role named (a caller outside the role prompt): the first one that can pay.
  if (role === undefined && rules) role = data.ROLES.find((each) => Points.points(player, each) >= rules.cost);
  const refused = refusal(player, tier, role);
  if (refused) {
    if (refused.message) player.sendMessage?.(refused.message);
    return { allowed: false, reason: refused.reason };
  }
  Points.addPoints(player, role, -rules.cost);
  const count = Points.addGambleCount(player, tier);
  const { entry, rare } = rollTable(tier, random);
  const itemId = delivered(entry);
  const amount = between(random, entry.lowest, entry.highest);
  player.getInventory().adds(itemId, amount);
  if (LOGGED.some((name) => identifier(name) === itemId)) {
    api?.emitCustomEvent?.("collection-log:obtain", { player, itemId, amount });
  }
  let clue = null;
  let pet = false;
  let awarded = false;
  if (tier === "high") {
    if (random() < CLUE_CHANCE) clue = giveClue(player);
    pet = random() < PET_CHANCE;
    if (pet) {
      const request = { player, itemId: PENANCE_PET_ITEM_ID, source: "barbarian-assault:high-gamble", awarded: false };
      api?.emitCustomEvent?.("pets:award", request);
      awarded = request.awarded === true;
    }
  }
  return { allowed: true, tier, role, itemId, name: itemName(identifier(entry.item)), amount, rare, count, clue, pet, awarded };
}

/** The transcript's box: "[Item name] (x [count]!)<br>[Low/Medium/High] level gamble count: [X]." with X in red. */
function boxText(result) {
  return `${result.name} (x ${result.amount}!)<br>${TIERS[result.tier].label} level gamble count: <col=ff0000>${result.count}</col>.`;
}

function connad() {
  return core?.NpcIdentifiers?.COMMANDER_CONNAD;
}

/** His opening line, one of the three reveals, then the item box. */
function reveal(player, result, random = Math.random) {
  const { DialogueChainBuilder, NpcDialogue, ItemStatementDialogue } = core;
  const lines = REVEALS[Math.min(REVEALS.length - 1, Math.floor(random() * REVEALS.length))];
  const chain = new DialogueChainBuilder(), talk = {};
  let index = 0;
  chain.add(Visit.revealLine(new NpcDialogue(index++, connad(), OPENING), talk));
  for (const line of lines) chain.add(Visit.revealLine(new NpcDialogue(index++, connad(), line), talk));
  chain.add(Visit.revealLine(new ItemStatementDialogue(index++, result.itemId, boxText(result)), talk));
  player.getDialogueManager().startDialogues(chain);
}

/** The chosen role pays and the reveal plays; a refusal closes the chat with its message. */
function choose(player, tier, role, random = Math.random) {
  const result = gamble(player, tier, role, random);
  if (result.allowed) reveal(player, result, random);
  else player.getPacketSender?.()?.sendInterfaceRemoval?.();
  return result;
}

/** Accept on a gamble row: "Which points would you like to spend?" with the four roles. */
function offer(player, tier, random = Math.random) {
  const refused = refusal(player, tier, undefined);
  if (refused) {
    if (refused.message) player.sendMessage?.(refused.message);
    return false;
  }
  const { DialogueChainBuilder, OptionDialogue } = core;
  const menu = new OptionDialogue(0, {
    executeOption(option) {
      if (!Visit.answer(player, menu)) return;
      const [role] = ROLE_OPTIONS[Number(option) - 1] ?? [];
      if (!role) {
        player.getPacketSender().sendInterfaceRemoval();
        return;
      }
      choose(player, tier, role, random);
    },
  }, ...ROLE_OPTIONS.map(([, label]) => label)).setTitle(PROMPT);
  player.getPacketSender().sendInterfaceRemoval();
  player.getDialogueManager().startDialogues(new DialogueChainBuilder().add(menu), menu);
  Visit.question(player, menu);
  return true;
}

function attach(pluginApi) {
  api = pluginApi;
  core = pluginApi.core;
}

module.exports = {
  TIERS, TABLES, RARES, LOGGED, PENANCE_PET_ITEM_ID, PET_CHANCE, CLUE_CHANCE, RARE_CHANCE,
  PROMPT, ROLE_OPTIONS, OPENING, REVEALS, QUEEN_REFUSAL, SPACE_REFUSAL,
  attach, gamble, choose, offer, reveal, refusal, overflows, rollTable, delivered, boxText,
};
