/**
 * NPC drop tables, driven by the OSRS Wiki dump.
 *
 * Regenerate in ../osrsreboxed-db with `python -m scripts.drops.update`, then copy:
 *   docs/drops-json/npc-drops.json -> data/definitions/npc-drops.json
 *   docs/drops-json/subtables.json -> data/definitions/npc-drop-subtables.json
 * Hand edits live in data/definitions/npc-drop-overrides.json, applied on top of the dump, never
 * in the generated files (docs/npc-drops.md).
 *
 * Shape: { tables: { "<tableId>": { label, main_max_roll, rolls?, entries[], tertiary[] } },
 *           npcs:   { "<npcId>": { name, tables: ["<tableId>"] } } }
 * Entries carry `weight` out of `out_of`; `shared_table` entries roll one of the shared tables
 * (rare drop table, gem, herb, seed) held in the subtables file.
 */

const OrderedRewards = require("./OrderedRewards.NpcDrops");
const SeedCategories = require("./SeedCategories.NpcDrops");
const RollCounts = require("./RollCounts.NpcDrops");
const fs = require("fs");
const path = require("path");

const { Item } = require("../../src/main/typescript/elvarg/game/model/Item");
const { ItemDefinition } = require("../../src/main/typescript/elvarg/game/definition/ItemDefinition");
const { GameConstants } = require("../../src/main/typescript/elvarg/game/GameConstants");
const { PlayerRights } = require("../../src/main/typescript/elvarg/game/model/rights/PlayerRights");
const { Wilderness } = require("../../src/main/typescript/elvarg/game/content/wilderness/Wilderness");
const {
  autoCollectCurrencies,
  isWearingImbuedRingOfWealth,
  isWearingRingOfWealth,
} = require("../items/RingOfWealth.plugin");

const DROPS_FILE = "npc-drops.json";
const SUBTABLES_FILE = "npc-drop-subtables.json";
const OVERRIDES_FILE = "npc-drop-overrides.json";
const CUSTOM_FILE = "npc-drops-custom.json";
const MAX_STACK = 2147483647;
const CURRENCY_IDS = new Set([995, 6529, 21555]);
/** loottracker_add_loot (npc, key, obj, count); cache script 7192. */
const LOOT_TRACKER_SCRIPT = 7192;
/**
 * A monster's drop lasts 200 ticks, tradeable (rsprox_transcripts/224/01463.txt tick 3491: fiendish ashes and a bolt)
 * or not (242/920003.txt tick 14620: a mossy key; 242/920024.txt ticks 4153 and 6073: a hard clue's scroll box and an
 * ensouled head). The Wiki (Drops) gives untradeable ones 300, but none of the 4,005 recorded has that.
 * Player drops keep the 300 default (232/00428.txt, 241/900032.txt).
 */
const MONSTER_DROP_DESPAWN_TICKS = 200;
const CHAMPION_SCROLL_DESPAWN_TICKS = 18000;
/** The drops recorded with another lifetime, by item id. */
const RECORDED_DROP_DESPAWN_TICKS = new Map([
  // Giant 242/920224.txt tick 350, ghoul 242/920576.txt tick 743, hobgoblin 243/922051.txt tick 11434 and imp
  // 241/911426.txt tick 3004 (a Deadman world); the other six follow them.
  ...[6798, 6799, 6800, 6801, 6802, 6803, 6804, 6805, 6806, 6807].map((itemId) => [itemId, CHAMPION_SCROLL_DESPAWN_TICKS]),
  [1583, 100], // Fire feather: 243/970029.txt tick 1842
  [1591, 100], // Jail key: 243/923357.txt tick 634
  [7536, 500], // Fresh crab claw: 243/923738.txt tick 1957
  [7959, 500], // Heavy box: 243/975876.txt tick 4302
]);
const BIRD_NEST_TABLE = "birdNest";
const RING_OF_WEALTH_TABLES = new Set(["rareDrop", "gem", "megaRare"]);
/** Brimstone key, Larran's key, Slayer's enchantment. */
const SLAYER_TASK_DROPS = new Set([23083, 23490, 21257]);
const KALPHITE_QUEEN_NOTED_ITEMS = new Set([
  1391, 3049, 207, 3051, 219, 2363, 1783, 444, 1513, 1621, 1619, 1617, 245, 3138, 1987, 5940, 6016,
]);

/**
 * Wiki, Looting bag: "obtained as a drop from any monster in the Wilderness, excluding aviansie,
 * abyssal demons, and Black chinchompas". The tables list it on monsters found everywhere (rats,
 * black demons...), so where the monster dies decides it.
 */
const LOOTING_BAG = "Looting bag";
const LOOTING_BAG_EXCLUDED = new Set(["Aviansie", "Abyssal demon", "Black chinchompa"]);

/**
 * Rows the Wiki gates behind a quest that the dump may describe only in prose. Dragon token: "only
 * dropped during the Sir Amik Varze subquest of Recipe for Disaster" (the Recipe for Disaster plugin
 * answers `npc-drops:quest-item` for it by item id and hands the token out itself).
 */
const QUEST_REQUIREMENT_BY_ITEM = new Map([
  // Gorak claws: Fairytale II owns its guaranteed quest-specific death drop.
  [9016, { key: "fairytale_ii_cure_a_queen", mode: "RequiresDuring" }],
  [7478, { key: "quest_recipefordisasterfreeingsiramikvarze", mode: "RequiresDuring" }],
  // Frozen key pieces: "only dropped during The Frozen Door miniquest" (its plugin answers the verdict).
  ...[26358, 26360, 26362, 26364].map((id) => [id, { key: "the_frozen_door", mode: "RequiresDuring" }]),
  // Sunstone crystal: "always drops if the bank chest is not built and a crystal is not already
  // owned" (Wiki, Mad Angel); Fallen From Grace answers the verdict.
  [34032, { key: "fallen_from_grace", mode: "Owed" }],
]);
/**
 * The dumper's quest condition for a row, still free text until the export carries it as a
 * field: "Quest requirement: WikiQuestDropRequirement(questKey=..., mode=...)".
 */
const QUEST_REQUIREMENT_NOTE = /^Quest requirement: WikiQuestDropRequirement\(questKey=([^,]+), mode=([A-Za-z]+)\)$/;

/**
 * A row's place limit, from the Wiki footnote the export keeps as free text: "Only dropped in
 * Ruins of Tapoyauik", "only dropped by those found in/within the Forthos Dungeon", "Only dropped
 * by giants on the Giants' Plateau" ("not on" turns it round). The place is capitalised words and
 * ends the sentence or clause, which leaves out clue-scroll conditions ("...in Handelmort Mansion
 * when completing a clue"), the Wilderness (handled elsewhere) and "members worlds". "Black robes are
 * not dropped in the Forgotten Cemetery" (NOT_DROPPED_NOTE) bars a place, and a row can have several.
 * The boxes for each place are in data/drop-locations.json.
 */
const NOT_DROPPED_NOTE = /\b[Nn]ot drop(?:ped)? in (?:the )?([A-Z][\w']*(?: (?:of |the )?[A-Z][\w']*)*)(?:[.,]|$)/;
const LOCATION_NOTE = /[Oo]nly dropped (?:in|by [^.,]*?\b(not )?(?:on|in|within)) (?:the )?([A-Z][\w']*(?: (?:of |the )?[A-Z][\w']*)*)(?:[.,]|$)/;
/**
 * A Wiki drop subsection that names one of the places with bounds ("Chasm of Fire tertiary"):
 * its rows are drops of that place's monsters only. The greater, black and lesser demons share
 * one table across the world (Catacombs, Chasm, ...), so the section is the only place the
 * export says where the contracts drop. Generic headings ("Tertiary", "Tertiary drops",
 * "Wilderness Slayer tertiary") either do not match or name no place here, and stay unchanged.
 */
const LOCATION_SECTION = /^(.+?) tertiary$/i;
const DROP_LOCATIONS = JSON.parse(fs.readFileSync(path.join(__dirname, "data", "drop-locations.json"), "utf8"));

/** NPC param the cache sets on bosses. */
const NPC_BOSS_PARAM = 1361;
/** world.json pluginConfig: how many times likelier a boss's rare drops are (1, the default, is OSRS). */
const BOSS_RARE_MULTIPLIER_CONFIG = "NpcDrops:bossRareMultiplier";
/** Unique-section rows more common than 1/10 are ordinary loot (such as essence). */
const SPECIAL_MAX_CHANCE = 1 / 10;
/** A table's own unique rows, which some bosses drop more often than 1/100. */
const UNIQUE_SECTION = /unique/i;
/** Collection-log boss tab and its category/item enum params; Data.CollectionLog uses the same cache schema. */
const BOSS_LOG_STRUCT = 471;
const LOG_CATEGORIES_PARAM = 683;
const LOG_ITEMS_PARAM = 690;

/** One bag per player (Wiki: "Only one looting bag can be in a player's possession at a time"). */
function ownsLootingBag(player) {
  const request = { player, owned: false };
  if (player) pluginApi?.emitCustomEvent("looting-bag:owned", request);
  return request.owned === true;
}

function lootingBagDrops(npc, player) {
  if (!Wilderness.isInLocation(npc?.getLocation?.()) || ownsLootingBag(player)) return false;
  const name = (npc.getCurrentDefinition?.() ?? npc.getDefinition?.())?.getName?.();
  return !LOOTING_BAG_EXCLUDED.has(name);
}

/** npcId -> array of shared table objects (one instance per distinct table) */
const tablesByNpc = new Map();
const tablesById = new Map();
/** shared table name -> [{ itemId, quantity, weight }] */
const sharedTables = new Map();
/** shared table name -> { multiplier, categories: [{ maximum_exclusive, entries }] } for tables the Wiki splits by combat level */
const sharedCategories = new Map();
/** Table rows that produced a drop, keyed by the drop object. */
const rolledEntries = new WeakMap();

let itemOnGroundManager = null;
let pluginApi = null;
/** NPCs `npc-drop-overrides.json` marks as bosses the cache does not flag. */
let bossNpcIds = new Set();
let bossUniqueItemIds = null;
let unusableSubtableRows = 0;
let conditionalTertiarySkipped = 0;

function definitionPath(fileName) {
  return path.join(GameConstants.DEFINITIONS_DIRECTORY, fileName);
}

function readJson(fileName) {
  const file = definitionPath(fileName);
  if (!fs.existsSync(file)) {
    return null;
  }
  return JSON.parse(fs.readFileSync(file, "utf8"));
}

/** `"3/128"` -> weight 3. Text rarities ("Common") have no numeric form and are skipped. */
function parseSharedRarity(raw) {
  if (typeof raw !== "string") {
    return null;
  }
  const match = /^(\d+)\s*\/\s*(\d+)$/.exec(raw.trim());
  if (!match) {
    return null;
  }
  const weight = Number(match[1]);
  const outOf = Number(match[2]);
  return outOf > 0 && weight > 0 ? { weight, outOf } : null;
}

function parseQuantityRaw(raw) {
  if (typeof raw !== "string") {
    return null;
  }
  const single = /^(\d+)$/.exec(raw.trim());
  if (single) {
    const value = Number(single[1]);
    return [value, value];
  }
  const range = /^(\d+)\s*[-–]\s*(\d+)$/.exec(raw.trim());
  if (range) {
    return [Number(range[1]), Number(range[2])];
  }
  return null;
}

function isNotedQuantity(raw) {
  return typeof raw === "string" && /\(noted\)/i.test(raw);
}

/**
 * npc-drop-overrides.json on top of the dump: NPCs removed or added, entries added to tables, sections or items taken out, and
 * shared tables the dumper doesn't export. Where the dump already has an NPC or shared table, the
 * dump's wins, so a dumper that learns to export it makes the override a no-op.
 */
