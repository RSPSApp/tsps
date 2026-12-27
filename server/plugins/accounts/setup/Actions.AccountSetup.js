"use strict";

// The account changes every tool shares: the agent MCP's bot_plan op run setup (a plan's player setup), the staff ::commands, a bot
// script's sdk.admin, scenario tests and bot deployments all change a player through these, and
// the account setup format (Setup.AccountSetup.js) is these in one checked object.
//
// No rights are checked here. Whoever calls decides who may: a command checks the staff member's
// rank, sdk.admin is for bot scripts and the agent MCP, a plan's player setup is plans' and the agent MCP's.

let coreApi = null;

/** Hands the module api.core; whoever loads first (a plugin's register, applySetup) does. */
function init(api) {
  coreApi = api;
}

function core() {
  if (!coreApi) throw new Error("account actions: init(api.core) first");
  return coreApi;
}
const FULL = 100;
const SKULL_SECONDS = 20 * 60;
const VENOM_FIRST_HIT = 6;
const GODMODES = Object.freeze(["health", "prayer", "run", "runes", "special", "noclip", "invisible"]);

function refreshLook(player) {
  const c = core();
  c.BonusManager?.update?.(player);
  c.WeaponInterfaceManager?.assign?.(player);
  player.getUpdateFlag?.().flag?.(c.Flag.APPEARANCE);
}

// --- Skills ------------------------------------------------------------------------------

/** A skill at exactly this experience, its level and current level to match (boosts and drains go). */
function setExperience(player, skill, xp) {
  const { SkillManager, Skill } = core();
  const level = SkillManager.getLevelForExperience(xp);
  const skills = player.getSkillManager();
  skills.setExperiences(skill, xp, false).setMaxLevels(skill, level, false).setCurrentLevel(skill, level, false);
  if (skill === Skill.HITPOINTS) player.setHitpoints?.(level);
  skills.updateSkill?.(skill);
  return level;
}

/** A skill at this level, with that level's experience. */
function setLevel(player, skill, level) {
  return setExperience(player, skill, core().SkillManager.getExperienceForLevel(level));
}

/** The current level, above or below the real one (a boost or a drain). */
function setCurrentLevel(player, skill, level) {
  const skills = player.getSkillManager();
  skills.setCurrentLevel(skill, level, false);
  if (skill === core().Skill.HITPOINTS) player.setHitpoints?.(level);
  skills.updateSkill?.(skill);
}

/** Every skill at its highest level (99, or what the server allows), or back to a new account's. */
function setAllLevels(player, maxed) {
  const { Skill, SkillManager } = core();
  for (const skill of Skill.values()) {
    setLevel(player, skill, maxed ? SkillManager.getMaxAchievingLevel(skill) : skill === Skill.HITPOINTS ? 10 : 1);
  }
  refreshLook(player);
}

/** Raises the current level by `by`, to at most `cap`, as a potion would. */
function boost(player, skill, by, cap) {
  player.getSkillManager().increaseCurrentLevel(skill, by, cap);
}

// --- Items -------------------------------------------------------------------------------

/** An item with what it remembers of itself (its charges). */
function itemOf({ id, amount, meta }) {
  const item = new (core().Item)(id, amount);
  for (const [key, value] of Object.entries(meta ?? {})) item.setMetaValue(key, structuredClone(value));
  return item;
}

/** Puts items in the inventory: `{ id, amount, slot? }`, slotted ones first. Throws when there's no room. */
function placeInventory(player, items) {
  const { Item } = core();
  const inventory = player.getInventory();
  for (const item of items.filter((entry) => entry.slot !== undefined)) inventory.setItem(item.slot, itemOf(item));
  for (const item of items.filter((entry) => entry.slot === undefined)) {
    const stackable = new Item(item.id).getDefinition().isStackable();
    if (inventory.getFreeSlots() < (stackable ? 1 : item.amount)) throw new Error("inventory: not enough room");
    inventory.add(itemOf(item), false);
  }
  inventory.refreshItems?.();
}

/** Adds items to the inventory as the container does (what doesn't fit is refused with its message). */
function addItem(player, id, amount) {
  player.getInventory().adds(id, amount);
}

/** Gives as much of an item as fits in the inventory; returns how many went in. */
function giveItem(player, id, amount) {
  const inventory = player.getInventory();
  const room = inventory.getAddableAmount(new (core().Item)(id, amount));
  const before = inventory.getAmount(id);
  if (room > 0) inventory.adds(id, room);
  return inventory.getAmount(id) - before;
}

