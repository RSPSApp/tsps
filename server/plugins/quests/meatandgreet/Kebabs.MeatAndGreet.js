"use strict";

/**
 * How many of Emelio's kebabs are still the player's to have: carried, banked, in their grave or at Death's Office, kept by an
 * item retrieval service, or on the ground as their own. The same places as `ownsAnywhere` (OwnedItems.Quests.js), which only
 * says whether there is one: he hands out two, and replaces the ones that are lost.
 */
module.exports = function ownedCount(api, player, itemId) {
  const { BANK_SEARCH_TAB_INDEX } = api.core.Bank; // repeats the other tabs
  const banked = player.getBanks().filter((bank, tab) => bank && tab !== BANK_SEARCH_TAB_INDEX).map((bank) => bank.getAmount(itemId));
  const stored = { player, grave: null, office: [] };
  api.emitCustomEvent("gravestones:state", stored);
  const kept = { player, items: [] };
  api.emitCustomEvent("item-retrieval:items", kept);
  const amounts = [
    player.getInventory().getAmount(itemId),
    ...banked,
    ...[...(stored.grave?.items ?? []), ...(stored.office ?? [])].filter((entry) => entry?.id === itemId).map((entry) => entry.amount),
    ...kept.items.filter((entry) => entry?.itemId === itemId).map((entry) => entry.amount),
    ...api.getItemOnGroundManager().ownedBy(player.getUsername()).map((ground) => ground.getItem())
      .filter((item) => item.getId() === itemId).map((item) => item.getAmount()),
  ];
  return amounts.reduce((sum, amount) => sum + Math.max(0, amount), 0);
};