function applyOverrides(dump, subtables, overrides) {
  for (const id of Object.keys(overrides.removeNpcs ?? {})) delete dump.npcs[id];
  for (const [id, npc] of Object.entries(overrides.addNpcs ?? {})) {
    if (id === "$comment") continue;
    const existing = dump.npcs[id];
    if (!existing) {
      dump.npcs[id] = npc;
      continue;
    }
    // The dump maps this NPC but not every table the override names: the dumper exports each
    // dropversion table of a page and maps only one of them (the zombie pirates' Medium
    // Wilderness Diary table). Append the missing ones; the dump's own order stays first, so
    // the default table is unchanged.
    existing.tables ??= [];
    for (const table of npc.tables ?? []) {
      if (!existing.tables.includes(table)) existing.tables.push(table);
    }
  }
  for (const [tableId, change] of Object.entries(overrides.tables ?? {})) {
    const table = dump.tables[tableId];
    if (!table) {
      console.error(`[NpcDrops] npc-drop-overrides.json changes unknown table '${tableId}'`);
      continue;
    }
    for (const [key, field] of [["addEntries", "entries"], ["addTertiary", "tertiary"]]) {
      for (const entry of change[key] ?? []) {
        table[field] ??= [];
        if (!table[field].some((existing) => existing.item_id === entry.item_id)) table[field].push(entry);
      }
    }
    // Rows the Wiki lists with a condition their own plugin asks before it drops them.
    const left = new Set(change.removeItems ?? []);
    if (left.size > 0) {
      for (const field of ["entries", "tertiary"]) {
        if (table[field]) table[field] = table[field].filter((entry) => !left.has(entry.item_id));
      }
    }
    // Sections the Wiki lists on the page but that are not this table's normal kill (a boss's
    // contract rewards, say): left out of every roll.
    const removed = new Set(change.removeSections ?? []);
    if (removed.size > 0) {
      for (const field of ["entries", "tertiary"]) {
        if (table[field]) table[field] = table[field].filter((entry) => !removed.has(entry.section));
      }
    }
  }
  for (const [name, table] of Object.entries(overrides.subtables ?? {})) subtables[name] ??= table;
}

/** `[min, max]`, equal for a fixed amount; both must fit an item stack. */
function isDropQuantity(quantity) {
  return Array.isArray(quantity) && quantity.length === 2
    && Number.isInteger(quantity[0]) && quantity[0] >= 1
    && Number.isInteger(quantity[1]) && quantity[1] >= quantity[0] && quantity[1] <= MAX_STACK;
}

/**
 * A world's own edits, saved by the browser host's NPC Drops tab to npc-drops-custom.json and
 * absent everywhere else. New saves replace complete tables by name; old index-based saves
 * remain supported. Both run before applyOverrides changes the arrays.
 */
function applyCustomDrops(dump, custom) {
  for (const [tableId, edits] of Object.entries(custom.tables ?? {})) {
    if (edits?.replacement !== undefined) {
      const table = edits.replacement;
      if (!table || typeof table !== "object" || Array.isArray(table) ||
          ["entries", "tertiary"].some(field => table[field] !== undefined &&
            (!Array.isArray(table[field]) || table[field].some(row => !row || typeof row !== "object" || Array.isArray(row))))) {
        console.error(`[NpcDrops] invalid saved table '${tableId}'; using the default`);
        continue;
      }
      // Clone: runtime corrections must never mutate the world's saved definition.
      dump.tables[tableId] = structuredClone(table);
      continue;
    }
    const table = dump.tables[tableId];
    if (!table) {
      console.error(`[NpcDrops] npc-drops-custom.json changes unknown table '${tableId}'`);
      continue;
    }
    for (const [key, patch] of Object.entries(edits.setEntries ?? {})) {
      const match = /^(entries|tertiary):(\d+)$/.exec(key);
      const entry = match ? table[match[1]]?.[Number(match[2])] : undefined;
      if (!entry) continue;
      if (Number.isFinite(patch.weight) && patch.weight > 0) entry.weight = patch.weight;
      if (Number.isFinite(patch.out_of) && patch.out_of > 0) entry.out_of = patch.out_of;
      if (Number.isFinite(entry.weight) && entry.out_of > 0) entry.rarity = entry.weight / entry.out_of;
      if (isDropQuantity(patch.quantity)) {
        entry.quantity = patch.quantity;
        // rollQuantity prefers these over `quantity`, so the edit would never roll.
        delete entry.quantity_alternatives;
        delete entry.quantity_selection;
      }
    }
    for (const field of ["entries", "tertiary"]) {
      const removed = new Set((edits.removeEntries ?? []).filter((row) => row?.field === field).map((row) => row.index));
      if (removed.size > 0 && table[field]) table[field] = table[field].filter((_entry, index) => !removed.has(index));
    }
    for (const [key, field] of [["addEntries", "entries"], ["addTertiary", "tertiary"]]) {
      for (const entry of edits[key] ?? []) {
        table[field] ??= [];
        if (!table[field].some((existing) => existing.item_id === entry.item_id)) table[field].push(entry);
      }
    }
  }
}

/**
 * The row's Wiki quest condition, or null. The export has no field for it yet, so it is parsed
 * out of the row's note and cached on the entry.
 */
function questRequirement(entry) {
  if (entry.quest_requirement !== undefined) return entry.quest_requirement;
  let requirement = null;
  for (const note of entry.notes || []) {
    const match = QUEST_REQUIREMENT_NOTE.exec(note);
    if (match) {
      requirement = { key: match[1], mode: match[2] };
      break;
    }
  }
  // The dump names a quest only when its title is a known quest page, so a Wiki gate on a subquest
  // can arrive as prose alone. These items are gated by id, whatever the note says.
  requirement ??= QUEST_REQUIREMENT_BY_ITEM.get(entry.item_id) ?? null;
  return entry.quest_requirement = requirement;
}

/** The place a row is limited to, as { place, not }, or null; the first of several. */
function locationRequirement(entry) {
  return locationRequirements(entry)[0] ?? null;
}

/** Every place a row is limited to or barred from, as { place, not }. Cached on the entry like the quest requirement. */
function locationRequirements(entry) {
  if (entry.location_requirements !== undefined) return entry.location_requirements;
  const found = [];
  for (const note of entry.notes || []) {
    const match = LOCATION_NOTE.exec(note);
    const place = match?.[2] ?? NOT_DROPPED_NOTE.exec(note)?.[1];
    if (place && !place.startsWith("Wilderness")) found.push({ place, not: !match || !!match[1] });
  }
  if (!found.length) {
    const match = LOCATION_SECTION.exec(String(entry.section ?? "").trim());
    if (match && DROP_LOCATIONS[match[1]]?.boxes?.length) found.push({ place: match[1], not: false });
  }
  return entry.location_requirements = found;
}

/** Whether the NPC stands where all the row's places say (or, for "not on", elsewhere). */
function inRequiredLocation(entry, npc) {
  return locationRequirements(entry).every((requirement) => meetsLocation(requirement, npc));
}

function meetsLocation(requirement, npc) {
  const boxes = DROP_LOCATIONS[requirement.place]?.boxes;
  if (!boxes) {
    if (!unknownConditionTypes.has(requirement.place)) {
      unknownConditionTypes.add(requirement.place);
      console.warn(`[NpcDrops] no bounds for the drop place '${requirement.place}'; its rows are not limited`);
    }
    return true;
  }
  const at = npc?.getLocation?.();
  const inside = !!at && boxes.some(([x1, y1, x2, y2]) => at.getX() >= x1 && at.getX() <= x2 && at.getY() >= y1 && at.getY() <= y2);
  return inside !== requirement.not;
}

/** Whether the player had Peter turn this fossil off (docs/fossil-drop-toggles.md); anything else is never off. */
function fossilTurnedOff(entry, player) {
  const request = { player, itemId: entry.item_id, blocked: false };
  pluginApi?.emitCustomEvent("fossil-island:fossil-drop", request);
  return request.blocked === true;
}

/** The table without the rows limited to a place the NPC is not in. */
function withoutOtherLocations(table, npc) {
  const rows = (field) => (table[field] || []).filter((entry) => inRequiredLocation(entry, npc));
  const entries = rows("entries");
  const tertiary = rows("tertiary");
  // An exclusive group states each row's own chance, so a row left out for another place leaves the rest as they are
  // (the ancient zygomite's fossils are the island's only).
  const groups = (table.tertiary_groups || []).map((group) => ({ ...group, entries: (group.entries || []).filter((entry) => inRequiredLocation(entry, npc)) }));
  const groupRows = (list) => list.reduce((sum, group) => sum + (group.entries || []).length, 0);
  return entries.length === (table.entries || []).length && tertiary.length === (table.tertiary || []).length
    && groupRows(groups) === groupRows(table.tertiary_groups || [])
    ? table
    : { ...table, entries, tertiary, ...(table.tertiary_groups ? { tertiary_groups: groups.filter((group) => group.entries.length > 0) } : {}) };
}

const isMainRow = (entry) => !entry.always && !entry.pre_roll && !entry.separate_roll;

/** The Wiki quest keys of the main-table and guaranteed rows a quest's completion decides, as this server's quest keys. */
const ROW_QUESTS = new Map([
  ["quest_monkeymadness2", "monkey_madness_ii"],
  ["quest_observatoryquest", "observatory_quest"],
  ["quest_fremenniktrials", "fremennik_trials"],
  ["quest_thebloodmoonrises", "the_blood_moon_rises"],
]);
/** The Karamjan monkeys' two remains, which the export tells apart only by these notes: bones until the quest is started, the corpse from then on. */
const MONKEY_REMAINS_NOTE = /^Monkey (bones|corpses) are dropped (before|during and after) Tai Bwo Wannai Trio\.$/;
const SPEAR_OR_HASTA_NOTE = /^Players who have not completed Barbarian training will receive the spear instead of the hasta\.$/i;

/**
 * The table as the killer's tile makes it, for a monster that died on `location`. The sea snakes give herbs and seeds
 * only to a player on their south-west tile as the loot is rolled, out of the slots that otherwise hold 44 coins
 * (Wiki Fun Facts 2022, day 21; docs/npc-drops.md).
 */
function withSouthWestTile(table, player, location) {
  const tile = table.south_west_tile;
  if (!tile || !pluginApi.core.Location.isSameTile(player?.getLocation?.(), location)) return table;
  const { item_id: itemId, quantity } = tile.in_place_of;
  const taken = tile.entries.reduce((sum, entry) => sum + entry.weight, 0);
  const replaced = (entry) => isMainRow(entry) && entry.item_id === itemId && String(entry.quantity) === String(quantity);
  return { ...table, entries: [...table.entries.map((entry) => (replaced(entry)
    ? { ...entry, weight: Math.max(0, entry.weight - taken) } : entry)), ...tile.entries] };
}

/**
 * The table without the main rows this player cannot get. The Wiki lists both sides of a choice on the same slots:
 * a dragon's coins before Monkey Madness II and dragon javelin tips after it, a spear before the smithing part of
 * Barbarian Training and a hasta after it. Rolled side by side they would take twice their slots, so the other
 * side goes before the roll. Without its other side a row leaves an empty slot. An unanswered question keeps the row.
 * A guaranteed row can wait for a quest too (the ancient feral vyre's vampyre dust, a Karamjan monkey's bones or corpse; on a free world only the bones).
 */
function withoutOtherPlayers(table, player) {
  if (!player || !pluginApi) return table;
  const answers = new Map();
  const ask = (name, event) => {
    const key = event.key ?? name;
    if (!answers.has(key)) {
      const request = { player, complete: null, ...event };
      pluginApi.emitCustomEvent(name, request);
      answers.set(key, name === "quest:is-started" ? request.started : request.complete);
    }
    return answers.get(key);
  };
  const obtainable = (entry) => {
    if (!isMainRow(entry) && !entry.always) return true;
    const quest = questRequirement(entry);
    const key = ROW_QUESTS.get(quest?.key);
    let complete = null, wanted = true;
    if (key && /^Requires(Not)?Completed$/.test(quest.mode)) {
      complete = ask("quest:is-complete", { key });
      wanted = quest.mode === "RequiresCompleted";
    } else if ((entry.notes || []).some((note) => SPEAR_OR_HASTA_NOTE.test(note))) {
      complete = ask("barbarian-training:sections-complete", { sections: ["smithing"] });
      wanted = / hasta$/i.test(entry.name || "");
    } else {
      const remains = (entry.notes || []).map((note) => MONKEY_REMAINS_NOTE.exec(note)).find(Boolean);
      if (remains) {
        // A free world never has the members-only corpse (Wiki: Monkey corpse): its monkeys leave bones, whatever the quest says.
        complete = pluginApi.core.WorldDefinition?.isMembersWorld?.() === false ? false : ask("quest:is-started", { key: "tai_bwo_wannai_trio" });
        wanted = remains[2] !== "before";
      }
    }
    return typeof complete !== "boolean" || complete === wanted;
  };
  const entries = (table.entries || []).filter(obtainable);
  return entries.length === (table.entries || []).length ? table : { ...table, entries };
}

