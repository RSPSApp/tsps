"use strict";

// What counts as a spooky costume, and as an onion.
const { previousRewards, eventRewards, extraHalloweenItems } = require("./data/halloween-2025-scene.json");
const { costumeItems } = require("./data/halloween-2026-scene.json");
const ONIONS = ["onion", "hw26_onion"];
let costume = null;

/** Every item an earlier Halloween event gave, which Diango returns, in any of its styles, and the original masks. */
function costumeIds(api) {
  if (costume) return costume;
  costume = new Set();
  for (const symbol of [...previousRewards, ...eventRewards, ...extraHalloweenItems]) {
    const itemId = api.core.CacheDefinitions.getObjId(symbol);
    if (itemId === null) continue;
    const request = { itemId, family: [itemId] };
    api.emitCustomEvent("holiday-rewards:family", request);
    for (const id of request.family) costume.add(id);
  }
  return costume;
}
/** Wiki, Walkthrough: "at least three Halloween event items" worn. */
function worn(api, player) {
  const ids = costumeIds(api);
  return player.getEquipment().getItems().filter(item => item && ids.has(item.getId())).length >= costumeItems;
}
function isOnion(api, itemId) { return ONIONS.some(symbol => api.core.CacheDefinitions.getObjId(symbol) === itemId); }

module.exports = { worn, isOnion };
