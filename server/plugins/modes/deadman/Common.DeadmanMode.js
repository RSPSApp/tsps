"use strict";

/**
 * Shared by the permanent-Deadman content units (death rules, entry gates, charms, loot): who takes part, what
 * protection a character has left, what a death would cost, and which charms it holds. All of it is inert unless
 * the world opted in.
 */
const PROFILE = "deadman";
const CONFIG = "DeadmanMode:enabled";
const LOOTING_BAG = "Looting bag";

/** Charm item ids (cache: deadman_nimbleness_charm, _stockpiling_, _accumulation_, _vulnerability_). */
const CHARM = { NIMBLENESS: 30676, STOCKPILING: 30679, ACCUMULATION: 30682, VULNERABILITY: 30685 };

const ITERATIONS = require("./data/iterations.json");

let api = null;

/** The selected iteration's row of data/iterations.json; an unknown value is the default. */
function iteration(pluginApi = api) {
  const rows = ITERATIONS.iterations;
  const id = pluginApi.getPluginConfig("DeadmanMode:iteration", ITERATIONS.default);
  return Object.hasOwn(rows, id) ? rows[id] : rows[ITERATIONS.default];
}

/** Whether the selected iteration has this unit: one with no `units` list has them all but its `without`. */
function includes(unit, pluginApi = api) {
  const { units, without } = iteration(pluginApi);
  return units?.includes(unit) ?? !without?.includes(unit);
}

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

/** A charm works from the inventory, or from a looting bag in the inventory (Wiki: Deadman Mode#Charms). */
function holds(player, charm) {
  if (!participant(player)) return false;
  for (const item of player.getInventory().getValidItems()) {
    if (item.getId() === charm) return true;
    if (item.getDefinition?.()?.getName?.() !== LOOTING_BAG) continue;
    const request = { player, item, contents: [], handled: false };
    api.emitCustomEvent("storage:contents", request);
    if (request.contents.some((entry) => entry?.id === charm)) return true;
  }
  return false;
}

module.exports = { CHARM, ITERATIONS, iteration, includes, enabled, participant, protectedPlayer, riskOf, holds };
