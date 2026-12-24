"use strict";

/**
 * Untradeable quest rewards with combat stats that are bought from an NPC (the barrelchest anchor, barrows gloves)
 * turn into coins for the killer on a PvP death (https://oldschool.runescape.wiki/w/Items_Kept_on_Death), and so do the
 * infernal axe and harpoon in level 20 or higher Wilderness (`wildernessLevel` in the data; their own pages): the item is
 * lost, and its coin value drops for the killer as the rest of the loot does (an Ironman killer's go to the victim,
 * PlayerDeathTask.dropLoot). Kept items stay kept, and a PvM death leaves the item to the grave like any other
 * untradeable.
 */
const { PlayerDeathTask } = require("../../src/main/typescript/elvarg/game/task/impl/PlayerDeath");
const { ItemIdentifiers } = require("../../src/main/typescript/elvarg/util/ItemIdentifiers");
const DATA = require("./data/quest-reward-death-coins.json");

const COINS = 995;

/**
 * Item id -> its data row: the coins a PvP death turns it into, and from which Wilderness level. By id, not name: the
 * broken barrelchest anchor and other copies of these items share their names but are worth nothing.
 */
const ENTRY_BY_ID = new Map(DATA.items.map((entry) => {
  const id = ItemIdentifiers[entry.item];
  if (typeof id !== "number") throw new Error(`quest-reward-death-coins.json: unknown item ${entry.item}`);
  return [id, entry];
}));

/** The coins `item` becomes on a PvP death at that Wilderness level, or 0 when it does not turn into coins there. */
function deathCoins(item, wildernessLevel = 0) {
  if (!item || item.isTradeable()) return 0;
  const entry = ENTRY_BY_ID.get(item.getId());
  return entry && wildernessLevel >= (entry.wildernessLevel ?? 0) ? entry.coins : 0;
}

function toCoinsOnPvpDeath(event, api) {
  const { player, killer, item } = event;
  if (event.kept || event.shouldDropItems === false || !PlayerDeathTask.costsAsPvp(player, killer)) return;
  // A preset copy was never paid for: it does not turn into coins, or every free preset would mint them.
  if (item.isPresetItem?.() === true || item.isUntradeable?.() === true) return;
  const coins = deathCoins(item, PlayerDeathTask.deathWildernessLevel(player, true));
  if (coins <= 0) return;
  event.handled = true;
  if (!event.location || !PlayerDeathTask.allowsLoot(player, killer, COINS)) return;
  PlayerDeathTask.dropLoot(event, new api.core.Item(COINS, coins));
}

/** `items:lost-to-pvp-killer` { item, wildernessLevel, lost }: what toCoinsOnPvpDeath takes. */
function answerLostToPvpKiller(query) {
  const { item, wildernessLevel } = query;
  if (item.isPresetItem?.() !== true && item.isUntradeable?.() !== true && deathCoins(item, Number(wildernessLevel) || 0) > 0) query.lost = true;
}

module.exports = {
  name: "QuestRewardDeathCoins",
  description: "Turns the barrelchest anchor and barrows gloves, and in level 20 or higher Wilderness the infernal axe and harpoon, into coins for the killer on a PvP death.",
  members: true,
  _test: { deathCoins },
  register(api) {
    api.onPlayerDeathItemDrop((event) => toCoinsOnPvpDeath(event, api));
    api.onCustomEvent("items:lost-to-pvp-killer", answerLostToPvpKiller);
  },
};
