"use strict";

/**
 * Places that limit what a player brings in, or hold their things meanwhile, keep it so while the player
 * is inside: the Grand Exchange and its Collection Box, ::shops, presets and ::rares stay shut there.
 * Live has none of them inside.
 */
const REFUSALS = Object.freeze({
  "grand-exchange:can-open": null, // the exchange's own message
  "custom-shops:can-open": "You can't open shops here.",
  "presets:can-use": "You can't use presets here.",
  "seasonal-rares:can-claim": null, // ::rares' own message
});

/** Presets and ::rares only, for a place whose own code already keeps the exchange and the shops shut. */
const PRESETS_AND_RARES = Object.freeze(["presets:can-use", "seasonal-rares:can-claim"]);

/** `inside(player)`: whether the player is in the place now. `events`: which of the above to answer (all by default). */
function shutRemoteSupplies(api, inside, events = Object.keys(REFUSALS)) {
  for (const event of events) {
    const message = REFUSALS[event];
    api.onCustomEvent(event, (request) => {
      if (!request.allow || !inside(request.player)) return;
      request.allow = false;
      if (message) request.message = message;
    });
  }
}

module.exports = { shutRemoteSupplies, PRESETS_AND_RARES };
