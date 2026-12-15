"use strict";

/**
 * Who may attack whom on permanent Deadman (Wiki: Deadman Mode): the same combat bracket, neither in a
 * guarded town, neither under protection, and the attacker risking 100,000 in alchemy value. Attacking
 * gives a 5-minute skull anywhere. The Wilderness's own boundary and level range do not apply.
 */
const Safezones = require("./Safezones.DeadmanMode");

const PROFILE = "deadman";
// Wiki: "These level thresholds are 3-75, 76-85 and 86-126."
const BRACKET_TOPS = [75, 85];
const ATTACK_RISK = 100_000;
const SKULL_SECONDS = 5 * 60;

let api;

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

function canAttack(event) {
  const { attacker, target } = event;
  if (!attacker?.isPlayer?.() || !target?.isPlayer?.()) return;
  // Every real player here is a participant; anything else is an invalid mixed deployment, which stays closed.
  if (!participant(attacker) || !participant(target)) {
    event.allow = false;
    return;
  }
  event.allow = bracketOf(attacker) === bracketOf(target)
    && !Safezones.zoneAt(attacker.getLocation()) && !Safezones.zoneAt(target.getLocation())
    && riskOf(attacker) >= ATTACK_RISK
    && !underProtection(attacker) && !underProtection(target);
}

function skullEverywhere(policy) {
  if (!participant(policy.attacker)) return;
  policy.anywhere = true;
  policy.seconds = SKULL_SECONDS;
}

function deferWilderness(policy) {
  if (participant(policy.attacker)) policy.defer = true;
}

module.exports = function attach(pluginApi) {
  if (pluginApi.getPluginConfig("DeadmanMode:enabled", false) !== true) return;
  api = pluginApi;
  api.onCanAttack(canAttack);
  api.onCustomEvent("combat:pvp-skull", skullEverywhere);
  api.onCustomEvent("wilderness:attack-policy", deferWilderness);
};

module.exports._test = { bracketOf, riskOf };
