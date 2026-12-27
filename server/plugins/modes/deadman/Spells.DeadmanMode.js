"use strict";

/**
 * Iteration: permanent Deadman (world 345). Wiki, Deadman Mode: "Single-way combat areas in Deadman Mode worlds now
 * have the same restrictions for Teleother, Tele Group, and other Lunar spells as single-way areas within the
 * Wilderness", and "Teleother and Tele Group spells cannot be cast in single-way combat areas". PvP is not tied to the
 * Wilderness there, so every tile outside multicombat counts. "Energy Transfer cannot be cast on players who have
 * recently been in combat", in multicombat too: the spell itself holds the PvP worlds' length and line.
 */
const PROFILE = "deadman";
const CONFIG = "DeadmanMode:enabled";

module.exports = function attach(api) {
  if (api.getPluginConfig(CONFIG, false) !== true) return;
  api.onCustomEvent("magic:single-way-restricted", (request) => {
    if (request.player?.getProfile?.() === PROFILE && !api.getAreaManager().inMulti(request.player)) request.restricted = true;
  });
  api.onCustomEvent("magic:recent-combat-restricted", (request) => {
    if (request.player?.getProfile?.() === PROFILE) request.restricted = true;
  });
};
