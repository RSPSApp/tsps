"use strict";

/**
 * Iteration: permanent Deadman (world 345) only. Wiki, Deadman Mode: "Cyclopes in the Warriors' Guild will drop
 * defenders at a rate of 1/25 for bronze through rune, while cyclopes in the basement drop the dragon defender at a
 * rate of 1/50": twice the ordinary 1/50 and 1/100.
 */
const PROFILE = "deadman";
const CONFIG = "DeadmanMode:enabled";

module.exports = function attach(api) {
  if (api.getPluginConfig(CONFIG, false) !== true) return;
  api.onCustomEvent("drops:chance", ({ player, source, rules }) => {
    if (source === "Cyclops" && player?.getProfile?.() === PROFILE) rules.push({ pattern: / defender$/i, multiplier: 2 });
  });
};
