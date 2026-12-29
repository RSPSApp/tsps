"use strict";

/**
 * The trail-end signs (Wiki, Sign (Temple Trekking) / Sign (Burgh de Rott Ramble)): each lists
 * the treks completed on this world since the last server restart, in that direction.
 * The Burgh de Rott gate sign (23275) counts souls rescued from Burgh (ramble treks);
 * the Paterdomus sign (23276) counts soldiers escorted to Burgh (temple treks).
 */
const RESCUED_SIGN = 23275;
const SOLDIERS_SIGN = 23276;
const completed = { temple: 0, ramble: 0 };

function noteCompletion(direction) {
  if (direction in completed) completed[direction]++;
}

function readSign(event) {
  const id = event.object?.getId?.();
  if (id === RESCUED_SIGN) {
    event.player.sendMessage(`A total of ${completed.ramble} souls have been rescued from Burgh de Rott.`);
  } else if (id === SOLDIERS_SIGN) {
    event.player.sendMessage(`A total of ${completed.temple} soldiers of fortune have been escorted to Burgh de Rott to fight against the Vampyric hordes.`);
  } else {
    return;
  }
  event.handled = true;
}

function attachSigns(api) {
  api.onObjectInteraction("Sign", { Read: readSign });
}

Object.assign(module.exports, { attachSigns, noteCompletion, readSign, completed, RESCUED_SIGN, SOLDIERS_SIGN });