function applyWikiCorrections(tableById) {
  // Brimstone and Larran's keys drop from Konar's and Krystilia's task kills at a chance set by
  // the monster's combat level (plugins/skills/slayer/Keys.Slayer.js). The Wiki lists them on
  // some tables as "Always" (Konar task bonus) or a fixed rate, which dropped them on any kill. The Slayer's
  // enchantment is Krystilia's too, by hitpoints; the export has it for the level 130 bandit and the ent alone.
  for (const table of Object.values(tableById)) {
    for (const field of ["entries", "tertiary"]) {
      if (table[field]) table[field] = table[field].filter((entry) => !SLAYER_TASK_DROPS.has(entry.item_id));
    }
  }
  // Each bronze piece survives on its own 9/10 roll (Wiki: 72.9% to get all three back); the
  // export flattened them into one 27-slot roll that always returns exactly one piece.
  for (const entry of tableById.animated_bronze_armour?.entries || []) {
    if (entry.section === "Armour") {
      Object.assign(entry, { separate_roll: true, weight: 9, out_of: 10 });
    }
  }
  // Zulrah: two rolls on its table per kill, tertiary drops excluded (Wiki, Drops).
  if (tableById.zulrah) {
    tableById.zulrah.rolls = 2;
  }
  // Vorkath: two rolls on its table per kill, tertiary drops excluded (Wiki, Drops).
  if (tableById.vorkath) {
    tableById.vorkath.rolls = 2;
  }
  correctMadAngel(tableById.mad_angel);
  correctSkotizo(tableById.skotizo);
  correctAmoxliatl(tableById.amoxliatl);
  correctAlchemicalHydra(tableById.alchemical_hydra);
  correctAraxxor(tableById.araxxor);
  correctPhantomMuspah(tableById.phantom_muspah);
  // Branda and Eldric roll their table twice per kill (Wiki, rolls=2). A world's own whole-table copy can lack the count, and the uniques' once_per_kill.
  for (const id of ROYAL_TITANS_TABLES) {
    const table = tableById[id];
    if (!table) continue;
    table.pre_roll_replaces_rolls = true;
    if (table.rolls == null) table.rolls = 2;
    for (const e of table.entries ?? []) if (e.pre_roll) e.once_per_kill ??= true;
  }
  const kalphiteQueen = tableById.kalphite_queen;
  if (!kalphiteQueen) {
    return;
  }
  for (const entry of kalphiteQueen.entries || []) {
    if (KALPHITE_QUEEN_NOTED_ITEMS.has(entry.item_id)) {
      entry.noted = true;
    }
    if (entry.section === "Consumables") {
      entry.roll_group = "kalphite_queen_consumable";
    }
  }
}

/**
 * Branda and Eldric (Wiki, Pre-roll): "If no unique item is received, then two standard drops are rolled instead." In
 * rsprox 235/03398 and 235/03402 (Grid Master) 23 of 23 looted uniques came with no standard drop, only an elite clue
 * beside one of them.
 */
const ROYAL_TITANS_TABLES = ["branda_the_fire_queen", "eldric_the_ice_king"];

const MAD_ANGEL_TELEPORT = 34033;
const MAD_ANGEL_SUPPLY_FISH = new Set([385, 32328]);
/** Super combat potion(3), raw monkfish, emerald and sapphire: "(noted)" on the Wiki, lost by the export. */
const MAD_ANGEL_NOTED = new Set([12697, 7944, 1605, 1607]);
const MAD_ANGEL_SUPPLY_BONUS = [
  { item_id: 141, name: "Prayer potion(2)", quantity: [1, 1] },
  { item_id: 12701, name: "Super combat potion(1)", quantity: [1, 1] },
];

/**
 * The Mad Angel (Wiki, Drops): the Ardeaglais teleport pre-roll is 1/25; and a supply batch
 * (16/150) is either sharks or yellowfins, bundled with a prayer potion(2) and a super combat
 * potion(1) - the export listed the four as separate rolls on a 182 table. The sunstone crystal
 * stays on its 100% table (Fallen From Grace's kill dropped it, rsprox P2 tick 431), gated by
 * QUEST_REQUIREMENT_BY_ITEM to the kills that owe one.
 */
function correctMadAngel(table) {
  if (!table) return;
  table.entries = (table.entries || []).filter((entry) =>
    !(entry.section === "Supply batch" && !MAD_ANGEL_SUPPLY_FISH.has(entry.item_id)));
  for (const entry of table.entries) {
    if (entry.item_id === MAD_ANGEL_TELEPORT) entry.out_of = 25;
    if (entry.section === "Supply batch") entry.bonus_drops = MAD_ANGEL_SUPPLY_BONUS;
    if (MAD_ANGEL_NOTED.has(entry.item_id)) entry.noted = true;
    if (Number.isInteger(entry.out_of) && entry.out_of === table.main_max_roll) entry.out_of = 150;
  }
  table.main_max_roll = 150;
}

const SKOTIZO_TOTEMS = new Set([19679, 19681, 19683, 19685]);
/** Skotizo's main roll, ten times the Wiki's 100 so that his gem sub-table's rows stay whole numbers. */
const SKOTIZO_MAIN_ROLL = 1000;

/**
 * Skotizo (Wiki, Drops): one guaranteed roll of the ancient shard table (75/15/5/4/1 in 100) on
 * top of a main table out of 100 - the export folded the shards into the main roll out of 199.
 * The main table's own 1/100 calls his gem sub-table: 9/10 ten noted uncut dragonstones, 1/10 an
 * uncut onyx (Mod Ash, 3 January 2021, quoted on the Wiki page). The export rolls the two gems
 * beside the main roll, so a kill could drop a gem with a main item and 1 main roll in 100 dropped
 * nothing. Out of 1,000 the gems go back into the main roll: each 7/100 row 70, the shield left
 * half 10, the dragonstones 9 and the onyx 1.
 * His totem table (4/128: a whole totem or the piece the player lacks) is the Skotizo plugin's,
 * so the four flat totem tertiaries go.
 */
function correctSkotizo(table) {
  // Already corrected: scaling the weights again would make each row ten times likelier.
  if (!table || table.main_max_roll === SKOTIZO_MAIN_ROLL) return;
  const scale = SKOTIZO_MAIN_ROLL / 100;
  for (const entry of table.entries || []) {
    if (entry.section === "Ancient shards") {
      Object.assign(entry, { separate_roll: true, roll_group: "skotizo_shards", out_of: 100 });
    } else if (entry.section === "Gemstones") {
      // The export's 9/1000 and 1/1000 are the sub-table's effective rates: rows of the main roll.
      delete entry.separate_roll;
      entry.out_of = SKOTIZO_MAIN_ROLL;
    } else if (Number.isInteger(entry.out_of) && entry.out_of === table.main_max_roll) {
      Object.assign(entry, { weight: entry.weight * scale, out_of: SKOTIZO_MAIN_ROLL });
    }
  }
  table.main_max_roll = SKOTIZO_MAIN_ROLL;
  table.tertiary = (table.tertiary || []).filter((entry) => !SKOTIZO_TOTEMS.has(entry.item_id));
}

/**
 * Amoxliatl (Wiki, Drops): two rolls on her table plus one frozen tear roll per kill. The
 * export lists the tears' three amounts as separate rolls of their own (6/10, 3/10, 1/10); they
 * are one roll of 10, made once per kill rather than with each main roll.
 */
function correctAmoxliatl(table) {
  if (!table) return;
  table.rolls = 2;
  for (const entry of table.entries || []) {
    if (entry.section === "Frozen tears") Object.assign(entry, { roll_group: "amoxliatl_tears", once_per_kill: true });
  }
}

/** Hydra's eye, fang and heart: the brimstone ring's pieces. */
const HYDRA_RING_PIECES = new Set([22973, 22971, 22969]);
/** The piece roll itself, before the other uniques' misses (Wiki formula above). */
const HYDRA_RING_PIECE_ROLL = 180;

/**
 * Two rolls per kill; the first can hit the unique pre-roll, the second is always on the standard
 * table (Wiki, Drops). The Wiki's note on the uniques: they are rolled in succession, the ring
 * piece last, and "a brimstone ring piece rate follows the formula 1/(180 / (1999/2000 x 1999/2000 x
 * 999/1000 x 511/512 x 511/512)) = 1/181.07": the piece's own roll is 1/180, the other uniques'
 * misses make it 1/181.07 a kill. "The order in which players receive the items is: Hydra's eye,
 * Hydra's fang and finally Hydra's heart." The export lists each piece as its own 1/181.1 pre-roll
 * (the effective rate), which makes any piece 3/181; they are one 1/180 roll, and the Hydra's
 * plugin hands over the piece next in that order ("npc-drops:roll").
 */
function correctAlchemicalHydra(table) {
  if (!table) return;
  table.rolls = 2;
  const pieces = [];
  for (const entry of table.entries || []) {
    if (!entry.pre_roll) continue;
    entry.once_per_kill = true;
    if (HYDRA_RING_PIECES.has(entry.item_id)) pieces.push(entry);
  }
  if (pieces.length !== HYDRA_RING_PIECES.size) return;
  for (const entry of pieces) {
    Object.assign(entry, {
      roll_group: "alchemical_hydra_ring_piece",
      group_access_weight: 1,
      group_access_out_of: HYDRA_RING_PIECE_ROLL,
      weight: 1,
      out_of: pieces.length,
    });
  }
}

/** Noxious point, blade, pommel. */
const ARAXXOR_HALBERD_PIECES = new Set([29790, 29792, 29794]);

/**
 * Araxxor (Wiki, Drops): "The rate to receive any halberd piece is 1/200. Players will not receive
 * duplicate pieces until each full set is obtained." The export lists each of the three pieces as
 * its own 1/200 separate roll, which makes any piece 3/200 and can hand out two or three in one
 * kill. They are the rows of one 1/200 roll (the 3/4 piece side of the 1/150 unique table, beside
 * the 1/600 araxyte fang); the corpse hands over the piece the player lacks.
 */
function correctAraxxor(table) {
  if (!table) return;
  for (const entry of table.entries || []) {
    if (ARAXXOR_HALBERD_PIECES.has(entry.item_id)) {
      Object.assign(entry, { separate_roll: true, roll_group: "araxxor_halberd_piece", weight: 1, out_of: 600 });
    }
  }
}

const MUSPAH_UNIQUE = "phantom_muspah_unique";
/** The supplies' three choices: super restore or prayer potion, ancient brew or ranging potion, shark or summer pie. */
const MUSPAH_SUPPLIES = [[3026, 139], [26342, 169], [385, 7218]];
/** Kwuarm, dwarf weed, cadantine, lantadyme: the combat herb table's rows. */
const MUSPAH_HERBS = new Set([213, 217, 215, 2485]);

/**
 * The Phantom Muspah (Wiki, Drops). A kill has one roll of 100 among the uniques, whose rows fill it, and "two rolls on
 * the Phantom Muspah's secondary drop table". "There is a 2/9 chance to roll the supplies table. It replaces one of the
 * normal loot rolls" and gives three items, one of each pair in MUSPAH_SUPPLIES. Every recorded kill (Leagues worlds)
 * has one unique, and nearly all then two regular items, or one with the three supplies (rsprox 227/01767, 235/03329).
 * The export has every unique, supply and combat herb as a separate roll and the main table once, over 940: the page's
 * 235 in quarters, for the shark table's 3.75. The shared 5/235 combat herb access is part of the main roll, which then
 * fills it.
 * The two larger essence amounts come in multiples of 5 and 10 (Wiki, and every recorded amount).
 */
function correctPhantomMuspah(table) {
  // Already corrected: the supplies' own rows are gone.
  if (!table || (table.entries || []).some((entry) => entry.roll_group === MUSPAH_UNIQUE)) return;
  const supplies = MUSPAH_SUPPLIES.map((pair) => pair.map((id) =>
    table.entries.find((entry) => entry.section === "Supplies" && entry.item_id === id)));
  if (supplies.flat().some((entry) => !entry)) return;
  table.rolls = 2;
  table.entries = table.entries.filter((entry) => entry.section !== "Supplies");
  for (const entry of table.entries) {
    if (entry.section === "Unique") {
      Object.assign(entry, { roll_group: MUSPAH_UNIQUE, once_per_kill: true });
      if (entry.quantity[0] === 885) entry.quantity_step = 5;
      if (entry.quantity[0] === 1970) entry.quantity_step = 10;
    } else if (entry.section === "Herbs" && MUSPAH_HERBS.has(entry.item_id)) {
      delete entry.separate_roll;
      Object.assign(entry, { weight: entry.weight * table.main_max_roll / entry.out_of, out_of: table.main_max_roll });
    }
  }
  const [restores, potions, foods] = supplies;
  const bundle = ({ item_id, name, quantity }) => ({ item_id, name, quantity });
  for (const restore of restores) for (const potion of potions) for (const food of foods) {
    table.entries.push({
      ...bundle(restore),
      section: "Supplies",
      pre_roll: true,
      once_per_kill: true,
      roll_group: "phantom_muspah_supplies",
      group_access_weight: 2,
      group_access_out_of: 9,
      weight: 1,
      out_of: 8,
      bonus_drops: [bundle(potion), bundle(food)],
    });
  }
}

