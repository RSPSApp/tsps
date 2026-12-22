"use strict";

/**
 * Places that limit what a player brings in keep that limit while the player is inside: the Grand
 * Exchange and its Collection Box, ::shops and presets stay shut there. Live has none of them inside.
 */
const REFUSALS = Object.freeze({
  "grand-exchange:can-open": null, // the exchange's own message
  "custom-shops:can-open": "You can't open shops here.",
  "presets:can-use": "You can't use presets here.",
});

/** `inside(player)`: whether the player is in the place now. */
function shutRemoteSupplies(api, inside) {
  for (const [event, message] of Object.entries(REFUSALS)) {
    api.onCustomEvent(event, (request) => {
      if (!request.allow || !inside(request.player)) return;
      request.allow = false;
      if (message) request.message = message;
    });
  }
}

module.exports = { shutRemoteSupplies };
