"use strict";

/**
 * Deadman sigils (SIGILS.md, Wiki: Sigil of ... for Deadman: Armageddon). An unattuned sigil's Attune (or, for the
 * permanent unlocks, Unlock) turns it into its attuned form in place; Unattune turns it back. The attuned form is the
 * state: it works while it sits in the inventory or the bank, survives a save with no attribute, and is kept on death.
 */
module.exports = {
  name: "Sigils",
  description: "Deadman sigils: Attune and Unattune with three attune slots, permanent unlocks, the pairs that can't be combined, a cash-out for duplicates, and sigils kept on death.",
  members: true,
  register(api) {
    require("./sigils/Attune.Sigils")(api);
    require("./sigils/Death.Sigils")(api);
  },
};
