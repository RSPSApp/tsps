"use strict";

/** The sigil data and what a player holds: an attuned sigil in the inventory or any bank tab is an active one. */
const DATA = require("./data/sigils.json");

const BY_ID = new Map();
for (const sigil of DATA.sigils) {
  BY_ID.set(sigil.attuned, { sigil, attuned: true });
  BY_ID.set(sigil.unattuned, { sigil, attuned: false });
}

/** `{ sigil, attuned }` for a sigil item id, or undefined. */
function lookup(itemId) {
  return BY_ID.get(itemId);
}

/** Every item id the player holds in the inventory and the bank tabs (placeholders hold none). */
function heldIds(player, core) {
  const containers = [player.getInventory()];
  for (let tab = 0; tab < core.Bank.BANK_SEARCH_TAB_INDEX; tab++) containers.push(player.getBank(tab));
  const ids = [];
  for (const container of containers) {
    for (const item of container.getItems()) if (item && item.getId() > 0 && item.getAmount() > 0) ids.push(item.getId());
  }
  return ids;
}

/** The sigils a player has attuned, each once: the data entries. */
function attunedSigils(player, core) {
  const found = new Set();
  for (const id of heldIds(player, core)) {
    const entry = BY_ID.get(id);
    if (entry?.attuned) found.add(entry.sigil);
  }
  return [...found];
}

module.exports = { DATA, lookup, attunedSigils };
