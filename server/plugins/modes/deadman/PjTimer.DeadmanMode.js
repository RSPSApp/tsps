"use strict";

/**
 * Iteration: permanent Deadman (world 345) only. "The PJ timer has been updated to match the Deadman: Annihilation PJ
 * timer of 24 ticks" (Wiki: Deadman Mode#Changes, 21 January 2026): a Deadman character attacked in single-way combat
 * holds that long. Only the player attacked is held, not the one attacking. That is our choice between sources
 * that disagree. For it: "These PvP specific PJ timer mechanics are NOT applied in the Bounty Hunter or Deadman Mode
 * worlds" (Wiki: PJ timer) and Jagex's newest, Deadman: Annihilation (10 November 2025), which counts from the last hit
 * taken. Against it, Jagex's Chambers of Xeric (5 January 2017), Poll 70 (30 April 2020) and Deadman: Armageddon - First
 * Look (21 May 2024). docs/deadman-mode-preparation.md has what each says.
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
