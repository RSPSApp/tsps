"use strict";

const { hasQuestJournal, openQuestJournal } = require("../quests/QuestRuntime");
const { ANY_NAILS_OBJ, nailIds } = require("../skills/construction/Core.Construction");
const { boatMaterials } = require("./skillguide/BoatMaterials.SkillGuide");

/**
 * The skill guide (skill_guide_v2, interface 860), as live OSRS opens it (rsprox captures, see
 * docs/skill-guide.md): "View <skill> guide" on a Skills tab stat opens the guide in the
 * floater, makes its tabs clickable and runs skill_guide_v2_init with the guide's number for
 * that skill. The guide's own scripts draw it and switch its tabs; the server only opens,
 * re-opens (a link to another skill's guide) and closes it, opens a quest's journal from
 * the Quest XP tab, and lists Construction and Sailing materials.
 *
 * With All Settings' "Enable new-style skill guide interface" (row 360, varbit 15321
 * option_skill_guide, on by default) off, the stat opens the old guide (skill_guide, interface
 * 214) instead: the floater and skill_guide_content_init with the same arguments. Construction
 * icons can send a materials request in both guides.
 *
 * Before opening, a View guide click (op 2) is offered to other plugins as `skills:stat-clicked`
 * (payload { player, childId, handled }): SetSkillLevel claims it on PvP worlds for its level
 * prompt, and relabels op 2 "Set <skill> level" there so the hover text matches, with View guide
 * moved to op 3 (MOVED_VIEW_GUIDE_OP), which always opens the guide.
 *
 * Level-ups (rsprox captures, docs/skill-guide.md "New unlocks"): announcing one whose levels
 * unlock something sets the skill's levelup_list varbit to the first new level, unless one is
 * already waiting; while one waits, a level-up flashes the Skills tab (flashside 2) until it is
 * clicked. The next "View guide" on that skill clears the
 * varbit and opens the guide with the range from that level to the current one, which the
 * guide's scripts highlight. Neither var is saved: live logs in with them clear. With All
 * Settings' "Level-up guide list" off (varbit 20159 set), no level is remembered and the guide
 * highlights nothing.
 */

const STATS = 320;
const GUIDE = 860;
const FLOATER_UID = (161 << 16) | 18;
const OVERLAY = 1;
const VIEW_GUIDE_OP = 2;
/** Where SetSkillLevel moves View guide on a stat whose op 2 it relabels "Set <skill> level". */
const MOVED_VIEW_GUIDE_OP = 3;

const GUIDE_CLOSE = 4;
const GUIDE_TABS = 7;
const GUIDE_QUEST_LINK = 17;
const GUIDE_SKILL_LINK = 18;
const GUIDE_LIST = 21;
const TAB_SLOTS = 200;
const OP1 = 1 << 1;
const IF_SCRIPT_TRIGGER = 1 << 23;
const CONSTRUCTION_GUIDE = 22;
const SAILING_GUIDE = 24;
/** What cs2 9344 sends first for "Check materials": Construction's items (script 9345), and the Sailing guide's own. */
const MATERIAL_REQUESTS = new Set([22, 23]);

const SKILL_GUIDE_V2_INIT = 1902;
/** skill_guide_v2_init's second argument whenever it highlights new unlocks, as captured. */
const NEW_UNLOCKS_MODE = 31;

/** Skills tab component -> the levelup_list varbit's skill, as gamevals name both. */
const LEVELUP_LIST_BY_STAT = new Map([
  [1, "attack"], [2, "strength"], [3, "defence"], [4, "ranged"], [5, "prayer"], [6, "magic"],
  [7, "runecraft"], [8, "construction"], [9, "hitpoints"], [10, "agility"], [11, "herblore"],
  [12, "thieving"], [13, "crafting"], [14, "fletching"], [15, "slayer"], [16, "hunter"],
  [17, "mining"], [18, "smithing"], [19, "fishing"], [20, "cooking"], [21, "firemaking"],
  [22, "woodcutting"], [23, "farming"], [24, "sailing"],
]);
/** Server Skill names that differ from the gameval's. */
const LEVELUP_LIST_BY_SKILL_NAME = new Map([["runecrafting", "runecraft"]]);
/** flashside's value for the Skills tab (stone1): the tab index plus one. */
const FLASH_SKILLS_TAB = 2;
/** The Skills tab button (stone1) per gameframe root, as captured (161:60, 548:65, 164:53). */
const SKILLS_TAB_STONES = new Map([[161, 60], [548, 65], [164, 53]]);

