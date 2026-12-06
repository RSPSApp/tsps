/**
 * The Botanist (https://oldschool.runescape.wiki/w/The_Botanist), Trailblazer League (2020)'s tier 5
 * relic. Potions come as their four-dose version with a 95% chance to save the secondary: Friendly
 * Forager's `mix` with this relic's chance. Boosts above base do not drain (`stats:boost-decay`).
 * Not here: farming ticks every minute and doubled farming resources.
 */
const Common = require("./Common.LeagueRelics");
const { mix } = require("./FriendlyForager.LeagueRelics");

module.exports = function attach(api) {
  const effect = Common.data.effects.botanist;
  api.onCustomEvent("herblore:mix", (request) => mix(request, effect));
  api.onCustomEvent("stats:boost-decay", (pause) => {
    if (Common.effectActive(pause.player, effect)) pause.allowed = false;
  });
};
