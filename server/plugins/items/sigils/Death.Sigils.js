"use strict";

/** An attuned sigil stays with its owner on any death, beyond the kept count. An unattuned one is an ordinary item. */
const Common = require("./Common.Sigils");

function keepAttuned(event) {
  if (!Common.lookup(event.item?.getId?.())?.attuned) return;
  // Always kept, an Ultimate Ironman too (Wiki: "Attuned sigils are always kept"), so none can drop with its attuned state.
  // The first hook to answer wins: this one is registered before the modes' (see the test that loads both).
  event.keep = true;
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