function loadDrops() {
  tablesByNpc.clear();
  tablesById.clear();
  sharedTables.clear();
  sharedCategories.clear();
  bossUniqueItemIds = null;
  unusableSubtableRows = 0;

  const dump = readJson(DROPS_FILE);
  if (!dump || !dump.npcs) {
    return { npcs: 0, tables: 0, shared: 0 };
  }

  // Tables are stored once and referenced by id, so the same table shared by 40 npc ids is one
  // object rather than 40 copies.
  const tableById = dump.tables;
  if (!tableById) {
    console.error(
      "[NpcDrops] npc-drops.json has no `tables` section — regenerate it with the wiki dumper."
    );
    return { npcs: 0, tables: 0, shared: 0, unusableSubtableRows: 0 };
  }
  const subtables = readJson(SUBTABLES_FILE) || {};
  const overrides = readJson(OVERRIDES_FILE) || {};
  applyCustomDrops(dump, readJson(CUSTOM_FILE) || {});
  applyOverrides(dump, subtables, overrides);
  bossNpcIds = new Set(
    Object.keys(overrides.bossNpcs ?? {}).map(Number).filter(Number.isInteger),
  );
  applyWikiCorrections(tableById);
  for (const table of Object.values(tableById)) {
    if (typeof table.table_id === "string") tablesById.set(table.table_id, table);
  }

  // The source gives no distribution for these rows; keep this assumption visible.
  const assumedQuantityRows = Object.values(tableById).reduce((count, table) => count +
    [...(table.entries || []), ...(table.tertiary || [])]
      .filter(entry => entry.quantity_selection === "unknown").length, 0);
  if (assumedQuantityRows > 0) {
    console.log(`[NpcDrops] ${assumedQuantityRows} rows roll uniformly among their listed quantities (assumed distribution)`);
  }

  for (const [npcId, npc] of Object.entries(dump.npcs)) {
    const id = Number(npcId);
    if (!Number.isInteger(id) || !Array.isArray(npc.tables) || npc.tables.length === 0) {
      continue;
    }
    const resolved = [];
    for (const ref of npc.tables) {
      const table = tableById[ref];
      if (table) {
        resolved.push(table);
      } else {
        console.error(`[NpcDrops] npc ${id} references unknown drop table '${ref}'`);
      }
    }
    if (resolved.length > 0) {
      tablesByNpc.set(id, resolved);
      if (isBoss(id)) for (const table of resolved) table.boss = true;
    }
  }
  const tableCount = Object.keys(tableById).length;

  const sharedRows = (rows) => {
    const entries = [];
    for (const entry of rows || []) {
      const rarity = parseSharedRarity(entry.rarity_raw);
      if (!rarity) {
        unusableSubtableRows++;
        continue;
      }
      // A row is one of: a nested table (the rare drop table rolls the gem table on 20/128),
      // an empty slot, or an item. Only the last needs an id.
      if (entry.location_talisman === true) {
        entries.push({ locationTalisman: true, weight: rarity.weight, outOf: rarity.outOf });
      } else if (entry.shared_table) {
        entries.push({ ref: entry.shared_table, weight: rarity.weight, outOf: rarity.outOf });
      } else if (entry.nothing) {
        entries.push({ nothing: true, weight: rarity.weight, outOf: rarity.outOf });
      } else if (Number.isInteger(entry.item_id)) {
        entries.push({
          itemId: entry.item_id,
          sourceName: entry.name,
          quantity: parseQuantityRaw(entry.quantity_raw) || [1, 1],
          noted: isNotedQuantity(entry.quantity_raw),
          weight: rarity.weight,
          outOf: rarity.outOf,
        });
      } else {
        unusableSubtableRows++;
      }
    }
    return entries;
  };

  for (const [name, table] of Object.entries(subtables)) {
    if (SeedCategories.validCategories(table)) {
      // Each category is its own pool with its own denominator, selected per kill by combat level.
      const categories = table.categories.map((category) => ({
        maximum_exclusive: category.maximum_exclusive,
        entries: sharedRows(category.entries),
      }));
      sharedCategories.set(name, { multiplier: table.combat_level_multiplier, categories });
      sharedTables.set(name, categories.flatMap((category) => category.entries));
      continue;
    }
    const entries = sharedRows(table.entries);
    if (entries.length > 0) {
      sharedTables.set(name, entries);
    }
  }

  return {
    npcs: tablesByNpc.size,
    tables: tableCount,
    shared: sharedTables.size,
    unusableSubtableRows,
    assumedQuantityRows,
  };
}

function randomInt(bound) {
  return Math.floor(Math.random() * bound);
}

const unknownConditionTypes = new Set();

/**
 * Whether a source-stated quantity condition holds for this kill. `context` is the kill
 * context plugins filled through npc-drops:context; a flag nobody set is false, so the
 * source's first-listed quantity applies.
 */
function conditionHolds(condition, context) {
  if (!condition || !context) return false;
  switch (condition.type) {
    case "perfect_kill":
      return context.perfectKill === true;
    case "bounty_task":
      return typeof context.bountyTask === "string" &&
        context.bountyTask.toLowerCase() === String(condition.monster || "").toLowerCase();
    case "preferred_method":
      return context.preferredMethodLocation === condition.location;
    default:
      if (!unknownConditionTypes.has(condition.type)) {
        unknownConditionTypes.add(condition.type);
        console.warn(`[NpcDrops] unknown quantity condition type '${condition.type}' never applies`);
      }
      return false;
  }
}

/**
 * The quantity alternative this kill awards. The export lists the source's quantities in
 * order with the conditions it states; the first alternative is the default. Rows whose
 * source publishes no rule (`quantity_selection: "unknown"`) roll uniformly among the listed
 * quantities: an assumed distribution, counted at load.
 */
function chooseAlternative(entry, context) {
  const alternatives = entry.quantity_alternatives;
  if (!Array.isArray(alternatives) || alternatives.length === 0) return null;
  if (entry.quantity_selection === "unknown") return alternatives[randomInt(alternatives.length)];
  for (const alternative of alternatives.slice(1)) {
    if (conditionHolds(alternative.condition, context)) return alternative;
  }
  return alternatives[0];
}

function rollQuantity(entry, context = null) {
  const alternative = chooseAlternative(entry, context);
  const quantity = alternative
    ? alternative.quantity
    : Array.isArray(entry.quantity) ? entry.quantity : parseQuantityRaw(entry.quantity_raw);
  if (!quantity || quantity.length === 0) {
    return 1;
  }
  const [min, max] = [quantity[0], quantity[quantity.length - 1]];
  if (!Number.isInteger(min) || !Number.isInteger(max) || max < min) {
    return 1;
  }
  const step = Number.isInteger(entry.quantity_step) && entry.quantity_step > 0 ? entry.quantity_step : 1;
  return min + step * randomInt(Math.floor((max - min) / step) + 1);
}

/** Independent `weight / out_of` chance, `multiplier` times as likely. */
function hits(entry, multiplier = 1) {
  const outOf = Number(entry.out_of);
  if (!Number.isInteger(outOf) || outOf <= 0) {
    return false;
  }
  // Fractional weights are allowed (npc-drops-custom.json, #1749): a 2.5/400 row is 2.5, not 1.
  const weight = Number.isFinite(entry.weight) && entry.weight > 0 ? entry.weight : 1;
  return Math.random() * outOf < Math.min(outOf, weight * multiplier);
}

function isBoss(npcId) {
  if (npcId === null || npcId === undefined || npcId === "") return false;
  const id = Number(npcId);
  if (!Number.isInteger(id) || id < 0) return false;
  if (bossNpcIds.has(id)) return true;
  return Number.isInteger(pluginApi?.core?.CacheDefinitions?.getNpc(id)?.params?.get?.(NPC_BOSS_PARAM));
}

/** Boss uniques whose Wiki drop section is ordinary equipment (the Dagannoth rings, for example). */
function isBossLogItem(itemId) {
  if (!bossUniqueItemIds) {
    const { CacheDefinitions } = pluginApi.core;
    const items = new Set();
    const categories = CacheDefinitions.getStructParams(BOSS_LOG_STRUCT).get(LOG_CATEGORIES_PARAM);
    for (const category of CacheDefinitions.getEnumValues(Number(categories)).values()) {
      const itemEnum = CacheDefinitions.getStructParams(Number(category)).get(LOG_ITEMS_PARAM);
      for (const item of CacheDefinitions.getEnumValues(Number(itemEnum)).values()) items.add(Number(item));
    }
    bossUniqueItemIds = items;
  }
  return bossUniqueItemIds.has(itemId);
}

function isUniqueItem(entry) {
  if (!Number.isInteger(entry.item_id) || entry.always || entry.shared_table || entry.nothing) return false;
  return UNIQUE_SECTION.test(entry.section || "") || isBossLogItem(entry.item_id);
}

/** Rarity alone does not make supplies, equipment or a shared drop table a boss unique. */
function isUniqueEntry(entry) {
  const outOf = Number(entry.out_of);
  // Fractional weights are allowed (npc-drops-custom.json, #1749): a 2.5/400 row is 2.5, not 1.
  const weight = Number.isFinite(entry.weight) && entry.weight > 0 ? entry.weight : 1;
  const chance = outOf > 0 ? weight / outOf : 0;
  if (!(chance > 0 && chance < SPECIAL_MAX_CHANCE)) return false;
  // An ordered access may contain a pool of uniques; never boost a pool with ordinary supplies.
  return Array.isArray(entry.entries)
    ? entry.entries.length > 0 && entry.entries.every(isUniqueItem)
    : isUniqueItem(entry);
}

/**
 * How many times likelier a rare roll is on a boss table: the world's boss rare multiplier,
 * otherwise 1. Used for independent rolls directly and by rollOnce to split rares out of the
 * weighted main roll (see there for why).
 */
function rareMultiplier(table, entry) {
  if (!table?.boss) return 1;
  const multiplier = Number(pluginApi?.getPluginConfig(BOSS_RARE_MULTIPLIER_CONFIG, 1));
  return Number.isFinite(multiplier) && multiplier > 1 && isUniqueEntry(entry) ? multiplier : 1;
}

/** The NPC's name (its current definition's), or the cache's name for `npcId`, for plugins that boost by source. */
function sourceName(npc, npcId) {
  const name = (npc?.getCurrentDefinition?.() ?? npc?.getDefinition?.())?.getName?.();
  if (name) return String(name);
  const cached = Number.isInteger(npcId) ? pluginApi?.core?.CacheDefinitions?.getNpc?.(npcId)?.name : null;
  return cached ? String(cached) : null;
}

/**
 * What makes this kill's drops likelier, asked once per roll: plugins answer npc-drops:chance
 * { player, npc, npcId, source, rules } by pushing { pattern, multiplier } rules matched against
 * each entry's name (a league's boosted drops), or against an ordered reward stage's key when the
 * row is a whole stage (an awakened boss's rarer unique table). `source` is the NPC's name, or
 * what a npc-drops:roll-table request named. Unlike the tertiary rules these reach every entry:
 * the pre-roll, the main roll, the separate rolls and the tertiary drops.
 */
function chanceRules(player, npc, source) {
  const rules = [];
  if (!player || !pluginApi) return rules;
  pluginApi.emitCustomEvent("npc-drops:chance", { player, npc, npcId: npc?.getId?.() ?? null, source, rules });
  return rules;
}

/**
 * How many times likelier an ordered reward stage is for rules that match its rows by name (a
 * league's boosted drops on a Desert Treasure II boss's uniques): the rows' boosts averaged by
 * their weights, so a stage whose rows are all boosted is that many times as likely, and one
 * boosted row of several raises the stage by its own share only. Rules naming the stage's key
 * (an awakened boss's unique table) are counted on the stage itself.
 */
function stageRowsMultiplier(stage, rules) {
  if (!rules.length) return 1;
  const total = stage.entries.reduce((sum, row) => sum + row.weight, 0);
  const boosted = stage.entries.reduce((sum, row) => sum + row.weight * rulesMultiplier(row, rules), 0);
  return total > 0 ? boosted / total : 1;
}

/** How many times likelier `entry` is on this kill: the world's boss rare multiplier times the matching chance rules. */
function entryMultiplier(table, entry, rules) {
  return rareMultiplier(table, entry) * rulesMultiplier(entry, rules);
}

const WILDERNESS_CLUE = /^clue scroll \((?!beginner\))/i;

/**
 * What makes tertiary drops likelier for this kill, asked once per kill: rules
 * { pattern, multiplier } matched against each entry's name. An imbued ring of wealth doubles
 * clue scrolls in the Wilderness, and plugins answer npc-drops:tertiary-chance
 * { player, npc, npcId, rules } by pushing their own (Mortimer's clue tasks). A rule may instead
 * give `outOf`, a chance of at least 1 in that many for each matching entry, or `guarantee`, one
 * matching entry (the rarest of those `accept(entry)` allows) when none hit (league relics' clue scrolls).
 */
