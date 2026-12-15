"use strict";

/** An attuned sigil stays with its owner on any death, beyond the kept count (but not an Ultimate Ironman's). An unattuned one is an ordinary item. */
const Common = require("./Common.Sigils");

function keepAttuned(event) {
  if (!Common.lookup(event.item?.getId?.())?.attuned) return;
  // An Ultimate Ironman keeps nothing: answered here too, as the first hook to answer wins whatever the load order.
  event.keep = event.player?.getAttribute?.("ironman:mode") !== "ultimate";
}

const DESTROY_MESSAGE = "You must unattune the Sigil before you can destroy it.";

/** An attuned sigil can't be destroyed (Wiki: Sigil of Resilience, destroy option): from the inventory or the bank incinerator. */
function protectDrop(event) {
  if (!Common.lookup(event.itemId)?.attuned) return;
  event.player.sendMessage(DESTROY_MESSAGE);
  event.handled = true;
}

module.exports = function attachSigilDeath(api) {
  api.onShouldKeepItemOnDeath(keepAttuned);
  api.onItemDropPolicy(protectDrop);
  api.onCustomEvent("destroy-item:allowed", (request) => {
    if (!Common.lookup(request.itemId)?.attuned) return;
    request.allowed = false;
    request.message = DESTROY_MESSAGE;
  });
};
Object.assign(module.exports, { keepAttuned });
