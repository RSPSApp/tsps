"use strict";

/**
 * "There is no convenience fee when listing items for sale at the Grand Exchange, and correspondingly no items are
 * sunk through this mechanism on Deadman Mode" (Wiki: Deadman Mode#Shops). The Grand Exchange asks
 * `grand-exchange:fee-free` as an offer is created and records the answer on the offer.
 */
const Common = require("./Common.DeadmanMode");

module.exports = function attach(api) {
  if (!Common.enabled(api)) return;
  api.onCustomEvent("grand-exchange:fee-free", (waiver) => {
    if (Common.participant(waiver.player)) waiver.free = true;
  });
};