function tertiaryRules(player, npc) {
  const rules = [];
  if (isWearingImbuedRingOfWealth(player) && Wilderness.isInLocation(npc?.getLocation?.())) {
    rules.push({ pattern: WILDERNESS_CLUE, multiplier: 2 });
  }
  pluginApi?.emitCustomEvent("npc-drops:tertiary-chance", { player, npc, npcId: npc?.getId?.(), rules });
  return rules;
}

/**
 * The product of the rules whose pattern matches the entry's name (tertiary rules, chance rules).
 * An ordered reward stage has no name, so its key is matched instead: a plugin can make a whole
 * stage likelier (the awakened Forgotten Four's 3/136 unique table).
 */
function rulesMultiplier(entry, rules) {
  let multiplier = 1;
  let floor = 0;
  const label = entry.name || entry.key || "";
  for (const rule of rules) {
    if (!rule.pattern.test(label)) continue;
    if (Number.isFinite(rule.multiplier)) multiplier *= rule.multiplier;
    // At least 1 in `outOf`: the multiplier that brings this entry's weight/out_of up to it.
    if (rule.outOf > 0) floor = Math.max(floor, Number(entry.out_of) / ((Number.isInteger(entry.weight) ? entry.weight : 1) * rule.outOf));
  }
  return Math.max(multiplier, floor);
}

/**
 * Wiki (Gem drop table, note 4): "The Mega-rare drop table is replaced by a talisman if Legends' Quest is not
 * completed" (Rare drop table: Legends' Quest "IS required to access it via the gem drop table"; the rare drop table's
 * own mega-rare slot needs nothing). The talisman is the gem table's own: "a nature talisman will drop above ground
 * level and a chaos talisman will drop underground" (underground: the map's y + 6400 band).
 */
const GEM_TABLE = "gem";
const MEGA_RARE_TABLE = "megaRare";
const UNDERGROUND_Y = 6400;

function legendsQuestComplete(player) {
  const query = { player, key: "legends_quest", complete: false };
  pluginApi?.emitCustomEvent?.("quest:is-complete", query);
  return query.complete === true;
}

/**
 * The map y a tile stands for. A templated instance sits in a grid of slots outside the real map, and
 * slots from row 22 on are at y 6400+, so its own y says nothing: the chunk it copies says where it is.
 */
function mapY(player) {
  const location = player?.getLocation?.();
  const y = location?.getY?.() ?? 0;
  const area = player?.getPrivateArea?.();
  if (!location || !area?.usesTemplateMap?.() || typeof area.getChunk !== "function" || !area.contains?.(location)) return y;
  const chunk = area.getChunk(location.getZ(), (location.getX() - area.getBaseX()) >> 3, (y - area.getBaseY()) >> 3);
  return chunk ? chunk.sourceChunkY * 8 : y;
}

function locationTalisman(player) {
  const { ItemIdentifiers } = pluginApi.core;
  return mapY(player) >= UNDERGROUND_Y ? ItemIdentifiers.CHAOS_TALISMAN : ItemIdentifiers.NATURE_TALISMAN;
}

/**
 * A shared-table row can carry the amounts one monster takes from it: `quantity_multiplier` [min, max] times
 * every item's own amount (the Wiki's `multiplier=2-3`), and `quantity_overrides` { item name: [min, max] },
 * which state an item's whole amount (`OverrideWatermelonQuantity=30-45`).
 */
function sharedQuantity(entry, scale) {
  const [min, max] = entry.quantity;
  const override = scale?.overrides?.[entry.sourceName];
  if (Array.isArray(override)) return override;
  return Array.isArray(scale?.multiplier) ? [min * scale.multiplier[0], max * scale.multiplier[1]] : [min, max];
}

function wearsRabbitFoot(player) {
  return player?.getEquipment?.()?.getAmount(pluginApi.core.ItemIdentifiers.STRUNG_RABBIT_FOOT) > 0;
}

/** Wiki (Drop table, bird nests): a worn strung rabbit foot takes 5 of the 65 seed nest slots out, as it does for trees. */
function fewerSeedNests(entries) {
  return entries.map((entry) => (entry.sourceName === "Bird nest (seeds)" ? { ...entry, weight: entry.weight - 5 } : entry));
}

/** `ringOfWealth: false` rolls the full pool even with a ring of wealth worn. */
function rollSharedTable(name, player, depth = 0, { ringOfWealth = true, combatLevel = null, sourceEntity = null, scale = null } = {}) {
  // Shared tables reference each other (rare -> gem -> mega-rare), so cap the chain.
  if (depth > 4) {
    return [];
  }
  const split = sharedCategories.get(name);
  const entries = split
    ? SeedCategories.select(split.categories, split.multiplier, combatLevel, randomInt).entries
    : sharedTables.get(name);
  if (!entries || entries.length === 0) {
    return [];
  }
  const pool = ringOfWealth && isWearingRingOfWealth(player) && RING_OF_WEALTH_TABLES.has(name)
    ? entries.filter((entry) => !entry.nothing)
    : name === BIRD_NEST_TABLE && wearsRabbitFoot(player) ? fewerSeedNests(entries) : entries;
  // Published as per-item n/outOf slots sharing one pool, so roll the pool once and walk
  // cumulative weights. A roll past the last slot is a miss, which is the empty part of the pool.
  const outOf = pool === entries
    ? entries[0].outOf
    : pool.reduce((sum, entry) => sum + entry.weight, 0);
  let roll = randomInt(Math.max(1, outOf));
  for (const entry of pool) {
    roll -= entry.weight;
    if (roll < 0) {
      if (entry.nothing) {
        return [];
      }
      if (entry.locationTalisman) {
        return [{ itemId: locationTalisman(sourceEntity ?? player), amount: 1, noted: false }];
      }
      if (entry.ref) {
        if (name === GEM_TABLE && entry.ref === MEGA_RARE_TABLE && !legendsQuestComplete(player)) {
          return [{ itemId: locationTalisman(sourceEntity ?? player), amount: 1, noted: false }];
        }
        return rollSharedTable(entry.ref, player, depth + 1, { ringOfWealth, combatLevel, sourceEntity, scale });
      }
      const [min, max] = sharedQuantity(entry, scale);
      return [{
        itemId: entry.itemId,
        amount: min + randomInt(Math.max(1, max - min + 1)),
        noted: entry.noted === true,
      }];
    }
  }
  return [];
}

function resolveEntry(entry, player, context = null) {
  if (entry.nothing) {
    return [];
  }
  if (entry.shared_table) {
    // A row the Wiki gives several rolls of its shared table (the spectres' herb roll) rolls it that many times.
    const drops = [];
    for (let roll = RollCounts.pick(entry.roll_count_weights, randomInt); roll > 0; roll--) {
      const scale = entry.quantity_multiplier || entry.quantity_overrides
        ? { multiplier: entry.quantity_multiplier, overrides: entry.quantity_overrides } : null;
      drops.push(...rollSharedTable(entry.shared_table, player, 0, { combatLevel: context?.combatLevel ?? null, sourceEntity: context?.sourceEntity ?? null, scale }));
    }
    if (!context?.importedLoot) {
      pluginApi?.emitCustomEvent("npc-drops:shared-rolled", {
        player, npc: context?.sourceEntity ?? null, table: entry.shared_table, drops,
      });
    }
    for (const drop of drops) rolledEntries.set(drop, { entry });
    // Items that come with the shared table's roll, whatever it gives (a lizard's 42 fire runes with its herb).
    drops.push(...bonusDrops(entry, context));
    return drops;
  }
  if (!Number.isInteger(entry.item_id)) {
    return [];
  }
  const primary = { itemId: entry.item_id, amount: rollQuantity(entry, context), noted: entry.noted === true };
  rolledEntries.set(primary, { entry });
  return [primary, ...bonusDrops(entry, context)];
}

function bonusDrops(entry, context) {
  const drops = [];
  for (const bonus of entry.bonus_drops || []) {
    if (Number.isInteger(bonus.item_id)) {
      const drop = { itemId: bonus.item_id, amount: rollQuantity(bonus, context), noted: bonus.noted === true };
      rolledEntries.set(drop, { entry: bonus, parent: entry });
      drops.push(drop);
    }
  }
  return drops;
}

/**
 * One weighted roll among `entries` out of `outOf` (the pool, which may hold an empty part):
 * each entry's weight is multiplied by its chance rules and the pool grows by what was added, so
 * a boosted rarity moves from w/N to mw/(N + (m-1)w) and the other entries keep their weights.
 * The world's boss rare multiplier is applied by rollOnce, which rolls those entries on their
 * own instead of growing this pool.
 */
function rollWeighted(entries, outOf, rules, bonus = () => 1) {
  let total = Number.isInteger(outOf) && outOf > 0 ? outOf : entries.reduce((sum, entry) => sum + entry.weight, 0);
  const weights = entries.map((entry) => {
    const weight = entry.weight * rulesMultiplier(entry, rules) * bonus(entry);
    total += weight - entry.weight;
    return weight;
  });
  let roll = Math.random() * Math.max(1, total);
  for (let index = 0; index < entries.length; index++) {
    roll -= weights[index];
    if (roll < 0) return entries[index];
  }
  return null;
}

/**
 * One roll on a table: its pre-roll, main roll and separate rolls. Pre-roll and separate rolls
 * marked `once_per_kill` are made on the first of a table's `rolls` only. `rules` are the kill's
 * chance rules (chanceRules), applied to every entry. `outcome.preRollHit` tells the caller that a pre-roll hit.
 */
function rollOnce(table, entries, player, first = true, context = null, rules = [], outcome = {}) {
  const drops = [];
  const main = [];
  const boostedMain = [];
  const separateGroups = new Map();
  const preRollGroups = new Map();
  let preRollHit = false;

  for (const entry of entries) {
    if (entry.always) {
      continue;
    } else if (entry.pre_roll) {
      if (entry.once_per_kill && !first) continue;
      if (entry.roll_group) {
        const group = preRollGroups.get(entry.roll_group) || [];
        group.push(entry);
        preRollGroups.set(entry.roll_group, group);
      } else if (!preRollHit && hits(entry, entryMultiplier(table, entry, rules))) {
        drops.push(...resolveEntry(entry, player, context));
        preRollHit = true;
      }
    } else if (entry.separate_roll) {
      if (entry.once_per_kill && !first) continue;
      if (entry.roll_group) {
        const group = separateGroups.get(entry.roll_group) || [];
        group.push(entry);
        separateGroups.set(entry.roll_group, group);
      } else if (hits(entry, entryMultiplier(table, entry, rules))) {
        drops.push(...resolveEntry(entry, player, context));
      }
    } else if (Number.isFinite(entry.weight) && entry.weight > 0) {
      if (rareMultiplier(table, entry) > 1) boostedMain.push(entry);
      else main.push(entry);
    }
  }

  // A weighted pre-roll group: one access roll, then exactly one weighted item.
  // A hit replaces the main roll, like the source's "1/585 chance of hitting the
  // sigil drop table" (Corporeal Beast).
  for (const group of preRollGroups.values()) {
    if (preRollHit) break;
    const first = group[0];
    const accessOutOf = Number(first.group_access_out_of);
    const accessWeight = Number(first.group_access_weight);
    if (!(accessOutOf > 0) || !(accessWeight > 0)) continue;
    // Boost the marginal rarity, not merely the choice after gaining access.
    // A uniform boost must increase access while preserving the group's ratios.
    const weighted = group.map((entry) => ({
      ...entry,
      weight: entry.weight * entryMultiplier(table, {
        ...entry, out_of: Number(entry.out_of) * accessOutOf / accessWeight,
      }, rules),
    }));
    const totalWeight = weighted.reduce((sum, entry) => sum + entry.weight, 0);
    const boostedAccess = accessWeight * totalWeight / Number(first.out_of);
    if (Math.random() * accessOutOf >= Math.min(accessOutOf, boostedAccess)) continue;
    preRollHit = true;
    const entry = rollWeighted(weighted, totalWeight, []);
    if (entry) drops.push(...resolveEntry(group[weighted.indexOf(entry)], player, context));
  }

  for (const group of separateGroups.values()) {
    // A group whose rows are all uniques is one rarity roll with alternative outcomes, so it still
    // takes the boss rare multiplier row by row (Araxxor's halberd pieces). A quantity group like
    // Skotizo's ancient shards always rolls and only varies the amount: boosting its rare rows
    // would lift the quantity distribution, so it keeps the rates it had before grouping. In a group
    // of different items (the Muspah's essence, cache, icon and shard) only the uniques take it.
    const bonus = group.every((entry) => isUniqueEntry(entry)) || new Set(group.map((entry) => entry.item_id)).size > 1
      ? (candidate) => rareMultiplier(table, candidate)
      : null;
    const entry = rollWeighted(group, Number(group[0]?.out_of), rules, bonus ?? undefined);
    if (entry) drops.push(...resolveEntry(entry, player, context));
  }

  outcome.preRollHit = preRollHit;
  if (!preRollHit) {
    // A boosted rare on the main roll is rolled on its own rather than given a bigger weight
    // in the pool: a bigger weight there only takes chance from the other rows, and at high
    // multipliers it would make the boss's common loot almost never drop. This keeps every
    // common row at its OSRS rate and can drop a rare alongside the main roll.
    for (const entry of boostedMain) {
      if (hits(entry, entryMultiplier(table, entry, rules))) {
        drops.push(...resolveEntry(entry, player, context));
      }
    }
    if (main.length > 0) {
      // Rows of a choice nobody could decide may add up to more than the table; none of them is cut off.
      const outOf = Math.max(table.main_max_roll, main.reduce((sum, row) => sum + row.weight, 0));
      const entry = rollWeighted(main, outOf, rules);
      if (entry) drops.push(...resolveEntry(entry, player, context));
    }
  }

  return drops;
}

