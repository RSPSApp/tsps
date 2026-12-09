"use strict";

// The combat tiers a lobby or practice prompt offers for the bots: the label is what the player
// clicks, the value the tier the castle_wars script kits the bot for (its level band and profile).
const TIER_OPTIONS = Object.freeze([
  ["Novice", "novice"],
  ["Intermediate", "intermediate"],
  ["Veteran", "veteran"],
]);

module.exports = { TIER_OPTIONS };
