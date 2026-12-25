"use strict";

/**
 * Nimbleness: "Lets you use any shortcut regardless of your Agility level, although item requirements still apply"
 * (Wiki: Nimbleness charm; from a looting bag too since 2 September 2026). Agility asks `agility:waive-level` before
 * it compares a shortcut's level; items, quests and other skills are still checked. Courses are not shortcuts.
 */
const Common = require("./Common.DeadmanMode");

module.exports = function attach(api) {
  if (!Common.enabled(api)) return;
  api.onCustomEvent("agility:waive-level", (waiver) => {
    if (waiver.shortcut && Common.holds(waiver.player, Common.CHARM.NIMBLENESS)) waiver.waived = true;
  });
};
