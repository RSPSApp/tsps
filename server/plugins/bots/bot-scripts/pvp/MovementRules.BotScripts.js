"use strict";

// The PvP bots' keep-out rules for the SDK's bot movement: a bot that may only fight stays out of
// the two rows just south of the Wilderness ditch, and, while it has no hotspot, out of the
// Wilderness hotspots other bots fight in.

const { setMovementRules } = require("../../../player-sdk/Movement.PlayerSdk");
const { isOutsideWildernessHotspots } = require("./WildernessHotspotRegistry.BotScripts");

const NON_WILD_STRIP_ROWS = new Set([3523, 3524]);

/** Whether this bot state may only fight (its only autonomous mode is pvp). */
function isPvpOnlyState(state) {
  const modes = state?.autonomy?.allowedAutonomousModes;
  return Array.isArray(modes) && modes.length === 1 && modes[0] === "pvp";
}

const PVP_MOVEMENT_RULES = Object.freeze({
  restricted: isPvpOnlyState,
  rows: NON_WILD_STRIP_ROWS,
  stepCheck: (state) => (state?.pvp?.hotspotId ? null : isOutsideWildernessHotspots),
});

setMovementRules(PVP_MOVEMENT_RULES);

module.exports = { PVP_MOVEMENT_RULES, isPvpOnlyState };
