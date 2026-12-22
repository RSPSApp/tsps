"use strict";

/**
 * Nimbleness: "Allows you to automatically pickpocket NPCs until you no longer can do so, e.g. get stunned or hit
 * your coin pouch limit" (Wiki: Nimbleness charm). Thieving's `thieving:done` lets content ask for another go; a
 * success asks for one, as does a failure that brings no stun (Shadow Veil, a dodgy necklace); a stun does not, and a
 * refused attempt (the pouch limit) ends the chain itself.
 */
const Common = require("./Common.DeadmanMode");

module.exports = function attach(api) {
  if (!Common.enabled(api)) return;
  api.onCustomEvent("thieving:done", (done) => {
    if (done.kind !== "pickpocket" || !Common.holds(done.player, Common.CHARM.NIMBLENESS)) return;
    if (done.succeeded || done.unstunned) done.again = true;
    done.againIfUnstunned = true;
  });
};
