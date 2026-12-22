"use strict";

/**
 * Accumulation: "The amount of runes produced during Runecrafting are multiplied by five" (Wiki: Accumulation
 * charm). Runecrafting asks `runecrafting:rune-multiplier` for each altar craft (the altars and Ourania's); the raiments' bonus
 * runes are a share of the runes made, so they follow the multiplied count; so are guardian essence (Guardians of the Rift), combination runes and chaos cores. Blood essence and extract runes
 * are not multiplied (our choice).
 */
const Common = require("./Common.DeadmanMode");

const MULTIPLIER = 5;

module.exports = function attach(api) {
  if (!Common.enabled(api)) return;
  api.onCustomEvent("runecrafting:rune-multiplier", (request) => {
    if (Common.holds(request.player, Common.CHARM.ACCUMULATION)) request.multiplier *= MULTIPLIER;
  });
};
