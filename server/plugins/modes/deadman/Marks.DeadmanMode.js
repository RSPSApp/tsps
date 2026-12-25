"use strict";

/**
 * Nimbleness: "Boosts the number of marks of grace on the floor from one to five" (Wiki: Nimbleness charm). A lap's
 * mark spawns through Agility's `agility:mark`; the charm multiplies the mark stack. Inert unless the world opted in.
 */
const Common = require("./Common.DeadmanMode");

const MULTIPLIER = 5;

module.exports = function attach(api) {
  if (!Common.enabled(api)) return;
  const MARK = api.core.ItemIds.MARK_OF_GRACE;
  api.onCustomEvent("agility:mark", (spawn) => {
    if (!Common.holds(spawn.player, Common.CHARM.NIMBLENESS)) return;
    for (const entry of spawn.items) if (entry[0] === MARK) entry[1] *= MULTIPLIER;
  });
};