const OLD_GUIDE = 214;
const OLD_GUIDE_CLOSE = 30;
const OLD_GUIDE_ICONS = 32;
const SKILL_GUIDE_CONTENT_INIT = 9340;
const NEW_STYLE_VARBIT = 15321;

/** Skills tab component -> the guide's number for its skill: the fourth argument each
 * component gives script 393 in the cache. */
const GUIDE_SKILL_BY_STAT = new Map([
  [1, 1], [2, 2], [3, 5], [4, 3], [5, 7], [6, 4], [7, 12], [8, 22],
  [9, 6], [10, 8], [11, 9], [12, 10], [13, 11], [14, 19], [15, 20], [16, 23],
  [17, 13], [18, 14], [19, 15], [20, 16], [21, 17], [22, 18], [23, 21], [24, 24],
]);
const GUIDE_SKILLS = new Set(GUIDE_SKILL_BY_STAT.values());

/** Enum 108: a stat's name as script 393 labels it ("Runecraft"), keyed by its guide number. */
const STAT_NAMES_ENUM = 108;

let api;

/** A Skills tab stat's skill name as its ops spell it. `core` is the calling plugin's api.core. */
function statName(core, childId) {
  return core.CacheDefinitions.getEnumValues(STAT_NAMES_ENUM).get(GUIDE_SKILL_BY_STAT.get(Number(childId)));
}

/**
 * The ops cache script 393 gives a Skills tab stat: op1 "Toggle <skill> XP" where proc 1972 holds
 * (a mobile client, or osm_simulate) and blank elsewhere, op2 "View <skill> guide". IF_SETACTIONS
 * replaces all of a component's ops, so a plugin relabelling one rebuilds the rest from these,
 * passing its own api.core.
 */
function statOps(core, player, childId) {
  const name = statName(core, childId);
  const osmSimulate = core.CacheDefinitions.getVarbitId("osm_simulate");
  const toggleXp = player.getAttribute?.(core.MOBILE_CLIENT_ATTRIBUTE) === true ||
    (osmSimulate != null && player.getPacketSender().getVarbit?.(osmSimulate) === 1);
  return [toggleXp ? `Toggle <col=ff981f>${name}</col> XP` : "", `View <col=ff981f>${name}</col> guide`];
}

const uid = (child) => (GUIDE << 16) | child;

/** flashside (3756 in this cache): which side tab flashes. */
function flashsideVarbit() {
  return api.core.CacheDefinitions.getVarbitId("flashside");
}

function levelupListVarbit(name) {
  return name === undefined ? null : api.core.CacheDefinitions.getVarbitId(`levelup_list_${name}`);
}

/** A server Skill's name as the levelup_list gamevals spell it. */
function levelupName(skill) {
  const key = String(skill.getName()).toLowerCase();
  return LEVELUP_LIST_BY_SKILL_NAME.get(key) ?? key;
}

/**
 * A level-up being announced: when the levels gained unlock something, remember the first new
 * level until the guide is viewed. The Skills tab flashes while a level is waiting.
 */
function rememberLevelUp({ player, skill, oldLevel, unlocks }) {
  const varbit = levelupListVarbit(levelupName(skill));
  if (varbit == null) return;
  const sender = player.getPacketSender();
  if (unlocks && !guideListDisabled(sender) && !sender.getVarbit(varbit)) sender.sendVarbit(varbit, oldLevel + 1);
  if (!sender.getVarbit(varbit)) return;
  const flashside = flashsideVarbit();
  if (flashside != null && !sender.getVarbit(flashside)) sender.sendVarbit(flashside, FLASH_SKILLS_TAB);
}

