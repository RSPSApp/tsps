/**
 * Unnatural Selection (https://oldschool.runescape.wiki/w/Unnatural_Selection), Trailblazer League
 * (2020)'s tier 4 relic: you choose your Slayer assignment, superiors appear 1 in 25, always drop a clue
 * if they can and roll their standard drop table six times. The choice is Culling Spree's offer
 * (Offer.Slayer.js, `slayer:task-offer`) with every eligible task listed, five to a page; the count
 * stays the master's own roll (`amount: "master"`). The superior's rolls and clue are Bloodthirsty's
 * (Reloaded) in the same hooks.
 */
const Common = require("./Common.LeagueRelics");
const { guaranteedClue, topUpRolls } = require("./Bloodthirsty.LeagueRelics");

const effect = Common.data.effects.unnaturalSelection;
/** Superiors that spawned for an owner of the relic. */
const ours = new WeakSet();
let api;

function active(player) {
  return Common.effectActive(player, effect);
}

function taskOffer(request) {
  if (!active(request.player)) return;
  request.choices = effect.taskChoices;
  request.amount = "master";
  // The master's boss task stays on offer, as one of the choices, where he could give it (Like a Boss).
  request.boss = true;
}

function superiorChance(request) {
  if (active(request?.player)) request.chance = Math.min(request.chance, effect.superiorOneIn);
}

function spawned({ player, superior }) {
  if (superior && active(player)) ours.add(superior);
}

function superiorRewards(rewards) {
  if (active(rewards.player)) topUpRolls(api, rewards, effect.superiorRolls);
}

function clueChance(request) {
  if (Array.isArray(request.rules) && request.npc && ours.has(request.npc) && active(request.player)) {
    request.rules.push(guaranteedClue(api, request.player));
  }
}

module.exports = function attach(pluginApi) {
  api = pluginApi;
  api.onCustomEvent("slayer:task-offer", taskOffer);
  api.onCustomEvent("slayer:superior-spawn", superiorChance);
  api.onCustomEvent("slayer:superior-spawned", spawned);
  api.onCustomEvent("slayer:superior-rewards", superiorRewards);
  api.onCustomEvent("npc-drops:tertiary-chance", clueChance);
};
