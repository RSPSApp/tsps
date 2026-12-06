/**
 * Unnatural Selection (https://oldschool.runescape.wiki/w/Unnatural_Selection), Trailblazer League
 * (2020)'s tier 2 relic: you choose your Slayer assignment, and superiors appear 1 in 25. The choice
 * is Culling Spree's offer (Offer.Slayer.js, `slayer:task-offer`) with every eligible task listed.
 * Not here: the superiors' guaranteed clue and six drop rolls.
 */
const Common = require("./Common.LeagueRelics");

module.exports = function attach(api) {
  const effect = Common.data.effects.unnaturalSelection;
  api.onCustomEvent("slayer:task-offer", (request) => {
    if (!Common.effectActive(request.player, effect)) return;
    request.choices = effect.taskChoices;
    request.amount = { min: effect.taskAmount[0], max: effect.taskAmount[1] };
  });
  api.onCustomEvent("slayer:superior-spawn", (request) => {
    if (Common.effectActive(request?.player, effect)) request.chance = Math.min(request.chance, effect.superiorOneIn);
  });
};