/**
 * Plugins fill source-stated conditions for this kill. `handledItemIds` contains
 * rewards already owned by a quest/encounter handler, including bundled/shared loot.
 * Encounters set `publicLoot` when the pile belongs to everyone.
 */
/** The killed NPC's combat level, which picks the general seed table's subtable; null when unknown. */
function npcCombatLevel(npc) {
  const level = Number((npc?.getCurrentDefinition?.() ?? npc?.getDefinition?.())?.getCombatLevel?.());
  return Number.isSafeInteger(level) && level > 0 ? level : null;
}

function killContext(player, npc) {
  const context = { perfectKill: false, bountyTask: null, preferredMethodLocation: null, handledItemIds: new Set(), combatLevel: npcCombatLevel(npc), sourceEntity: npc ?? null };
  pluginApi?.emitCustomEvent("npc-drops:context", { player, npc, npcId: npc?.getId?.() ?? null, context });
  return context;
}

/**
 * Quest plugins answer `npc-drops:quest-item` `{ player, npc, npcId, itemId, requirement,
 * allowed }` for the rows the Wiki gates behind a quest: `allowed: true` drops a row that the
 * 1/1 conditional rule in rollTable would skip, `false` suppresses one that rolled. Leaving it
 * undefined keeps the row's normal handling (other quests still obtain theirs from the table).
 */
function questItemVerdicts(player, npc, table) {
  const verdicts = new Map();
  for (const field of ["entries", "tertiary"]) {
    for (const entry of table[field] || []) {
      const requirement = questRequirement(entry);
      if (!requirement || verdicts.has(entry.item_id)) continue;
      const request = {
        player,
        npc,
        npcId: npc?.getId?.() ?? null,
        itemId: entry.item_id,
        requirement,
        allowed: undefined,
      };
      pluginApi?.emitCustomEvent("npc-drops:quest-item", request);
      verdicts.set(entry.item_id, request.allowed);
    }
  }
  return verdicts;
}

/**
 * One kill: guaranteed drops, then a pre-roll (which replaces the main roll when it hits),
 * then a single weighted main-table roll, then independent separate/tertiary rolls. A table
 * with `rolls` repeats everything but the guaranteed, tertiary and `once_per_kill` drops that many times; with
 * `pre_roll_replaces_rolls` a pre-roll that hits takes the place of the rolls left too.
 * `source` names the kill for npc-drops:chance (the NPC's name unless the caller says otherwise).
 * `location` is the south-west tile the monster died on (the NPC's, unless the table is rolled for another monster).
 */
function rollTable(table, player, npc, context = killContext(player, npc), source = sourceName(npc), npcId = null, location = npc?.getLocation?.()) {
  table = withSouthWestTile(withoutOtherPlayers(withoutOtherLocations(table, npc), player), player, location);
  const chance = chanceRules(player, npc, source);
  const questVerdicts = questItemVerdicts(player, npc, table);
  const selected = OrderedRewards.select(table, player, pluginApi, Math.random,
    (rate, stage) => entryMultiplier(table, { ...stage, ...rate }, chance) * stageRowsMultiplier(stage, chance),
    (row) => rulesMultiplier(row, chance));
  const drops = [];
  // A pre-roll its quest refuses is not made at all, so it takes no main roll with it (the Suqah's special tiara).
  const entries = (Array.isArray(table.entries) ? table.entries : [])
    .filter((entry) => !(entry.pre_roll && questVerdicts.get(entry.item_id) === false));
  for (const entry of entries) {
    if (entry.always) {
      drops.push(...resolveEntry(entry, player, context));
    }
  }
  const rolls = Number.isInteger(table.rolls) && table.rolls > 1 ? table.rolls : 1;
  if (selected.entry) drops.push(...resolveEntry(selected.entry, player, context));
  else for (let roll = 0; roll < rolls; roll++) {
    const outcome = {};
    drops.push(...rollOnce(table, entries, player, roll === 0, context, chance, outcome));
    if (outcome.preRollHit && table.pre_roll_replaces_rolls) break;
  }

  const rules = table.tertiary?.length || table.tertiary_groups?.length ? tertiaryRules(player, npc) : [];
  for (const group of table.tertiary_groups || []) {
    if (group.type !== "exclusive") throw new Error("Unsupported tertiary group");
    const entry = OrderedRewards.group(group.entries, row => rulesMultiplier(row, rules) * entryMultiplier(table, row, chance));
    if (entry && !fossilTurnedOff(entry, player)) drops.push(...resolveEntry(entry, player, context));
  }
  const hitNames = new Set();
  for (const entry of table.tertiary || []) {
    const questVerdict = questVerdicts.get(entry.item_id);
    if (questVerdict === false) {
      continue;
    }
    // A tertiary at 1/1 is a conditional drop, not a guaranteed one: the wiki writes
    // "Always" for things that always drop *given* a condition (an active clue step, a quest,
    // a diary), and the condition only exists as free text in `notes`. Genuine 100% drops are
    // in the guaranteed section with `always`. Dropping these unconditionally hands out clue
    // keys and quest items from every kill, so skip them unless a quest plugin answered above
    // (`npc-drops:quest-item`) that this player meets the condition right now.
    if (questVerdict !== true && Number(entry.out_of) <= 1) {
      conditionalTertiarySkipped++;
      continue;
    }
    if (entry.name === LOOTING_BAG && !lootingBagDrops(npc, player)) continue;
    if (hits(entry, rulesMultiplier(entry, rules) * entryMultiplier(table, entry, chance))) {
      drops.push(...resolveEntry(entry, player, context));
      hitNames.add(entry.name || "");
    }
  }
  for (const rule of rules) {
    if (rule.guarantee !== true) continue;
    const matching = (table.tertiary || []).filter((entry) => Number(entry.out_of) > 1 && rule.pattern.test(entry.name || "")
      && (entry.name !== LOOTING_BAG || lootingBagDrops(npc, player)));
    // Only an entry the rule accepts satisfies it: a natural drop of one it refuses (a clue tier already held) does not.
    const allowed = typeof rule.accept === "function" ? matching.filter((entry) => rule.accept(entry)) : matching;
    if (allowed.length === 0 || allowed.some((entry) => hitNames.has(entry.name || ""))) continue;
    // The rarest by its chance (weight / out_of), not its denominator alone.
    const chance = (entry) => (Number.isInteger(entry.weight) ? entry.weight : 1) / Number(entry.out_of);
    const rarest = allowed.reduce((best, entry) => chance(entry) < chance(best) ? entry : best);
    drops.push(...resolveEntry(rarest, player, context));
  }

  selected.commit?.();
  // A quest-conditional row that rolled although the player does not meet its condition now
  // (a main-table row, or one the quest plugin refuses) is dropped here. Filtering after the
  // roll keeps the other rows' published weights intact; the row is an empty slot instead.
  const allowed = questVerdicts.size
    ? drops.filter((drop) => questVerdicts.get(drop.itemId) !== false)
    : drops;
  const resolved = context?.handledItemIds?.size
    ? allowed.filter(drop => !context.handledItemIds.has(drop.itemId))
    : allowed;
  if (resolved.length && Number.isInteger(npcId) && !context?.publicLoot) {
    const origin = { npc, npcId, boss: isBoss(npcId), table };
    for (const drop of resolved) {
      const receipt = rolledEntries.get(drop);
      // Shared subtables, bonus drops, tertiary and ordered rewards are outside main entries.
      if (receipt && !receipt.parent && !receipt.entry.shared_table && entries.includes(receipt.entry)) receipt.origin = origin;
    }
  }
  return resolved;
}

function isContextualRow(entry) {
  const copy = { ...entry };
  return Boolean(questRequirement(copy) || locationRequirement(copy));
}

/** The shared pools a table can reach, including nested pools and combat-level categories. */
function describeSharedTables(table) {
  const sources = new Map();
  function visit(name) {
    if (!name || sources.has(name)) return;
    const entries = sharedTables.get(name) ?? [];
    sources.set(name, sharedCategories.get(name) ?? entries);
    for (const entry of entries) visit(entry.ref);
  }
  for (const rows of [table.entries, table.tertiary, ...(table.tertiary_groups ?? []).map(group => group.entries)]) {
    for (const row of rows ?? []) {
      if (!row.nothing) visit(row.shared_table);
    }
  }
  return Object.fromEntries(sources);
}

/**
 * An account mode may substitute a portable table on a complete, personal NPC roll.
 * The original roll still determines source-bound quest items and other retained rewards.
 */
function rollNpcTable(table, player, npc, npcId, context, source, location) {
  if (!player || !Number.isInteger(npcId) || context.publicLoot) return rollTable(table, player, npc, context, source, npcId, location);
  const request = {
    player, npc, npcId, table, isContextualRow, describeSharedTables,
    findTable: (id) => tablesById.get(id),
    replacement: null, retain: null, allow: null,
  };
  pluginApi?.emitCustomEvent("npc-drops:table-override", request);
  if (!request.replacement || typeof request.retain !== "function" || typeof request.allow !== "function") {
    return rollTable(table, player, npc, context, source, npcId, location);
  }
  const original = rollTable(table, player, npc, context, source, null, location);
  const retained = original.filter((drop) => {
    const receipt = rolledEntries.get(drop);
    return request.retain(drop, receipt?.entry) || (receipt?.parent && request.retain(drop, receipt.parent));
  });
  // Source-specific shared-drop listeners should see only results from that source.
  const imported = rollTable(request.replacement, player, npc, { ...context, importedLoot: true }, source, npcId, location)
    .filter(request.allow);
  for (const drop of imported) drop.ground = { ...drop.ground, public: false, goesGlobal: false };
  return [...retained, ...imported];
}

/** Preserve a rolled row when an encounter makes a copy for a different recipient or quantity. */
function copyRollSource({ from, to }) {
  const receipt = rolledEntries.get(from);
  if (receipt?.origin && to && typeof to === "object") rolledEntries.set(to, receipt);
}

/** Resolve the recipient's item IDs after encounter filters, Ironman eligibility, and share scaling. */
function finalizeDrops({ player, drops }) {
  if (!player || !Array.isArray(drops)) return;
  const groups = new Map();
  for (const drop of drops) {
    const receipt = rolledEntries.get(drop);
    if (!receipt?.origin) continue;
    if (!groups.has(receipt.origin)) groups.set(receipt.origin, new Map());
    groups.get(receipt.origin).set(drop, receipt.entry);
    rolledEntries.delete(drop);
  }
  for (const [origin, entries] of groups) {
    pluginApi?.emitCustomEvent("npc-drops:resolve-items", {
      player, ...origin, drops: [...entries.keys()], entryFor: (drop) => entries.get(drop),
    });
  }
}

/**
 * Answers npc-drops:extra-rolls { player, npc, npcId, rolls, drops }: `rolls` more rolls of the
 * NPC's table, without its always-drops, pushed onto `drops` (Chambers of Xeric scavenger beasts
 * drop three items at a time).
 */
function extraRolls(event) {
  ensureDropsLoaded?.();
  const table = tableForNpc(event.npcId, event.player, event.npc);
  if (!table || !Array.isArray(event.drops)) return;
  const rolling = { ...table, entries: (table.entries || []).filter((entry) => !entry.always), tertiary: [] };
  for (let i = 0; i < (event.rolls ?? 0); i++) {
    event.drops.push(...rollTable(rolling, event.player, event.npc, undefined, undefined, event.npcId));
  }
}

/**
 * Answers npc-drops:table-rolls { player, npc, npcId, rolls }: how many times one kill of this NPC rolls
 * its table (the exported `rolls`, e.g. 3 for a superior Slayer monster), 1 when the table has none.
 */
