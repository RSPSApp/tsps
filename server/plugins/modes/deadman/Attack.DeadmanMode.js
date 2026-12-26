"use strict";

/**
 * Who may attack whom on permanent Deadman (Wiki: Deadman Mode): the same combat bracket, neither in a
 * guarded town, neither under protection, and the attacker risking 100,000 in alchemy value. Nobody can attack
 * another player inside a raid or a Barbarian Assault game (SAFE_ACTIVITIES). Attacking
 * gives a 5-minute skull anywhere, held in instances and while standing still; a kill in single combat gives the killer 1 minute of grace. The Wilderness's own boundary and level range do not apply.
 */
const Safezones = require("./Safezones.DeadmanMode");

const PROFILE = "deadman";
// Wiki: "These level thresholds are 3-75, 76-85 and 86-126."
const BRACKET_TOPS = [75, 85];
const ATTACK_RISK = 100_000;
const SKULL_SECONDS = 5 * 60;

// Wiki: killing a player in a single-combat zone grants a 1-minute grace period in which the killer cannot be
// attacked; attacking, dying or logging out loses it, and so does teleporting away (Wiki changelog, 7 December 2017). 100 ticks = 60 s.
const GRACE_TICKS = 100;
// Wiki: the skull timer does not deplete in an instance or "when standing on the same tile for over around a minute".
const STILL_TICKS = 100;
const GRACE_ATTRIBUTE = "deadman:grace-until";
const GUARDED_TOWN_MESSAGE = "The guards might get annoyed at you if you did that here."; // Wiki: Guard (Deadman Mode), trivia

// Wiki: "The Barbarian Assault active minigame area and the raid dungeons are the only places in Deadman Mode where
// players are unable to attack others outside of guarded areas." The plugins whose private areas those are: the raid or
// the game itself, so its lobby and the way to it stay open to attack.
const SAFE_ACTIVITIES = new Set(["BarbarianAssault", "ChambersOfXeric", "TheatreOfBlood", "TombsOfAmascut", "FracturedArchive"]);

let api;
let core;
const standing = new WeakMap();

function participant(player) {
  return player?.getProfile?.() === PROFILE;
}

function bracketOf(player) {
  const level = player.getSkillManager().getCombatLevel();
  const bracket = BRACKET_TOPS.findIndex((top) => level <= top);
  return bracket === -1 ? BRACKET_TOPS.length : bracket;
}

/** What a death would cost, in high alchemy value: worn and carried (Wiki: "risking at least 100,000 GP in alch value"). */
function riskOf(player) {
  let risk = 0;
  for (const item of [...player.getInventory().getItems(), ...player.getEquipment().getItems()]) {
    if (!item || item.getId() <= 0 || item.getAmount() <= 0) continue;
    risk += Math.max(0, item.getDefinition().getHighAlchValue() | 0) * item.getAmount();
  }
  return risk;
}

function underProtection(player) {
  const request = { player, remainingMilliseconds: 0 };
  api.emitCustomEvent("deadman:protection", request);
  return request.remainingMilliseconds > 0;
}

function inSafeActivity(player) {
  return SAFE_ACTIVITIES.has(player.getPrivateArea?.()?.pluginName);
}

function canAttack(event) {
  const { attacker, target } = event;
  if (!attacker?.isPlayer?.() || !target?.isPlayer?.()) return;
  // Every real player here is a participant; anything else is an invalid mixed deployment, which stays closed.
  if (!participant(attacker) || !participant(target)) {
    event.allow = false;
    return;
  }
  if (inSafeActivity(attacker) || inSafeActivity(target)) {
    event.allow = false;
    return;
  }
  if (target.getAttribute(GRACE_ATTRIBUTE) > core.World.getProcessCycle()) {
    event.allow = false;
    return;
  }
  if (Safezones.zoneAt(attacker.getLocation()) || Safezones.zoneAt(target.getLocation())) {
    event.allow = false;
    event.message = GUARDED_TOWN_MESSAGE;
    return;
  }
  event.allow = bracketOf(attacker) === bracketOf(target)
    && riskOf(attacker) >= ATTACK_RISK
    && !underProtection(attacker) && !underProtection(target);
}

function skullEverywhere(policy) {
  if (!participant(policy.attacker)) return;
  if (policy.applying) policy.attacker.setAttribute(GRACE_ATTRIBUTE, 0);
  policy.anywhere = true;
  policy.seconds = SKULL_SECONDS;
}

function death({ player, killer }) {
  player.setAttribute(GRACE_ATTRIBUTE, 0);
  if (!participant(player) || !killer?.isPlayer?.() || !participant(killer) || killer === player) return;
  if (api.getAreaManager().inMulti(killer)) return;
  killer.setAttribute(GRACE_ATTRIBUTE, core.World.getProcessCycle() + GRACE_TICKS);
}

/** Every teleport that lands (`teleport:landed`); walking, a refused teleport and entering an instance send nothing. */
function teleported({ player }) {
  player.setAttribute(GRACE_ATTRIBUTE, 0);
}

function logout({ player }) {
  player.setAttribute(GRACE_ATTRIBUTE, 0);
  standing.delete(player);
}

/** Pauses the skull countdown in an instance, or after standing on one tile for a minute. */
function holdSkull(request) {
  const { player } = request;
  if (!participant(player)) return;
  const area = player.getPrivateArea?.();
  if (area && !area.countsAsMainWorld?.()) {
    request.hold = true;
    return;
  }
  const at = player.getLocation();
  const cycle = core.World.getProcessCycle();
  let seen = standing.get(player);
  // The hook only runs while skulled: a gap since the last call means an earlier skull's stillness does not count.
  if (!seen || !at.equals(seen.at) || cycle - seen.last > 1) standing.set(player, seen = { at, since: cycle, last: cycle });
  seen.last = cycle;
  if (cycle - seen.since >= STILL_TICKS) request.hold = true;
}

function deferWilderness(policy) {
  if (participant(policy.attacker)) policy.defer = true;
}

module.exports = function attach(pluginApi) {
  if (pluginApi.getPluginConfig("DeadmanMode:enabled", false) !== true) return;
  api = pluginApi;
  core = api.core;
  api.onCanAttack(canAttack);
  api.onPlayerDeath(death);
  api.onPlayerLogout(logout);
  api.onCustomEvent("teleport:landed", teleported);
  api.onCustomEvent("player:skull-hold", holdSkull);
  api.onCustomEvent("combat:pvp-skull", skullEverywhere);
  api.onCustomEvent("wilderness:attack-policy", deferWilderness);
};

module.exports._test = { bracketOf, riskOf };
