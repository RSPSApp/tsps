/**
 * The Botanist (https://oldschool.runescape.wiki/w/The_Botanist), Trailblazer League (2020)'s tier 5
 * relic. Potions come as their four-dose version with a 95% chance to save the secondary: Friendly
 * Forager's `mix` with this relic's chance. Boosts above base do not drain (`stats:boost-decay`, which
 * the potions' timer and the core's Hitpoints timer both ask, the latter with `skill: "HITPOINTS"`). Farming resources are doubled
 * (`farming:pick`). Not here: farming ticks every minute (the growth clock is the world's, not a player's).
 */
const Common = require("./Common.LeagueRelics");
const { mix } = require("./FriendlyForager.LeagueRelics");

const effect = Common.data.effects.botanist;

function mixed(request) {
  mix(request, effect);
}

/** Doubled farming resources: each pick gives twice the produce, for the same Farming XP. */
function picked(pick) {
  if (Common.effectActive(pick.player, effect) && Number.isInteger(pick.amount)) pick.amount *= effect.farmingMultiplier;
}

function holdBoosts(pause) {
  if (Common.effectActive(pause.player, effect)) pause.allowed = false;
}

module.exports = function attach(api) {
  api.onCustomEvent("herblore:mix", mixed);
  api.onCustomEvent("farming:pick", picked);
  api.onCustomEvent("stats:boost-decay", holdBoosts);
};