/** Tops the inventory up to `amount` of an item (a tool); true when it holds that many. */
function ensureItem(player, id, amount = 1) {
  const inventory = player.getInventory();
  const missing = amount - inventory.getAmount(id);
  if (missing > 0) inventory.adds(id, missing);
  return inventory.getAmount(id) >= amount;
}

/** The best tool ("axe", "pickaxe") the player's levels allow on this world, by item id, or null (a members tool is none on a free world). */
function bestTool(player, kind) {
  const { Skill, CacheDefinitions, WorldDefinition } = core();
  const members = WorldDefinition.isMembersWorld();
  const usable = (tool) => members || CacheDefinitions.getItem(tool.id)?.isMembers !== true;
  if (kind === "axe") {
    const level = player.getSkillManager().getCurrentLevel(Skill.WOODCUTTING);
    return require("../../skills/Woodcutting.plugin").findBestUsableAxeByLevel(level, usable)?.id ?? null;
  }
  if (kind === "pickaxe") {
    const level = player.getSkillManager().getCurrentLevel(Skill.MINING);
    // The standard pickaxes only: not the league's Echo pickaxe or a crystal one.
    return (require("../../skills/Mining.plugin").PICKAXES_DESC ?? [])
      .find((entry) => entry.standard && level >= entry.requiredLevel && usable(entry))?.id ?? null;
  }
  throw new Error(`No tool kind '${kind}'`);
}

/** Puts the best tool of a kind in the inventory (none if it already has one of that kind's tier or better is not checked: it has that very tool). */
function ensureBestTool(player, kind) {
  const id = bestTool(player, kind);
  return id === null ? false : ensureItem(player, id, 1);
}

/**
 * Moors a boat of `type` ("raft", "skiff", "sloop") with a bronze salvaging hook for the player at The Pandemonium when it
 * owns none, as a player's `::raft` does until boats can be bought. `parts` are the tiers it was built up to (hull, keel, sails, helm:
 * 0 is the first). True when it has a boat.
 */
function giveBoat(player, type = "raft", parts = {}) {
  if (player.getSailing().boats.length) return true;
  const { Sailing } = require("../../../src/main/typescript/elvarg/game/content/sailing/Sailing");
  const Facilities = require("../../skills/sailing/BoatFacilities.Sailing");
  const boat = Sailing.giveBoat(player, type, "the_pandemonium", require("../../skills/sailing/SailingContent.Sailing").randomBoatName());
  if (!boat) return false;
  Object.assign(boat.parts, parts);
  const hook = Facilities.facilityNamed("bronze salvaging hook");
  const spot = Facilities.hotspotsOf(type).find((hotspot) => hotspot.allowed.includes(hook));
  if (spot) Facilities.setFacility(boat, spot.id, hook);
  require("../../skills/sailing/BoatVarbits.Sailing").sendBoatVarbits(player);
  return true;
}

/** Takes up to `amount` of an item out of the inventory. */
function takeItem(player, id, amount) {
  if (amount > 0) player.getInventory().deleteNumber(id, amount);
}

/** Removes `amount` of what an inventory slot holds. */
function takeSlot(player, slot, amount = 1) {
  player.getInventory().deleteAtSlot(slot, amount);
}

/** Wears an item in its slot (or `slot`), replacing what was there. */
function wear(player, id, amount = 1, slot = core().ItemDefinition.forId(id).getEquipmentType().getSlot(), meta = null) {
  if (slot < 0) throw new Error(`item ${id} cannot be worn`);
  const equipment = player.getEquipment();
  if (!meta && equipment.getItems()[slot]?.getId?.() === id && equipment.getItems()[slot].getAmount() >= amount) return;
  equipment.setItem(slot, itemOf({ id, amount, meta }));
  equipment.refreshItems?.();
  refreshLook(player);
}

/**
 * Loads a PvP preset kit (`{ name, inventory, equipment: [{ id, amount }], stats, spellbook,
 * autocast }`): its gear replaces what the player holds, as a preset is loaded, with none of a
 * player's own preset checks. False when one can't be loaded here.
 */
function loadKit(player, kit) {
  const presets = require("../../modes/pvp/Presets.PvpMode");
  const { gameData } = require("../../player-sdk/data/Data.PlayerSdk");
  const autocastSpellId = kit.autocast ? gameData().combatSpell(kit.autocast)?.id ?? -1 : -1;
  const preset = presets.presetFromKit({ ...kit, autocastSpellId });
  player.setAttribute(presets.CURRENT_PRESET_ATTRIBUTE, preset);
  return presets.applyPreset(player, preset, { server: true }) === true;
}

