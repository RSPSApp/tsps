"use strict";

/** An attuned sigil stays with its owner on any death, beyond the kept count. An unattuned one is an ordinary item. */
const Common = require("./Common.Sigils");

function keepAttuned(event) {
  if (!Common.lookup(event.item?.getId?.())?.attuned) return;
  // Always kept, an Ultimate Ironman too (Wiki: "Attuned sigils are always kept"), so none can drop with its attuned state.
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
  // The Ultimate Ironman hook asks before it answers `false`, so the first hook to answer is right in either order.
  api.onCustomEvent("ironman:always-kept", (query) => { if (Common.lookup(query.item?.getId?.())?.attuned) query.keep = true; });
  api.onShouldKeepItemOnDeath(keepAttuned);
  api.onItemDropPolicy(protectDrop);
  api.onCustomEvent("destroy-item:allowed", (request) => {
    if (!Common.lookup(request.itemId)?.attuned) return;
    request.allowed = false;
    request.message = DESTROY_MESSAGE;
  });
};
Object.assign(module.exports, { keepAttuned });
