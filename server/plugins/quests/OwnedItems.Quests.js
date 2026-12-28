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

/** How many the player still has in the places `ownsAnywhere` looks in, for a thing handed out by the count. */
function amountAnywhere(api, player, itemId) {
  const { Bank } = api.core;
  const stored = { player, grave: null, office: [] }, kept = { player, items: [] };
  api.emitCustomEvent("gravestones:state", stored);
  api.emitCustomEvent("item-retrieval:items", kept);
  const tabs = player.getBanks().filter((tab, index) => tab && index < Bank.TOTAL_BANK_TABS && index !== Bank.BANK_SEARCH_TAB_INDEX);
  const sum = (entries, idOf) => entries.reduce((total, entry) => total + (entry && idOf(entry) === itemId ? Math.max(0, entry.amount) : 0), 0);
  return [player.getInventory(), player.getEquipment(), ...tabs].reduce((total, container) => total + container.getAmount(itemId), 0)
    + sum([...(stored.grave?.items ?? []), ...(stored.office ?? [])], (entry) => entry.id) + sum(kept.items, (entry) => entry.itemId)
    + sum(api.getItemOnGroundManager().ownedBy(player.getUsername()).map((ground) => ground.getItem())
      .map((item) => ({ id: item.getId(), amount: item.getAmount() })), (entry) => entry.id);
}

/** Whether one lies on the ground as the player's own. Another player's, seen by everyone after a while, is not. */
function ownsOnGround(api, player, itemId) {
  return api.getItemOnGroundManager().ownedBy(player.getUsername()).some((ground) => ground.getItem().getId() === itemId);
}

/** Kharedst's memoirs (21760, 21761) and the Book of the Dead (25818) they become. */
const MEMOIR_BOOK_IDS = [21760, 21761, 25818];

/** Whether a torn memoir page is lost, so may be given again: never added to the book, and not the player's to have anywhere. */
function memoirPageLost(api, player, pageId, added) {
  return !added && !ownsAnywhere(api, player, pageId);
}

/** Whether the player still has a book for the page, worn included. */
function ownsMemoirBook(api, player) {
  return MEMOIR_BOOK_IDS.some((id) => ownsAnywhere(api, player, id));
}

module.exports = { ownsAnywhere, amountAnywhere, ownsOnGround, memoirPageLost, ownsMemoirBook };