/** Adds items to the bank's main tab. */
function bank(player, items) {
  for (const item of items) player.getBank(0).add(new (core().Item)(item.id, item.amount), false);
}

/** Empties the inventory, the worn items or every bank tab. */
function clear(player, section) {
  if (section === "inventory") player.getInventory().resetItems().refreshItems?.();
  else if (section === "equipment") {
    player.getEquipment().resetItems().refreshItems?.();
    refreshLook(player);
  } else if (section === "bank") for (const tab of player.getBanks?.() ?? []) tab?.resetItems?.();
  else throw new Error(`clear: inventory, equipment or bank, not ${section}`);
}

// --- Quests, spellbook, state ----------------------------------------------------------------

/** Puts a quest at a stage (QuestRuntime's quest object); quest points follow completion. */
function setQuestStage(player, quest, stage) {
  const QuestRuntime = require("../../quests/QuestRuntime");
  const wasComplete = quest.isComplete(player);
  quest.setStage(player, stage);
  const isComplete = quest.isComplete(player);
  if (wasComplete === isComplete) return;
  const points = Math.max(0, (Number(player.getAttribute(QuestRuntime.QUEST_POINTS_ATTRIBUTE)) || 0)
    + (isComplete ? 1 : -1) * (quest.questPoints || 0));
  player.setAttribute(QuestRuntime.QUEST_POINTS_ATTRIBUTE, points);
  player.getPacketSender().sendConfig(QuestRuntime.QUEST_POINTS_VARP, points);
}

function setSpellbook(player, book) {
  player.setSpellbook(book);
  player.getPacketSender().sendTabInterface(6, book.getInterfaceId());
}

function setHitpoints(player, value) {
  player.setHitpoints(value);
}

function setPrayerPoints(player, value) {
  setCurrentLevel(player, core().Skill.PRAYER, value);
}

function setRunEnergy(player, value) {
  player.setRunEnergy(value);
  player.getPacketSender().sendRunEnergy?.();
}

function setSpecialEnergy(player, value) {
  player.setSpecialPercentage(value);
  core().CombatSpecial?.updateBar?.(player);
}

function setRunning(player, on) {
  player.setRunning(on);
  player.getPacketSender().sendConfig?.(require("../../player-sdk/client/write/Messages.PlayerSdk").VARP_RUN, on ? 1 : 0);
  player.getPacketSender().sendRunStatus?.();
}

function setAutoRetaliate(player, on) {
  player.setAutoRetaliate(on);
  player.getPacketSender().sendConfig?.(require("../../player-sdk/client/write/Messages.PlayerSdk").VARP_AUTO_RETALIATE, on ? 0 : 1);
}

/** "white" or "red" for a 20-minute skull, false for none. */
function setSkull(player, skull) {
  const c = core();
  if (skull === false) player.setSkullTimer(0);
  else c.CombatFactory.skull(player, skull === "red" ? c.SkullType.RED_SKULL : c.SkullType.WHITE_SKULL, SKULL_SECONDS);
}

function setAttribute(player, key, value) {
  player.setAttribute(key, value);
}

function setVarp(player, id, value) {
  player.getPacketSender().sendConfig(id, value);
}

function setVarbit(player, id, value) {
  player.getPacketSender().sendVarbit(id, value);
}

/** Moves the player there at once. */
function moveTo(player, x, y, z = 0) {
  player.moveTo(new (core().Location)(x, y, z));
}

/** Teleports with the normal spellbook animation (no runes, no requirement checks). */
function teleport(player, x, y, z = 0) {
  const c = core();
  c.TeleportHandler.teleport(player, new c.Location(x, y, z), c.TeleportType.NORMAL, false);
}

// --- Health ------------------------------------------------------------------------------

/** Every level back to its real one, full run and special energy. */
function heal(player) {
  const { Skill } = core();
  const skills = player.getSkillManager();
  for (const skill of Skill.values()) skills.setCurrentLevel(skill, skills.getMaxLevel(skill), false);
  player.setHitpoints?.(skills.getMaxLevel(Skill.HITPOINTS));
  setRunEnergy(player, FULL);
  setSpecialEnergy(player, FULL);
}

