"use strict";

/**
 * Accumulation: "The amount of runes produced during Runecrafting are multiplied by five" (Wiki: Accumulation
 * charm). Runecrafting asks `runecrafting:rune-multiplier` for each altar craft (the altars and Ourania's); the bonus
 * runes of raiments, blood essence and extracts are not multiplied.
 */
const Common = require("./Common.DeadmanMode");

const MULTIPLIER = 5;

module.exports = function attach(api) {
  if (!Common.enabled(api)) return;
  api.onCustomEvent("runecrafting:rune-multiplier", (request) => {
    if (Common.holds(request.player, Common.CHARM.ACCUMULATION)) request.multiplier *= MULTIPLIER;
  });
};