function tableRolls(event) {
  ensureDropsLoaded?.();
  const table = tableForNpc(event.npcId, event.player, event.npc);
  event.rolls = Number.isInteger(table?.rolls) && table.rolls > 1 ? table.rolls : 1;
}

/**
 * Answers npc-drops:roll-shared { player, table, drops, ringOfWealth }: one roll of a shared table
 * by name ("gem", "rareSeed", "usefulHerb" ...), pushed onto `drops`; an empty slot pushes nothing.
 * For content outside NPC kills that rolls the same tables (sorting salvage). `ringOfWealth: false`
 * keeps the empty slots when a ring of wealth is worn.
 */
function rollSharedRequest(event) {
  ensureDropsLoaded?.();
  if (!Array.isArray(event?.drops) || typeof event.table !== "string") return;
  event.drops.push(...rollSharedTable(event.table, event.player, 0, { ringOfWealth: event.ringOfWealth !== false, combatLevel: Number.isSafeInteger(event.combatLevel) ? event.combatLevel : null, sourceEntity: event.npc ?? null }));
}

let ensureDropsLoaded = null;

/**
 * The table an NPC's kill rolls. A plugin may answer npc-drops:table { player, npc, npcId, tables,
 * table } to pick a different one for this player: the Wiki lists NPCs with a second table for a
 * condition the data cannot express on its own (the Medium Wilderness Diary's zombie pirates).
 * Without an answer the first table is used, as before.
 */
function tableForNpc(npcId, player = null, npc = null) {
  const tables = tablesByNpc.get(npcId);
  if (!tables || tables.length === 0) {
    return null;
  }
  if (tables.length > 1 && player && pluginApi) {
    const request = { player, npc, npcId, tables, table: null };
    pluginApi.emitCustomEvent("npc-drops:table", request);
    if (request.table) return request.table;
  }
  // ponytail: ID variants are resolved by the exporter; context-dependent tables still
  // use the first entry until encounter/quest conditions have an executable contract.
  return tables[0];
}

/**
 * A shared table's rows as this player's kill of this NPC meets them: the talisman of the place (both when the place
 * is not known), which also has the gem table's mega-rare slot until Legends' Quest is done.
 */
function describedRows(name, entries, player, npc) {
  if (!entries.some((entry) => entry.locationTalisman)) return entries;
  const { ItemIdentifiers } = pluginApi.core;
  const locked = name === GEM_TABLE && player && !legendsQuestComplete(player)
    ? entries.filter((entry) => entry.ref === MEGA_RARE_TABLE) : [];
  const place = npc ?? player;
  const talismans = place?.getLocation?.() ? [[locationTalisman(place)]]
    : [[ItemIdentifiers.NATURE_TALISMAN, "Above ground only."], [ItemIdentifiers.CHAOS_TALISMAN, "Underground only."]];
  return entries.filter((entry) => !locked.includes(entry)).flatMap((entry) => (entry.locationTalisman
    ? talismans.map(([itemId, note]) => ({ itemId, quantity: [1, 1], outOf: entry.outOf,
      weight: locked.reduce((sum, row) => sum + row.weight, entry.weight), ...(note ? { notes: [note] } : {}) }))
    : [entry]));
}

/** Read-only effective sources. Never run kill selectors, RNG, reward commits or drop hooks. */
function describeDrops(event) {
  ensureDropsLoaded?.();
  const table = tableForNpc(event.npcId, event.player, event.npc);
  event.source = structuredClone({
    table: table ? withoutOtherPlayers(withoutOtherLocations(table, event.npc), event.player) : null,
    shared: Object.fromEntries([...sharedTables].map(([name, entries]) => [name, describedRows(name, entries, event.player, event.npc)])),
    combatLevel: npcCombatLevel(event.npc),
    categories: Object.fromEntries([...sharedCategories].map(([name, split]) => [name, {
      categories: SeedCategories.distribution(split.categories, split.multiplier, npcCombatLevel(event.npc))
        .map(({ category, probability }) => ({ ...category, probability })),
    }])),
  });
}

/** Encounter plugins may publish the fixed table that replaces an NPC's normal death roll. */
function encounterTables() {
  const request = { sources: [] };
  pluginApi?.emitCustomEvent("npc-drops:encounter-tables", request);
  return request.sources;
}

/** Effective NPC tables and lookup helpers for account modes building a catalog. */
function describeCatalog(request) {
  ensureDropsLoaded?.();
  request.isContextualRow = isContextualRow;
  request.describeSharedTables = describeSharedTables;
  request.sources = [...tablesByNpc].flatMap(([npcId, tables]) =>
    tables.map((table) => ({ npcId, boss: isBoss(npcId), table, canonical: true })));
  for (const { npcId, table } of encounterTables()) {
    request.sources.push({ npcId, boss: isBoss(npcId), table });
  }
}

/** `player`'s loot from a kill; `killer`: for whom the kill counts, if not for them ("npc-drops:claim"). */
function dropFor(player, npc, npcId, location, damagers = [], killer = player) {
  const table = tableForNpc(npcId, player, npc);
  if (!itemOnGroundManager) {
    return 0;
  }

  // A kill with no base table can still receive contextual drops from plugins.
  const drops = table ? rollNpcTable(table, player, npc, npcId, killContext(player, npc), sourceName(npc)) : [];
  // Loot that depends on where or what the NPC was rather than its table (the Catacombs of
  // Kourend's totem pieces and shards), added before anything below reads the drops.
  pluginApi?.emitCustomEvent("npc-drops:add", { player, killer, npc, npcId, drops });
  // Drops that depend on the killer's progress (Warriors' Guild defenders) are edited in place.
  // `damagers`: every player who damaged the npc (an Ironman gets nothing when others helped).
  pluginApi?.emitCustomEvent("npc-drops:roll", { player, npc, npcId, drops, damagers });
  finalizeDrops({ player, drops });
  const event = { player, npc, npcId, drops, handled: false };
  pluginApi.emitCustomEvent("npc-drops:generated", event);
  if (event.handled) return drops.length;
  // Where the loot lands; a boss whose body is out of reach (Zulrah) moves it under the killer,
  // and `public` gives it to everyone at once (the Chambers of Xeric). `area` is the instance it lies in, unless
  // answered see groundArea; null is the open world (a kill that finishes after its player has left). `exit` is
  // where loot in an instance goes if that instance closes within EXIT_TICKS. `lostWithDeath`: loot that belongs in the
  // room a player died in with the NPC, and nowhere else.
  const where = { player, npc, npcId, location, public: false, area: undefined, exit: undefined, lostWithDeath: false };
  pluginApi.emitCustomEvent("npc-drops:location", where);
  const area = groundArea(npc, where.area);
  landing(player, npc, npcId, drops, { location: where.location, area });
  const landed = [];
  const items = lostInDeath(where) ? []
    : placeDrops(player, drops, where.location, where.public === true ? { public: true } : {}, area, landed);
  markLanded(landed, where);
  reportLoot(player, npcId, drops);
  // After every `npc-drops:generated` listener ran and the loot lies on the ground: `items` are the placed piles,
  // for a plugin that takes them through the ground pickup path (the League minion's auto-loot).
  pluginApi.emitCustomEvent("npc-drops:placed", { player, npc, npcId, drops, items });
  return drops.length;
}

/**
 * The instance a kill's loot lies in when nobody answered an `area`: a monster of the open world leaves it there, also
 * for a killer who has gone into an instance since (their house); else the killer's own (undefined).
 */
function groundArea(npc, area) {
  return area === undefined && npc?.getPrivateArea?.() === null ? null : area;
}

/**
 * "npc-drops:landing" { player, npc, npcId, boss, drops, location, area }: a kill's drops are about to land at
 * `location`. A listener may change a drop's `itemId`, or give it `meta` and `ground` (see {@link placeDrops}).
 */
function landing(player, npc, npcId, drops, { location, area = player.getPrivateArea?.() }) {
  pluginApi?.emitCustomEvent("npc-drops:landing", { player, npc, npcId, boss: isBoss(npcId), drops, location, area });
}

/**
 * Whether a rolled drop may be spawned: an item id that exists (not negative, an integer) and a whole, positive
 * amount. NaN, Infinity, fractions and unsafe integers come from a malformed row or a plugin's own drops.
 */
function validDrop(drop) {
  return Number.isInteger(drop?.itemId) && drop.itemId >= 0 && Number.isSafeInteger(drop.amount) && drop.amount > 0;
}

/**
 * Tells the killer's client what the kill dropped: live runs loottracker_add_loot (script 7192)
 * once per item with the NPC, the kill's key, the item and its amount, and RuneLite's loot
 * tracker counts NPC loot only from that script.
 */
function reportLoot(player, npcId, drops) {
  const sender = player.getPacketSender?.();
  if (!sender) return;
  // The player's one loot tracker count, shared with pickpockets, stalls, laps and Forestry as live's is
  // (241/1001683.txt: 7192 key 8531, then 7197 key 8536, then 7192 key 8594).
  const request = { player, key: undefined };
  pluginApi?.emitCustomEvent("loot-tracker:next-key", request);
  if (!Number.isInteger(request.key)) return;
  const key = request.key;
  for (const drop of drops) {
    if (!validDrop(drop)) continue;
    sender.sendClientScript(LOOT_TRACKER_SCRIPT, npcId, key, droppedItemId(drop), drop.amount);
  }
}

/** The item a drop lands as: its note when the table drops it noted and a note exists. */
function droppedItemId(drop) {
  const noteId = ItemDefinition.forId(drop.itemId).getNoteId();
  return drop.noted && noteId >= 0 && ItemDefinition.forId(noteId).isNoted() ? noteId : drop.itemId;
}

/**
 * Puts rolled drops on the ground for `player` (noted where the table says), or auto-collected items in the
 * pack (including currency when a worn ring of wealth has Coin collection on). A drop may carry its own `ground`
 * ({ goesGlobal, despawnDelay }, as ItemOnGroundManager.registerLocation takes them) for a stack
 * that lies longer or stays the killer's; every other drop keeps the placement's options. Its `meta` goes on the item. Returns the placed piles;
 * `landed` gets every pile a drop ended up in, those already there included.
 */
function placeDrops(player, drops, location, placement = {}, area = undefined, landed = []) {
  const placed = [];
  for (const drop of drops) {
    if (!validDrop(drop)) {
      continue;
    }
    // Loot everyone sees at once (the Chambers of Xeric) is nobody's to keep.
    const options = { loot: placement.public !== true, ...placement, ...drop.ground };
    let amount = drop.amount;
    if (drop.autoCollect === true || (CURRENCY_IDS.has(drop.itemId) && isWearingRingOfWealth(player) && autoCollectCurrencies(player))) {
      // Into the pack up to the stack cap; anything past it drops to the ground as usual.
      const inventory = player.getInventory();
      const collected = inventory.getAddableAmount(new Item(drop.itemId, amount, drop.meta));
      if (collected > 0) inventory.add(new Item(drop.itemId, collected, drop.meta));
      amount -= collected;
      if (amount <= 0) continue;
    }
    const itemId = droppedItemId(drop);
    const lifetime = dropLifetime(player, itemId, options, area);
    const item = new Item(itemId, amount, drop.meta);
    const stackable = item.getDefinition && item.getDefinition()
      ? item.getDefinition().isStackable()
      : false;
    if (stackable) {
      // A stackable drop merges into the player's own stack on that tile: only a pile the kill made is reported.
      const pile = itemOnGroundManager.registerLocation(player, item, location, area, lifetime);
      if (pile?.getItem?.() === item) placed.push(pile);
      if (pile) landed.push(pile);
    } else {
      for (let i = 0; i < amount; i++) {
        const pile = itemOnGroundManager.registerLocation(player, new Item(itemId, 1, drop.meta), location, area, lifetime);
        placed.push(pile);
        if (pile) landed.push(pile);
      }
    }
  }
  return placed;
}

/** A player already on the way out as the loot falls (a teleport under way, a logout) is gone within these ticks. */
const EXIT_TICKS = 5;

/** Loot that fell in an instance with an `exit` goes there when it closes: see {@link instanceClosing}. */
function markLanded(piles, { exit, lostWithDeath }) {
  if (exit) for (const pile of piles) if (pile.loot) pile.loot.exit = exit;
  if (lostWithDeath) for (const pile of piles) roomLoot.add(pile);
}

/** Loot answered with `lostWithDeath`: it does not wait for the login of a player who died in its room. */
const roomLoot = new WeakSet();

/** For each player, the instance their last death began in and the NPCs that were in it. */
const diedWith = new WeakMap();

/** "player:death-began": what a kill leaves in this instance is lost with it, as the player respawns. */
function deathBegan({ player }) {
  const area = player.getPrivateArea?.();
  if (!area) return void diedWith.delete(player);
  const npcs = area.entities.filter((entity) => entity?.isNpc?.() === true);
  diedWith.set(player, new WeakSet([area, ...area.getNpcs(), ...npcs]));
}

