"use strict";

/**
 * Iteration: permanent Deadman (world 345) only. "The PJ timer has been updated to match the Deadman: Annihilation PJ
 * timer of 24 ticks" (Wiki: Deadman Mode#Changes, 21 January 2026): a Deadman character attacked in single-way combat
 * holds that long. Only the player attacked is held, not the one attacking: "These PvP specific PJ timer mechanics are
 * NOT applied in the Bounty Hunter or Deadman Mode worlds" (Wiki: PJ timer).
 */
const PJ_TICKS = 24;

module.exports = function attach(api) {
  if (api.getPluginConfig("DeadmanMode:enabled", false) !== true) return;
  api.onCustomEvent("pvp:pj-timer", (query) => {
    if (query.character?.getProfile?.() !== "deadman") return;
    query.ms = PJ_TICKS * 600;
    query.both = false;
  });
};
