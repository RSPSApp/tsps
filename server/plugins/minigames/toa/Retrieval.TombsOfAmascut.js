"use strict";

/**
 * The lobby's retrieval chest (toa_lobby_gravestone_chest, Claim): the shared service,
 * bosses/itemretrieval/Service.ItemRetrieval.js. A raid that fails for good sends what a death wouldn't keep here.
 *
 * Captured (227/01762 ticks 18801-18832, 235/03431 t1352):
 * - "You failed to survive the Tombs of Amascut.", the fade, and on arriving "A magical chest has
 *   retrieved some of your items. You can collect them from it in the Tombs of Amascut lobby."
 * - The empty chest's line (227/01852 tick 15786).
 * Wiki (Tombs of Amascut, Death mechanics; Item Retrieval Service):
 * - The fee follows the items' Grand Exchange values, up to 500,000 coins, "the same as dying under
 *   normal circumstances": gravestones' fee, asked with `gravestones:fee`. (227/01762's 6,500 is
 *   a Leagues world's and isn't reproduced.)
 * - Dying again with no attempts left loses what the chest held; so does a logout that wipes.
 */

const Shared = require("./Shared.TombsOfAmascut");
const { UNSAFE_DEATH_EVENT } = require("../../world/gravestones/Extras.Gravestones");
const { createItemRetrieval } = require("../../bosses/itemretrieval/Service.ItemRetrieval");
const { besideInventory, setBesideInventory, hold } = require("../../interface/WindowItems");

const ATTR_STORED = "toa:retrieval";
const CHEST_NAME = "toa_lobby_gravestone_chest";
const EMPTY_LINE = "The chest seems to be empty. If it did have any of your items, but you died before collecting them, they'll now be lost.";
const RETRIEVED_LINE = "A magical chest has retrieved some of your items. You can collect them from it in the Tombs of Amascut lobby.";

/** A raid's own deaths keep their items until it fails (storeLost), so no single death is inside. */
const retrieval = createItemRetrieval({
  attribute: ATTR_STORED,
  fee: ({ fee }) => fee,
  // The one service whose paid state comes first in the cache's list (227/01753 t5103, 243/980001 t723).
  states: { unpaid: 39, paid: 38 },
  retrieved: RETRIEVED_LINE,
  // The fee was set by what the lot held: an unpaid one is the fee for what is left.
  wiped: setFee,
});

/** What the fee is for what the lot holds, by gravestones' bands. */
function setFee(player, lot) {
  const request = { player, items: lot.items.filter(Boolean), fee: 0 };
  Shared.api().emitCustomEvent("gravestones:fee", request);
  lot.fee = request.fee;
}

/**
 * What a death wouldn't keep moves to the chest, replacing anything already there. Returns how many
 * stacks it holds now. A raid death is a PvM death, so items Death protection from cosmetics
 * protects (All Settings row 386) stay with the player as they would on any other. What was in Guide
 * prices or on offer in a trade counts with the rest, also what a full inventory has no room for
 * (kept beside it, as after a logout). Kept items that still don't fit come back outside
 * ("window-items:return", or OpenWindowItems after a login).
 */
function storeLost(player) {
  const { Item, Flag, PlayerDeathTask } = Shared.core();
  Shared.api().emitCustomEvent("window-items:hold", { player });
  const beside = besideInventory(player);
  const kept = PlayerDeathTask.getItemsToKeep(player, PlayerDeathTask.getAmountToKeep(player),
    PlayerDeathTask.protectsCosmetics(player, null), beside, null);
  const lost = [];
  for (const container of [player.getInventory(), player.getEquipment()]) {
    const items = container.getItems();
    for (let slot = 0; slot < items.length; slot++) {
      const item = items[slot];
      if (!item || item.getId() <= 0 || item.getAmount() <= 0 || kept.includes(item)) continue;
      lost.push(item);
      container.setItem(slot, new Item(-1, 0));
    }
    container.refreshItems();
  }
  lost.push(...beside.filter((item) => !kept.includes(item)));
  setBesideInventory(player, []);
  hold(player, beside.filter((item) => kept.includes(item)));
  Shared.api().getBonusManager().update(player);
  player.getUpdateFlag().flag(Flag.APPEARANCE);
  // Dying here loses what every service held, this chest's last lot too (Wiki, Tombs of Amascut, Death mechanics).
  Shared.api().emitCustomEvent(UNSAFE_DEATH_EVENT, { player });
  retrieval.store(player, lost);
  const lot = retrieval.held(player);
  if (lot) setFee(player, lot);
  return lot?.items.length ?? 0;
}

function claim({ player }) {
  if (retrieval.held(player)) retrieval.open(player);
  else Shared.statement(player, EMPTY_LINE);
  return true;
}

module.exports = function registerTombsRetrieval(api) {
  Shared.bind(api);
  retrieval.attach(api);
  api.onObjectClick(api.core.CacheDefinitions.getLocId(CHEST_NAME), 1, claim);
};

Object.assign(module.exports, retrieval, { ATTR_STORED, RETRIEVED_LINE, EMPTY_LINE, storeLost, claim });
