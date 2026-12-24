"use strict";

/**
 * Items the spell can't take at all: the cast is refused before any runes go, with live's line
 * (rsprox 233/00465 tick 9845, on Ahab's beer; Wiki: 18lb shot, 22lb shot).
 */
const LINE = "I can't use Telekinetic Grab on this object.";

/** `refuses(player, groundItem)` says whether this item is one of them. */
function refuseTelegrab(api, refuses, message = LINE) {
  api.onCustomEvent("magic:can-telekinetic-grab", (request) => {
    if (request.allow === false || !refuses(request.player, request.groundItem)) return;
    request.allow = false;
    request.player.sendMessage(message);
  });
}

module.exports = { refuseTelegrab, LINE };