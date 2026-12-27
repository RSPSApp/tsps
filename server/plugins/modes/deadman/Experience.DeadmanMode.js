"use strict";

/**
 * Permanent Deadman experience (Wiki "Deadman Mode#Experience", "Update:World 45 & PvP Changes").
 * Sourced endpoints: 20x at level 1 to 10x at level 50+ during the first 12 hours of protection;
 * 10x at level 1 to 5x at level 50+ without protection. Applied to every addExperience with rates
 * (skilling, combat, quest/lamp rewards). In instanced areas the multiplier is capped at 2x, except
 * Construction/Prayer in a player-owned house and everything in Tempoross.
 *
 * NOT sourced: the function between the endpoints and its rounding. Chosen here: linear in the
 * skill's current real level, level 1..50, unrounded (SkillManager then keeps the gain's tenths).
 */
const PROFILE = "deadman";
const PROTECTED_RATES = { start: 20, end: 10 };
const UNPROTECTED_RATES = { start: 10, end: 5 };
const LEVEL_CAP = 50;
const INSTANCE_CAP = 2;
const COMBAT_SKILLS = ["ATTACK", "STRENGTH", "DEFENCE", "RANGED", "MAGIC", "HITPOINTS", "PRAYER"];
const NIGEL = [8390, 8391];
// Shared with the Character Summary's Combat XP button (Summary.SideJournalDefaults.js), so both agree.
const COMBAT_XP_LOCKED_ATTRIBUTE = "skills:combat-xp-locked";
const HITPOINTS_XP_OFF_ATTRIBUTE = "deadman:hitpoints-xp-off";
// Area classes (by name) that keep the full multiplier; the house only for Construction and Prayer.
const HOUSE_AREA = "PlayerHouseInstance";
const HOUSE_SKILLS = ["CONSTRUCTION", "PRAYER"];
const TEMPOROSS_AREA = "TemporossCove";
// Nigel's Wiki transcript prompts; the following "Yes." applies the change.
const TOGGLE_PROMPTS = {
  "Disable combat experience gains?": [COMBAT_XP_LOCKED_ATTRIBUTE, true],
  "Enable combat experience gains?": [COMBAT_XP_LOCKED_ATTRIBUTE, false],
  "Disable hitpoints experience gains?": [HITPOINTS_XP_OFF_ATTRIBUTE, true],
  "Enable hitpoints experience gains?": [HITPOINTS_XP_OFF_ATTRIBUTE, false],
};
const CONDITIONS = {
  "If the player has combat experience enabled:": [COMBAT_XP_LOCKED_ATTRIBUTE, false],
  "If the player has combat experience disabled:": [COMBAT_XP_LOCKED_ATTRIBUTE, true],
  "If the player has hitpoints experience enabled:": [HITPOINTS_XP_OFF_ATTRIBUTE, false],
  "If the player has hitpoints experience disabled:": [HITPOINTS_XP_OFF_ATTRIBUTE, true],
};

/** `bank_chest_access` at every Deadman login (rsprox 241/911399, 236/3915): the Deadman chests by the banks. */
const DEADMAN_CHESTS = 1;

let api;
let core;
const pendingToggle = new WeakMap();

/** Multiplier for a skill at `level` (1-99). Linear between the sourced endpoints. */
function multiplierFor(level, protectedPlayer) {
  const { start, end } = protectedPlayer ? PROTECTED_RATES : UNPROTECTED_RATES;
  const clamped = Math.min(LEVEL_CAP, Math.max(1, level));
  return start - ((start - end) * (clamped - 1)) / (LEVEL_CAP - 1);
}

function isProtected(player) {
  const request = { player, remainingMilliseconds: null };
  api.emitCustomEvent("deadman:protection", request);
  return request.remainingMilliseconds > 0;
}

function skillName(skill) {
  return Object.keys(core.Skill).find((key) => core.Skill[key] === skill);
}

function cappedByInstance(player, name) {
  const area = player.getPrivateArea?.();
  if (!area || area.countsAsMainWorld?.()) return false;
  const kind = area.constructor?.name;
  if (kind === TEMPOROSS_AREA) return false;
  return !(kind === HOUSE_AREA && HOUSE_SKILLS.includes(name));
}

