"use strict";

// The chat lines for a holiday item, wherever it comes from: its name in red, as live colours it.
const UNLOCKED = "You've unlocked a holiday item: ", RECEIVED = "You've received a holiday item: ";
/** How live ends the unlock line for an item that waits at Diango (rsprox.net 2375 and 3915; Gilbert.HolidayRewards.js). */
const COLLECT = " - collect it from Diango.";

function red(text) { return `<col=ef1020>${text}</col>`; }
function announceItem(api, player, start, id, end = "") {
  player.sendMessage(start + red(api.core.CacheDefinitions.getItem(id).name) + end);
}

module.exports = { UNLOCKED, RECEIVED, COLLECT, red, announceItem };