/** No poison, venom, disease, freeze or stun. */
function cure(player) {
  const c = core();
  player.setVenomed(false);
  player.setPoisonDamage(0);
  c.PluginManager.emitCustomEvent("disease:cure", { player });
  for (const key of ["FREEZE", "STUN"]) player.getTimers().cancel(c.TimerKey[key]);
}

/** Poisons at this severity (5 a point of the first hit), or ends poison and venom with 0. */
function poison(player, severity) {
  if (!severity) {
    player.setVenomed(false);
    player.setPoisonDamage(0);
    return;
  }
  core().CombatFactory.poisonEntity(player, severity, 1);
}

/** Envenoms (true) or ends venom and poison (false). */
function venom(player, on) {
  if (on) core().CombatFactory.poisonEntity(player, VENOM_FIRST_HIT, 2);
  else poison(player, 0);
}

/** Starts a disease at this first hit, or cures it with 0. */
function disease(player, firstHit) {
  const { PluginManager: PM } = core();
  if (firstHit) PM.emitCustomEvent("disease:inflict", { player, value: firstHit });
  else PM.emitCustomEvent("disease:cure", { player });
}

/** Seconds of antipoison protection; 0 ends it. */
function poisonImmunity(player, seconds) {
  const clock = player.getCombat().getPoisonClock();
  if (seconds > 0) clock.start(seconds, "setup"); else clock.stop();
}

/**
 * Turns a session testing mode on or off (infinite hitpoints, prayer, run, runes or special
 * attack; noclip; invisible), as the admin panel does; it ends at logout.
 */
/**
 * Changes the character's looks: `gender` (0 male, 1 female) first, which puts that gender's default kits and colours
 * back, then `kits` and `colors`, each a list of [look slot, value]. A kit is an identity kit id (-1 none: a beard on a
 * woman), a colour a palette index; the skin palette is open here, its Halloween unlocks do not apply to an account setup.
 */
function setAppearance(player, { gender, kits = [], colors = [] }) {
  const appearance = player.getAppearance();
  if (gender !== undefined && gender !== appearance.getLook()[0]) {
    const look = [...appearance.getLook()];
    look[0] = gender;
    appearance.setLookArray(look);
    appearance.set();
  }
  const look = [...appearance.getLook()];
  for (const [slot, value] of [...kits, ...colors]) look[slot] = value;
  appearance.setLookArray(look);
}

/**
 * Testing: sets an NPC's current hitpoints (1 to its maximum), for trying one phase of a fight. Fights that
 * keep their own copy of it (a bar, a phase at 75%) read it on their next tick. Returns { hitpoints, max }.
 */
function setNpcHitpoints(npc, hitpoints) {
  if (!npc || typeof npc.getHitpoints !== "function") throw new Error("setNpcHitpoints: no such NPC");
  const max = npc.getMaxHitpoints();
  if (!Number.isInteger(hitpoints) || hitpoints < 1 || hitpoints > max) throw new Error(`setNpcHitpoints: hitpoints are a whole number 1-${max} (it dies at 0: hit it)`);
  npc.setHitpoints(hitpoints);
  return { hitpoints: npc.getHitpoints(), max };
}

function setGodmode(player, mode, enabled) {
  if (!GODMODES.includes(mode)) throw new Error(`godmode: ${mode} is not one of ${GODMODES.join(", ")}`);
  const event = { player, system: true, action: "set", mode, enabled };
  core().PluginManager.emitCustomEvent("admin:testing-modes", event);
  if (!event.handled) throw new Error(`godmode: ${event.error ?? `${mode} could not be set`}`);
}

/** Whether a session testing mode is on. */
function godmode(player, mode) {
  const event = { player, system: true };
  core().PluginManager.emitCustomEvent("admin:testing-modes", event);
  return event[mode] === true;
}

module.exports = {
  giveBoat,
  init, GODMODES, refreshLook,
  setExperience, setLevel, setCurrentLevel, setAllLevels, boost,
  placeInventory, addItem, giveItem, ensureItem, bestTool, ensureBestTool, takeItem, takeSlot, wear, loadKit, bank, clear,
  setQuestStage, setSpellbook, setHitpoints, setPrayerPoints, setRunEnergy, setSpecialEnergy,
  setRunning, setAutoRetaliate, setSkull, setAttribute, setVarp, setVarbit, moveTo, teleport,
  heal, cure, poison, venom, disease, poisonImmunity, setAppearance, setNpcHitpoints, setGodmode, godmode,
};