function gate(event) {
  const player = event.player;
  // Fail closed on an invalid mixed-profile deployment: no ordinary-rate fallback.
  if (player?.getProfile?.() !== PROFILE) { event.allow = false; return; }
  const name = skillName(event.skill);
  if (player.getAttribute(COMBAT_XP_LOCKED_ATTRIBUTE) === true && COMBAT_SKILLS.includes(name)) { event.allow = false; return; }
  if (player.getAttribute(HITPOINTS_XP_OFF_ATTRIBUTE) === true && name === "HITPOINTS") { event.allow = false; return; }
  let rate = multiplierFor(player.getSkillManager().getMaxLevel(event.skill), isProtected(player));
  if (cappedByInstance(player, name)) rate = Math.min(rate, INSTANCE_CAP);
  event.multiplier *= rate;
}

/** Nigel's "Could you stop me from gaining XP?" branches: which toggle state the player is in. */
function nigelCondition({ player, npcId, text }) {
  if (!NIGEL.includes(npcId) || player?.getProfile?.() !== PROFILE) return null;
  const entry = CONDITIONS[String(text).trim()];
  return entry ? (player.getAttribute(entry[0]) === true) === entry[1] : null;
}

function noteToggle({ player, npcId, prompt }) {
  if (!NIGEL.includes(npcId)) return;
  const toggle = TOGGLE_PROMPTS[prompt];
  if (toggle) pendingToggle.set(player, toggle); else pendingToggle.delete(player);
}

function chooseToggle({ player, npcId, option }) {
  if (!NIGEL.includes(npcId)) return;
  const toggle = pendingToggle.get(player);
  pendingToggle.delete(player);
  if (option === "Yes." && toggle && player.getProfile?.() === PROFILE) player.setAttribute(toggle[0], toggle[1]);
}

function chestAccess(request) {
  if (request.player.getProfile?.() === PROFILE) request.value = DEADMAN_CHESTS;
}

/** A Deadman chest's "Open", its left click (Wiki, Deadman chest, Trivia). */
function openChest({ player }) {
  if (player.getProfile?.() !== PROFILE) return false;
  player.sendMessage("You can't open this chest in Deadman.");
  return true;
}

/**
 * A Deadman chest's "Toggle XP" (Wiki, Update:Permanent Deadman: World 345 Improvements: "use a Deadman chest to toggle
 * off Combat XP, or just Hitpoints XP individually"). No source shows its menu: Nigel's prompts, and his answers without
 * "Talk to me again" (ours).
 */
function toggleAtChest({ player }) {
  if (player.getProfile?.() !== PROFILE) return false;
  const ask = (kind, attribute) => () => {
    const off = player.getAttribute(attribute) !== true;
    api.sendMultiChatboxPrompt(player, `${off ? "Disable" : "Enable"} ${kind} experience gains?`, "Yes.", () => {
      player.setAttribute(attribute, off);
      player.sendMessage(off ? `You will no longer gain ${kind} experience.` : `You will now gain ${kind} experience again.`);
    }, "No.", () => {});
  };
  api.sendMultiChatboxPrompt(player, "Would you like to adjust earning combat experience or hitpoints experience?",
    "Combat experience.", ask("combat", COMBAT_XP_LOCKED_ATTRIBUTE), "Hitpoints experience.", ask("hitpoints", HITPOINTS_XP_OFF_ATTRIBUTE));
  return true;
}

module.exports = function attach(pluginApi) {
  if (pluginApi.getPluginConfig("DeadmanMode:enabled", false) !== true) return;
  api = pluginApi;
  core = pluginApi.core;
  api.persistAttribute(COMBAT_XP_LOCKED_ATTRIBUTE, false);
  api.persistAttribute(HITPOINTS_XP_OFF_ATTRIBUTE, false);
  api.onCanGainExperience(gate);
  api.onNpcDialogueCondition(nigelCondition);
  api.onCustomEvent("npc-dialogue:menu", noteToggle);
  api.onCustomEvent("npc-dialogue:choice", chooseToggle);
  api.onCustomEvent("bank:chest-access", chestAccess);
  api.onObjectInteraction("Deadman chest", { Open: openChest, "Toggle XP": toggleAtChest });
};
Object.assign(module.exports, {
  multiplierFor, COMBAT_XP_LOCKED_ATTRIBUTE, HITPOINTS_XP_OFF_ATTRIBUTE,
});
