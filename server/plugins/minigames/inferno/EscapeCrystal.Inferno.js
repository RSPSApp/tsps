"use strict";

/**
 * The escape crystal in the Inferno (Wiki: Escape crystal, "Where it works"): it ends the run as
 * leaving through the cave does, by TzHaar-Ket-Keh, with the failed run's TokKul. The shared
 * EscapeCrystal plugin decides when it fires and uses it up (`escape-crystal:escape`).
 */
const Run = require("./Run.Inferno");

function escape(request) {
  if (request.handled || !Run.sessionOf(request.player)) return;
  request.handled = true;
  const { player } = request;
  if (player.getHitpoints() <= 0 || player.isDyingReturn?.() || !player.isRegistered()) return;
  request.escaped = Run.leave(player);
}

module.exports = function attach(api) {
  api.onCustomEvent("escape-crystal:escape", escape);
};

Object.assign(module.exports, { escape });
