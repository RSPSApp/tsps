"use strict";

// The lines for items that only now wait at Diango, from their cache symbols, oldest event first: live's go the other way
// (rsprox 241/900136 t219).
const START = "You've unlocked a holiday item: ";
const unlockLine = name => `${START}<col=ef1020>${name}</col> - collect it from Diango.`;
function unlockLines(cache, symbols) {
  return [...symbols].reverse().map(symbol => unlockLine(cache.getItem(cache.getObjId(symbol)).name));
}
const unlockSaid = messages => messages.filter(message => String(message).startsWith(START));

module.exports = { unlockLine, unlockLines, unlockSaid };
