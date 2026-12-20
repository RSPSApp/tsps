"use strict";

/**
 * Deadman sigils (docs/deadman-sigils.md, Wiki: Sigil of ... for Deadman: Armageddon). An unattuned sigil's Attune (or, for the
 * permanent unlocks, Unlock) turns it into its attuned form in place; Unattune turns it back. The attuned form is the
 * state: Deadman only (DeadmanMode:enabled, off by default: normal worlds attach nothing). It works while it sits in the inventory or the bank, survives a save with no attribute, and is kept on death (a bank is needed to attune or unattune).
 */
module.exports = {
  name: "Sigils",
  description: "Deadman-only sigils (DeadmanMode:enabled): Attune and Unattune with three attune slots, permanent unlocks, the speed trio that can't be combined, a cash-out for duplicates, and sigils kept on death (a bank is needed to attune or unattune).",
  members: true,
  register(api) {
    if (api.getPluginConfig("DeadmanMode:enabled", false) !== true) return;
    require("./sigils/Attune.Sigils")(api);
    require("./sigils/Death.Sigils")(api);
  },
};
