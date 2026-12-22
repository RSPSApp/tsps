"use strict";

/**
 * Shared by the permanent-Deadman content units (death rules, entry gates): who takes part, what protection a
 * character has left, and what a death would cost. All of it is inert unless the world opted in.
 */
const PROFILE = "deadman";
const CONFIG = "DeadmanMode:enabled";

let api = null;

/** Whether the world opted in; remembers the api for the queries below. */
function enabled(pluginApi) {
  if (pluginApi.getPluginConfig(CONFIG, false) !== true) return false;
  api = pluginApi;
  return true;
}

function participant(player) {
  return player?.getProfile?.() === PROFILE;
}

/** Whether the character still has PvP protection (the preparation unit answers `deadman:protection`). */
function protectedPlayer(player) {
  const query = { player, remainingMilliseconds: null };
  api.emitCustomEvent("deadman:protection", query);
  return query.remainingMilliseconds > 0;
}

/** What a death would cost, in high alchemy value, worn and carried (Wiki: Deadman Mode#Risk: "risking at least ... in alch value"). */
function riskOf(player) {
  let risk = 0;
  for (const item of [...player.getInventory().getItems(), ...player.getEquipment().getItems()]) {
    if (!item || item.getId() <= 0 || item.getAmount() <= 0) continue;
    risk += Math.max(0, item.getDefinition().getHighAlchValue() | 0) * item.getAmount();
  }
  return risk;
}

module.exports = { enabled, participant, protectedPlayer, riskOf };
