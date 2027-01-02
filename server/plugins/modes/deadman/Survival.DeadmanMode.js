"use strict";

/**
 * Iteration: permanent Deadman (world 345) only. The ways out of a fight that Deadman takes away (Wiki: Deadman Mode):
 * the ring of life's effect, which the Defence cape shares ("The ring of life effect was disabled in Deadman Mode", 30
 * August 2023), and the escape crystal (13 November 2024, "now disabled in the permanent Deadman World"; inside the
 * Theatre of Blood and Tombs of Amascut their own units still answer it). A skulled player is also refused at the doors
 * the Wiki closes to the skulled (26 January 2017, 12 and 26 March 2025): the hell-rat behemoths' curtains, the Fortis
 * Colosseum, a private Hueycoatl fight and the rowboat dive on Fossil Island. No source words the refusal; the line is ours.
 * During combat they can't get away into Death's Office (23 July 2020, "if they've been in combat ... in the previous few
 * seconds"); ours: the seconds are the Corporeal Beast's cave's (EnteringInCombat), and a fight with anyone counts. The
 * Theatre of Blood (24 February 2021, "while under attack from another player") asks that itself, of everyone.
 */
const Entering = require("../../combat/EnteringInCombat");

const PROFILE = "deadman";
const CONFIG = "DeadmanMode:enabled";
const COLOSSEUM_TUNNEL = 50751;
const SKULLED = "You can't do that while you're skulled.";

/** The Death's Domain entrances' names, as the office registers them. */
const OFFICE = /^Death's Domain$/i;

const deadman = (player) => player?.getProfile?.() === PROFILE;
const skulled = (player) => deadman(player) && player.isSkulled();

/** `fossil-island:dive`, `hueycoatl:private`, `colosseum:enter` and `hell-rat-behemoths:enter` { player, refused }. */
function refuseSkulled(request) {
  if (!skulled(request.player)) return;
  request.refused = true;
  request.player.sendMessage(SKULLED);
}

module.exports = function attach(api) {
  if (api.getPluginConfig(CONFIG, false) !== true) return;
  api.onCustomEvent("ring-of-life:can-escape", (escape) => {
    if (escape.player?.getProfile?.() === PROFILE) escape.refused = true;
  });
  api.onCustomEvent("escape-crystal:claimed", (query) => {
    if (query.player?.getProfile?.() === PROFILE) query.claimed = true;
  });
  api.onCustomEvent("fossil-island:dive", refuseSkulled);
  api.onCustomEvent("hueycoatl:private", refuseSkulled);
  api.onCustomEvent("colosseum:enter", refuseSkulled);
  api.onCustomEvent("hell-rat-behemoths:enter", refuseSkulled);
  api.onBeforeObjectInteraction((event) => {
    if (event.objectId !== COLOSSEUM_TUNNEL || !skulled(event.player)) return;
    event.player.sendMessage(SKULLED);
    event.handled = true;
  });
  api.onBeforeObjectInteraction((event) => {
    if (event.handled || !deadman(event.player) || !OFFICE.test(event.definition?.getName?.() ?? "")) return;
    if (!Entering.underAttack(event.player)) return;
    event.player.sendMessage(Entering.UNDER_ATTACK);
    event.handled = true;
  });
};
