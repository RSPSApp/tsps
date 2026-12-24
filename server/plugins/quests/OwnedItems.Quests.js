"use strict";

/**
 * Whether a quest item is still the player's to have, so a place that hands out a lost one never hands out a second:
 * carried, worn or banked (`Bank.owns`), in their grave or at Death's Office (`gravestones:state`), kept by an item
 * retrieval service or taken by Desert Treasure II's jailers (`item-retrieval:items`), or on the ground as their own
 * (`ground: false` leaves that out, for an item live lets a player drop and ask for again).
 */
function ownsAnywhere(api, player, itemId, { ground: counted = true } = {}) {
  if (api.core.Bank.owns(player, itemId)) return true;
  const stored = { player, grave: null, office: [] };
  api.emitCustomEvent("gravestones:state", stored);
  if ([...(stored.grave?.items ?? []), ...(stored.office ?? [])].some((entry) => entry?.id === itemId && entry.amount > 0)) return true;
  const kept = { player, items: [] };
  api.emitCustomEvent("item-retrieval:items", kept);
  if (kept.items.some((entry) => entry?.itemId === itemId && entry.amount > 0)) return true;
  return counted && ownsOnGround(api, player, itemId);
}

/** Whether one lies on the ground as the player's own. Another player's, seen by everyone after a while, is not. */
function ownsOnGround(api, player, itemId) {
  return api.getItemOnGroundManager().ownedBy(player.getUsername()).some((ground) => ground.getItem().getId() === itemId);
}

module.exports = { ownsAnywhere, ownsOnGround };
