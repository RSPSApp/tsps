/**
 * Skilling Prodigy (https://oldschool.runescape.wiki/w/Skilling_Prodigy_(Trailblazer_League_2020)),
 * Trailblazer League (2020)'s tier 1 relic: every non-combat skill is boosted by 12, as a real
 * resting-level boost (LevelBoost.LeagueRelics) that reaches every skill's level checks and does not
 * stack with a stew or potion boost (Wiki: "a +5 spicy stew boost will not stack with the +12").
 */
const Common = require("./Common.LeagueRelics");
const attachLevelBoost = require("./LevelBoost.LeagueRelics");

/** The levels the boost already added to each non-combat skill's current level, saved with those levels. */
const APPLIED_ATTRIBUTE = "league:skilling-prodigy-boost-applied";

module.exports = function attach(api) {
  attachLevelBoost(api, Common.data.effects.skillingProdigy, APPLIED_ATTRIBUTE);
};
module.exports.APPLIED_ATTRIBUTE = APPLIED_ATTRIBUTE;