/** All Settings' "Level-up guide list" (row 494) off: option_level_up_guide_list_disabled (20159). */
function guideListDisabled(sender) {
  const varbit = api.core.CacheDefinitions.getVarbitId("option_level_up_guide_list_disabled");
  return varbit != null && sender.getVarbit(varbit) === 1;
}

/** Clicking the Skills tab stops its level-up flash. */
function skillsTabClicked(player) {
  const sender = player.getPacketSender();
  const flashside = flashsideVarbit();
  if (flashside != null && sender.getVarbit(flashside) === FLASH_SKILLS_TAB) sender.sendVarbit(flashside, 0);
}

/**
 * The new-style guide's highlight for a stat with a level-up waiting: [mode, from, to], after
 * clearing the waiting level. None waiting (or the stat has no varbit) highlights nothing.
 */
function takeNewUnlocks(player, statChild) {
  const varbit = levelupListVarbit(LEVELUP_LIST_BY_STAT.get(statChild));
  if (varbit == null) return [0, 0, 0];
  const sender = player.getPacketSender();
  const from = sender.getVarbit(varbit);
  if (!from) return [0, 0, 0];
  sender.sendVarbit(varbit, 0);
  if (guideListDisabled(sender)) return [0, 0, 0];
  const skill = api.core.Skill.VALUES.find((stat) => levelupName(stat) === LEVELUP_LIST_BY_STAT.get(statChild));
  const to = skill ? player.getSkillManager().getMaxLevel(skill) : from;
  return [NEW_UNLOCKS_MODE, from, Math.max(from, to)];
}

function materialsFlags(guideSkill) {
  return guideSkill === CONSTRUCTION_GUIDE || guideSkill === SAILING_GUIDE ? IF_SCRIPT_TRIGGER : 0;
}

function openGuide(player, guideSkill, statChild) {
  const sender = player.getPacketSender();
  if (!sender.getVarbit(NEW_STYLE_VARBIT)) {
    sender.sendSubInterface(FLOATER_UID, OLD_GUIDE, OVERLAY);
    sender.sendInterfaceScript(SKILL_GUIDE_CONTENT_INIT, [guideSkill, 0, 0, 0]);
    sender.sendInterfaceFlagsRange((OLD_GUIDE << 16) | OLD_GUIDE_ICONS, -1, -1, materialsFlags(guideSkill));
    return;
  }
  // Live clears the waiting level before it opens the guide.
  const highlight = statChild === undefined ? [0, 0, 0] : takeNewUnlocks(player, statChild);
  sender.sendSubInterface(FLOATER_UID, GUIDE, OVERLAY);
  sender.sendInterfaceFlagsRange(uid(GUIDE_LIST), -1, -1, materialsFlags(guideSkill));
  sender.sendInterfaceFlagsRange(uid(GUIDE_TABS), 0, TAB_SLOTS, OP1);
  sender.sendInterfaceScript(SKILL_GUIDE_V2_INIT, [guideSkill, ...highlight]);
}

/**
 * The stats' "View <skill> guide": op 2 unless another plugin claims the click first (the PvP
 * level prompt), or op 3 where SetSkillLevel moved it.
 */
function viewGuide(event) {
  const guideSkill = GUIDE_SKILL_BY_STAT.get(Number(event.childId));
  const op = Number(event.opId ?? event.action);
  if (guideSkill === undefined || (op !== VIEW_GUIDE_OP && op !== MOVED_VIEW_GUIDE_OP)) return;
  event.handled = true;
  if (op === VIEW_GUIDE_OP) {
    const offer = { player: event.player, childId: Number(event.childId), handled: false };
    api.emitCustomEvent("skills:stat-clicked", offer);
    if (offer.handled) return;
  }
  openGuide(event.player, guideSkill, Number(event.childId));
}

