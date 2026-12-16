"use strict";

const Deadman = require("../modes/deadman/Common.DeadmanMode");

/**
 * Deadman sigils (docs/deadman-sigils.md, Wiki: Sigil of ... for Deadman: Armageddon). An unattuned sigil's Attune (or, for the
 * permanent unlocks, Unlock) turns it into its attuned form in place; Unattune turns it back. The attuned form is the
 * state: Deadman only (DeadmanMode:enabled, off by default: normal worlds attach nothing). It works while it sits in the inventory or the bank, survives a save with no attribute, and is kept on death (a bank is needed to attune or unattune).
 */
module.exports = {
  name: "Sigils",
  description: "Deadman-only sigils (DeadmanMode:enabled): Attune and Unattune with three attune slots, permanent unlocks, the speed trio that can't be combined, sell-back of duplicates at the Skull Store, sigils kept on death, and the monster drops (a bank is needed to attune or unattune).",
  members: true,
  config: {
    "Sigils:dropRateMultiplier": {
      type: "number", label: "Sigil drop rate multiplier", default: 1, min: 1,
      help: "Deadman worlds only (DeadmanMode:enabled; ignored otherwise). Makes a sigil drop from monsters this many times likelier. 1 is the normal rate (1 in 100,000 divided by the monster's hitpoints).",
    },
  },
  register(api) {
    if (api.getPluginConfig("DeadmanMode:enabled", false) !== true) return;
    // Each iteration is its own ruleset (modes/deadman/data/iterations.json): permanent has no sigils at all.
    if (Deadman.includes("SigilAttune", api)) {
      require("./sigils/Attune.Sigils")(api);
      require("./sigils/Death.Sigils")(api);
    }
    if (Deadman.includes("SigilEffects", api)) require("./sigils/Effects.Sigils")(api);
    if (Deadman.includes("SigilActivated", api)) require("./sigils/Activated.Sigils")(api);
    if (Deadman.includes("SigilDrops", api)) require("./sigils/Drops.Sigils")(api);
  },
};