/** "player:death-failed": the death stopped on an error, so nothing is lost to it. */
function deathFailed({ player }) {
  diedWith.delete(player);
}

/** "npc-drops:died-with" { player, area, died }: whether the player's last death began in this instance, for a plugin that moves loot out of it. */
function diedWithRequest(query) {
  if (diedWith.get(query.player)?.has(query.area)) query.died = true;
}

/**
 * Loot of an NPC the player died with is lost with it: when its instance is gone (a listener answers the open world as
 * its `area`), and at the Desert Treasure II bosses (an `exit`), Zulrah and the Phantom Muspah (`lostWithDeath`) whenever
 * it falls once the player's last hitpoint is gone, the room still open or not: the respawn is some ticks after, so it
 * would otherwise go into a dead player's pack and from there into their grave.
 */
function lostInDeath({ player, npc, area, exit, lostWithDeath }) {
  const room = diedWith.get(player);
  if (!npc || !room?.has(npc)) return false;
  return area === null || lostWithDeath === true || exit != null;
}

/** The kills' loot lying in `area` that fell in the EXIT_TICKS before `cycle`, or later. */
function freshLoot(area, cycle) {
  return [...pluginApi.core.World.getItems()].filter((pile) => pile?.loot && !pile.isPendingRemoval()
    && pile.getPrivateArea() === area && cycle - pile.loot.cycle <= EXIT_TICKS);
}

/** Loot of a player who leaves the world, off the floor: it waits for their next login. */
function keepForLogin(player, piles) {
  if (piles.length === 0) return;
  const items = piles.map((pile) => pile.getItem());
  for (const pile of piles) itemOnGroundManager.deregister(pile);
  player.keepForNextLogin(items);
  pluginApi.emitCustomEvent("npc-drops:kept", { player, items });
}

/**
 * "private-area:closing": loot that has only just fallen goes to its exit, in the open world, for an owner who is there
 * to take it. One already on the way out of the world has it at their next login. Older loot goes with the instance,
 * and so does all of it for an owner who died in there: live lays it in the room on the tick of the death or before it
 * and ends the room with the respawn (rsprox 227/01751 t13118; the same in Vorkath's and Zulrah's rooms, 227/00543
 * t2153-2155, 227/910306 t29803-29805).
 */
function instanceClosing({ area }) {
  const { World } = pluginApi.core;
  for (const pile of freshLoot(area, World.getProcessCycle())) {
    if (!pile.loot.exit) continue;
    const owner = pile.getOwner() ? World.getPlayerByName(pile.getOwner()) : null;
    if (owner && diedWith.get(owner)?.has(area)) continue;
    if (owner?.isQueuedToLeave()) keepForLogin(owner, [pile]);
    else itemOnGroundManager.relocate(pile, pile.loot.exit.clone(), null);
  }
}

/**
 * "player:leaving-world": a player leaves from an instance, before it closes or goes on without them. Their own loot that
 * fell as they began to leave, or while a fight held them, is still theirs: it waits for their next login.
 */
function ownerLeaves({ player }) {
  const area = player.getPrivateArea?.();
  if (!area) return;
  const died = diedWith.get(player)?.has(area) === true;
  keepForLogin(player, freshLoot(area, player.leavingSince())
    .filter((pile) => pile.getOwner() === player.getUsername() && !(died && (pile.loot.exit || roomLoot.has(pile)))));
}

/**
 * A drop's ground options with the monster-drop lifetime: {@link MONSTER_DROP_DESPAWN_TICKS}, or the item's own
 * in {@link RECORDED_DROP_DESPAWN_TICKS}. A drop's own `despawnDelay` and an instance's own floor lifetime
 * (PrivateArea.groundItemDespawnDelay) are left as they are. `area` is where the
 * stack lands (registerLocation's privateArea: the player's own by default).
 */
function dropLifetime(player, itemId, options, area = player.getPrivateArea?.()) {
  if (options.despawnDelay != null) return options;
  if (area?.groundItemDespawnDelay?.() != null) return options;
  return { ...options, despawnDelay: RECORDED_DROP_DESPAWN_TICKS.get(itemId) ?? MONSTER_DROP_DESPAWN_TICKS };
}

/**
 * "npc-drops:ground-options" { player, itemId, area?, options? }: the ground options a kill's loot placed by its own
 * plugin (a boss's loot tile, a corpse's pack overflow) should pass to registerLocation, so it gets the monster-drop
 * lifetime as placeDrops gives it, and is its killer's to keep as they leave ({@link ownerLeaves}). Answered in
 * `options`; `area` is the registerLocation privateArea, if not the player's.
 */
function groundOptions(event) {
  if (!event?.player || !Number.isInteger(event.itemId)) return;
  const area = Object.hasOwn(event, "area") && event.area !== undefined ? event.area : event.player.getPrivateArea?.();
  event.options = { loot: true, ...dropLifetime(event.player, event.itemId, event.options ?? {}, area) };
}

/**
 * "npc-drops:place" { player, drops, location, area?, exit?, lostWithDeath?, npc?, npcId? }: drops rolled elsewhere, put down as a
 * kill's (`npc`, `area`, `exit` and `lostWithDeath` as on "npc-drops:location"). With `npcId` (the kill a share or a separate roll belongs to: a Wilderness boss's share, Dusk, Zalcano) the loot tracker hears
 * it as that kill's, as it does every NPC kill's.
 */
function placeRolled({ player, drops, location, area, exit, lostWithDeath, npc, npcId }) {
  finalizeDrops({ player, drops });
  const landed = [];
  const killed = npcId ?? npc?.getId?.();
  const ground = groundArea(npc, area);
  if (Number.isInteger(killed)) landing(player, npc ?? null, killed, drops, { location, area: ground });
  if (!lostInDeath({ player, npc, area, exit, lostWithDeath })) placeDrops(player, drops, location, {}, ground, landed);
  markLanded(landed, { exit, lostWithDeath });
  if (Number.isInteger(npcId)) reportLoot(player, npcId, drops);
}

/**
 * "npc-drops:report" { player, npcId, drops }: loot a plugin hands over itself (Araxxor's and the Royal Titans'
 * corpses), told to the loot tracker as the kill's. Live sends it when the corpse is harvested
 * (rsprox_transcripts/237/01088.txt: "araxxor (13668)" with the harvested items).
 */
function reportRolled({ player, npcId, drops }) {
  if (player && Number.isInteger(npcId) && Array.isArray(drops)) reportLoot(player, npcId, drops);
}

module.exports = {
  name: "NpcDrops",
  description: "Rolls NPC drop tables from the Wiki-derived drop data, with subtables, tertiary drops and hand-edited overrides.",
  config: {
    "NpcDrops:bossRareMultiplier": {
      type: "number", label: "Boss unique drop multiplier", default: 1, min: 1,
      help: "Makes bosses' unique drops this many times likelier. 1 is the normal rate; values of 1 or less change nothing.",
    },
  },
  register(api) {
    pluginApi = api;
    itemOnGroundManager = api.getItemOnGroundManager();

    // Parsed on the first NPC death rather than at boot: an idle world (or one with no
    // combat) never needs the ~10 MiB of drop tables.
    let stats = null;
    const ensureDrops = () => {
      if (!stats) stats = loadDrops();
      return stats;
    };
    ensureDropsLoaded = ensureDrops;
    api.onCustomEvent("npc-drops:catalog", describeCatalog);
    api.onCustomEvent("npc-drops:describe", describeDrops);
    api.onCustomEvent("npc-drops:extra-rolls", extraRolls);
    api.onCustomEvent("npc-drops:table-rolls", tableRolls);
    api.onCustomEvent("npc-drops:roll-shared", rollSharedRequest);
    api.onCustomEvent("npc-drops:copy-source", copyRollSource);
    api.onCustomEvent("npc-drops:finalize", finalizeDrops);

    // "npc-drops:roll-table" { player, table, drops }: a table outside an NPC's own (a boss's
    // chest) rolled with the same roller and shared tables; the drops are pushed onto `drops`.
    // { player, npcId, drops, npc? } rolls that NPC's own table instead, for a boss that rewards
    // several players without dying to each (the Nightmare); `npc` places it (looting bags), and
    // `entryFilter(entry)` keeps only some of its entries (a shared kill rolling its parts apart);
    // `shared: true` keeps the canonical rewards when the recipient is decided after the roll;
    // `source` names the roll for npc-drops:chance when there is no NPC to name it (a chest), and
    // `location` is the tile a monster that borrows the table died on (the content builders' creatures).
    api.onCustomEvent("npc-drops:roll-table", (request) => {
      ensureDrops();
      const npcId = Number.isInteger(request.npcId) ? request.npcId : request.npc?.getId?.() ?? null;
      let table = request.table ?? (request.tableId ? tablesByNpc.get(npcId)?.find(candidate => candidate.table_id === request.tableId) : tableForNpc(npcId, request.player, request.npc));
      if (table && typeof request.entryFilter === "function") {
        table = {
          ...table,
          entries: (table.entries || []).filter(request.entryFilter),
          tertiary: (table.tertiary || []).filter(request.entryFilter),
        };
      }
      // A plugin's own table rolled for a boss (the Grotesque Guardians' Dusk) is that boss's
      // loot too, so it takes the boss rare multiplier like the NPC's dumped table.
      if (table && !table.boss && (request.boss === true || isBoss(npcId))) table = { ...table, boss: true };
      if (!table) return;
      const npc = request.npc ?? null;
      const source = request.source ?? sourceName(npc, npcId);
      const canonical = request.table == null || encounterTables().some(
        (entry) => entry.npcId === npcId && entry.table === request.table);
      const context = killContext(request.player, npc);
      const personal = canonical && request.shared !== true;
      const drops = personal && typeof request.entryFilter !== "function"
        ? rollNpcTable(table, request.player, npc, npcId, context, source, request.location)
        : rollTable(table, request.player, npc, context, source, personal ? npcId : null, request.location);
      request.drops.push(...drops);
    });
    api.onCustomEvent("npc-drops:place", placeRolled);
    api.onCustomEvent("private-area:closing", instanceClosing);
    api.onCustomEvent("player:leaving-world", ownerLeaves);
    api.onCustomEvent("npc-drops:died-with", diedWithRequest);
    api.onCustomEvent("player:death-began", deathBegan);
    api.onCustomEvent("player:death-failed", deathFailed);
    api.onCustomEvent("npc-drops:ground-options", groundOptions);
    api.onCustomEvent("npc-drops:report", reportRolled);

    api.onNpcDeath(({ killer, npc, npcId, damagers }) => {
      if (!killer || !npc) {
        return;
      }
      const id = Number.isInteger(npcId) ? npcId : npc.getId?.();
      if (!Number.isInteger(id)) {
        return;
      }
      // "npc-drops:claim": a boss that shares its loot between players (the Wilderness bosses)
      // takes the kill over, rolling each share with npc-drops:roll-table and placing it with
      // npc-drops:place. Or `killer` becomes the player whose loot it is, by the monster's own rule
      // (Chaos Temple zombie pirates, for an Ironman group); the kill still counts for the killer.
      const claim = { killer, npc, npcId: id, damagers: damagers ?? [], handled: false };
      api.emitCustomEvent("npc-drops:claim", claim);
      if (claim.handled) {
        return;
      }
      try {
        ensureDrops();
        dropFor(claim.killer, npc, id, npc.getLocation(), damagers ?? [], killer);
      } catch (error) {
        console.error("[NpcDrops] failed to roll drops for npc", id, error);
      }
    });

    api.registerCommand("reloaddrops", ({ player }) => {
      try {
        stats = loadDrops();
        player.sendMessage(
          `Reloaded drops: ${stats.npcs} npcs, ${stats.tables} tables.`
        );
      } catch (error) {
        console.error("[NpcDrops] reload failed", error);
        player.sendMessage("Error reloading npc drops.");
      }
      return true;
    }, PlayerRights.OWNER, "Reload NPC drops");

    api.log("registered", { lazy: true });
  },
  _test: { loadDrops, tablesByNpc, sharedTables, sharedCategories, rollSharedTable, rollSharedRequest, sharedQuantity },

  // Exposed for the smoke test.
  __internals: { questRequirement, npcCombatLevel, withoutOtherLocations, withoutOtherPlayers, withSouthWestTile, locationRequirement, DROP_LOCATIONS, loadDrops, rollTable, rollOnce, rollSharedTable, placeDrops, groundOptions, dropFor, tablesByNpc, tablesById, sharedTables, applyOverrides, applyCustomDrops, applyWikiCorrections, isUniqueEntry, rareMultiplier, tableForNpc },
};