/** A link inside the guide to another skill's guide: the skill comes as the trigger's one int. */
function followSkillLink(event) {
  if (!event.scriptTrigger) return;
  const guideSkill = readTriggerInt(event.argsData);
  if (!GUIDE_SKILLS.has(guideSkill)) return;
  event.handled = true;
  openGuide(event.player, guideSkill);
}

/**
 * "View-journal" on a Quest XP row: cache script 9189 sends the quest table row's id column as
 * the trigger's one int. Live OSRS closes the guide and opens that quest's journal, as the quest
 * list's "Read journal" does.
 */
function viewQuestJournal(event) {
  if (!event.scriptTrigger) return;
  const questId = readTriggerInt(event.argsData);
  if (!hasQuestJournal(questId)) return;
  event.handled = true;
  event.player.getPacketSender().closeInterface(GUIDE);
  openQuestJournal(event.player, questId);
}

/** Cache scripts 9344/9345 send the construction entry's display obj, keyed by the corresponding build table. */
function constructionMaterials(itemId) {
  const { CacheDefinitions, ItemIdentifiers } = api.core;
  const item = CacheDefinitions.getItem(itemId);
  if (!item?.name) return null;

  // 236/3947, tick 634: the generic armour icon sends the mithril display recipe.
  // The guide and build icons share their cache model. Keep the guide's name in the reply.
  const recipeItemId = itemId === CacheDefinitions.getObjId("poh_guide_armour")
    ? CacheDefinitions.getObjId("poh_trophy_armour_mithril") : itemId;

  const roomTable = CacheDefinitions.getDbTableId("poh_room");
  const roomObj = CacheDefinitions.getDbColumn(roomTable, "room_obj");
  const room = CacheDefinitions.getDbTableRows(roomTable).find((row) => row.int(roomObj, -1) === itemId);
  if (room) {
    const cost = room.int(CacheDefinitions.getDbColumn(roomTable, "cost"));
    return { name: item.name, materials: [ItemIdentifiers.COINS, cost] };
  }

  for (const [tableName, objName, materialsName] of [
    ["furniture", "model_obj", "material_cost"],
    ["amenity", "dummyobj", "materials"],
  ]) {
    const table = CacheDefinitions.getDbTableId(tableName);
    const obj = CacheDefinitions.getDbColumn(table, objName);
    const materials = CacheDefinitions.getDbColumn(table, materialsName);
    const row = CacheDefinitions.getDbTableRows(table).find((candidate) => candidate.int(obj, -1) === recipeItemId && candidate.column(materials).length > 0);
    if (row) return { name: item.name, materials: row.column(materials) };
  }
  return null;
}

/** Every line's worth of materials for a display item: a boat part has one for each boat type. */
function materialsOf(itemId) {
  const construction = constructionMaterials(itemId);
  if (construction) return [construction];
  return (boatMaterials(api.core, itemId) ?? []).map(({ name, materials }) => ({ name, materials: materials.flat() }));
}

function checkMaterials(event) {
  if (!event.scriptTrigger || !event.player.getPacketSender().isSubInterfaceOpen(event.groupId)) return;
  const args = readTriggerInts(event.argsData, 2);
  if (!args || !MATERIAL_REQUESTS.has(args[0])) return;
  for (const list of materialsOf(args[1])) if (tellMaterials(event.player, list)) event.handled = true;
}

/**
 * The items the guide counts for a material: any nails for Construction's generic ones, and for a boat's Steel nails the
 * Mithril ones too (rsprox 3792 ticks 14426 and 14433, 908 tick 34018). Only the colour: building still takes Steel nails.
 */
function countedAs(id) {
  const { ItemIdentifiers } = api.core;
  if (id === ANY_NAILS_OBJ) return nailIds(ItemIdentifiers);
  return id === ItemIdentifiers.STEEL_NAILS ? [id, ItemIdentifiers.MITHRIL_NAILS] : [id];
}

