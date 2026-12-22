"use strict";

/**
 * Iteration: permanent Deadman (world 345) only. The ways out of a fight that Deadman takes away (Wiki: Deadman Mode):
 * the ring of life's effect, which the Defence cape shares ("The ring of life effect was disabled in Deadman Mode", 30
 * August 2023), and the escape crystal (13 November 2024, "now disabled in the permanent Deadman World"; inside the
 * Theatre of Blood and Tombs of Amascut their own units still answer it). A skulled player is also refused at the doors
 * the Wiki closes to the skulled (12 and 26 March 2025): the Fortis Colosseum, a private Hueycoatl fight and the
 * rowboat dive on Fossil Island. No source words the refusal; the line is ours.
 */
const PROFILE = "deadman";
const CONFIG = "DeadmanMode:enabled";
const COLOSSEUM_TUNNEL = 50751;
const SKULLED = "You can't do that while you're skulled.";

const skulled = (player) => player?.getProfile?.() === PROFILE && player.isSkulled();

/** `fossil-island:dive`, `hueycoatl:private` and `colosseum:enter` { player, refused }. */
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
  api.onBeforeObjectInteraction((event) => {
    if (event.objectId !== COLOSSEUM_TUNNEL || !skulled(event.player)) return;
    event.player.sendMessage(SKULLED);
    event.handled = true;
  });
};