/** "Steel keel (skiff): 10 x Steel keel parts, 5 x Lead bar", red where the inventory is short. */
function tellMaterials(player, { name, materials }) {
  const { CacheDefinitions, ChatTextLayout } = api.core;
  const inventory = player.getInventory();
  const parts = [];
  for (let i = 0; i + 1 < materials.length; i += 2) {
    const id = materials[i];
    const item = CacheDefinitions.getItem(id);
    const amount = materials[i + 1];
    if (!item?.name || amount < 0) continue;
    const held = countedAs(id).reduce((total, kind) => total + inventory.getAmount(kind), 0);
    const label = amount + "\u00a0x\u00a0" + item.name; // "25000 x Air rune": live has no separator, rsprox 937
    parts.push(held < amount ? "<col=ef1020>" + label + "</col>" : label);
  }
  if (!parts.length) return false;
  // Use the game chat font (495) and a fixed-width budget that reproduces the 3947 split.
  for (const line of ChatTextLayout.colouredLines(name + ": " + parts.join(", "), 479, 495)) {
    player.sendMessage(line);
  }
  return true;
}

/** if_triggeroplocal arguments: ints as zigzag varints. */
function readTriggerInts(argsData, count) {
  const ints = [];
  let value = 0;
  let shift = 0;
  for (const byte of argsData ?? []) {
    if (shift === 28 && byte > 0x0f) return undefined;
    value |= (byte & 0x7f) << shift;
    if ((byte & 0x80) !== 0) {
      shift += 7;
      continue;
    }
    ints.push((value >>> 1) ^ -(value & 1));
    if (ints.length === count) return ints;
    value = 0;
    shift = 0;
  }
  return undefined;
}

function readTriggerInt(argsData) {
  return readTriggerInts(argsData, 1)?.[0];
}

function closeGuide(event, group) {
  event.handled = true;
  event.player.getPacketSender().closeInterface(group);
}

function onInterfaceClick(event) {
  const groupId = Number(event.groupId);
  const childId = Number(event.childId);
  if (SKILLS_TAB_STONES.get(groupId) === childId) skillsTabClicked(event.player);
  if (groupId === STATS) viewGuide(event);
  else if (groupId === GUIDE && childId === GUIDE_CLOSE) closeGuide(event, GUIDE);
  else if (groupId === OLD_GUIDE && childId === OLD_GUIDE_CLOSE) closeGuide(event, OLD_GUIDE);
  else if (groupId === GUIDE && childId === GUIDE_SKILL_LINK) followSkillLink(event);
  else if (groupId === GUIDE && childId === GUIDE_QUEST_LINK) viewQuestJournal(event);
  else if ((groupId === GUIDE && childId === GUIDE_LIST) || (groupId === OLD_GUIDE && childId === OLD_GUIDE_ICONS)) checkMaterials(event);
}

module.exports = {
  name: "SkillGuide",
  description: "Opens the skill guide (new or old style, as All Settings chooses) when you pick View guide on a Skills tab stat, highlighting what your level-ups since you last looked unlocked (the Skills tab flashes until clicked), opens a quest's journal from the Quest XP tab, and lists the materials of what Construction and Sailing build.",
  STATS,
  SKILLS_TAB_STONES,
  MOVED_VIEW_GUIDE_OP,
  statName,
  statOps,
  register(pluginApi) {
    api = pluginApi;
    pluginApi.onInterfaceActionClick(onInterfaceClick);
    pluginApi.onCustomEvent("level-up:announced", rememberLevelUp);
  },
};

module.exports._test = { GUIDE_SKILL_BY_STAT, LEVELUP_LIST_BY_STAT, NEW_UNLOCKS_MODE, readTriggerInt, SKILL_GUIDE_V2_INIT, SKILL_GUIDE_CONTENT_INIT };
