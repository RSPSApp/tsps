"use strict";

/**
 * The item retrieval chests in Ver Sinhaza: the shared service, bosses/itemretrieval/Service.ItemRetrieval.js, for
 * 100,000 coins (rsprox 227/01764 ticks 24726-24746, 227/910463 t824-831, 237/01162 t15153).
 * Wiki ("Theatre of Blood", Death mechanics): if the whole party dies, everything goes here,
 * kept items included, for 100,000 coins; Entry Mode has no cost; a second such death before
 * reclaiming them loses them for good. A logout during a fight whose raid has ended by the time
 * the player returns counts the same.
 */

const Shared = require("./Shared.TheatreOfBlood");
const { UNSAFE_DEATH_EVENT } = require("../../world/gravestones/Extras.Gravestones");
const { createItemRetrieval } = require("../../bosses/itemretrieval/Service.ItemRetrieval");
const { besideInventory, setBesideInventory } = require("../../interface/WindowItems");

const ATTR_STORED = "tob:retrieval";
const EMPTY_LINE = "The chest seems to be empty. If it did have any of your items, but you died before collecting them, they'll now be lost.";

/** Recorded where the chest took a failed party's items (Wiki, Theatre of Blood). */
const RETRIEVED_LINE = "A magical chest has retrieved some of your items. You can collect them from it outside the Theatre of Blood.";

/** A raid's own deaths keep their items until it fails (storeAfterWipe), so no single death is inside. */
const retrieval = createItemRetrieval({ attribute: ATTR_STORED, fee: 100000, states: { unpaid: 11, paid: 12 }, retrieved: RETRIEVED_LINE });

/**
 * Everything moves into the chest, replacing anything already there: carried, worn, in Guide prices, on offer in a trade or
 * kept beside a full inventory after a logout. Entry Mode's lot is free, and joins an earlier one:
 * its deaths, a logout in a fight among them, are safe for deathbanks (Wiki, Theatre of Blood/Entry Mode). A fee the
 * earlier lot still owes then covers both (ours).
 */
function storeAfterWipe(player, { free = false } = {}) {
  const { Item, Flag } = Shared.core();
  Shared.api().emitCustomEvent("window-items:hold", { player });
  // The Theatre's own items stay behind, as with anyone else leaving.
  Shared.removeDawnbringer(player, { overflowAt: Shared.loc(Shared.OUTSIDE) });
  Shared.removeBandages(player);
  // A partner who is not among the dead leaves with everyone: what they have no room for lies outside too.
  Shared.api().emitCustomEvent("price-checker:close", { player, overflowAt: Shared.loc(Shared.OUTSIDE), everyone: true });
  const lost = besideInventory(player);
  setBesideInventory(player, []);
  for (const container of [player.getInventory(), player.getEquipment()]) {
    const items = container.getItems();
    for (let slot = 0; slot < items.length; slot++) {
      const item = items[slot];
      if (!item || item.getId() <= 0 || item.getAmount() <= 0) continue;
      lost.push(item);
      container.setItem(slot, new Item(-1, 0));
    }
    container.refreshItems();
  }
  Shared.api().getBonusManager().update(player);
  player.getUpdateFlag().flag(Flag.APPEARANCE);
  // Dying here loses what every service held, this chest's last lot too (Wiki, Theatre of Blood, Death mechanics).
  if (!free) Shared.api().emitCustomEvent(UNSAFE_DEATH_EVENT, { player });
  retrieval.store(player, lost, retrieval.held(player) ?? { paid: free });
}

function searchChest({ player }) {
  if (retrieval.held(player)) retrieval.open(player);
  else player.sendMessage(EMPTY_LINE);
  return true;
}

module.exports = function registerTheatreRetrieval(api) {
  Shared.bind(api);
  retrieval.attach(api);
  Shared.onObject(api, Shared.OBJECT.RETRIEVAL_CHEST, searchChest);
};

Object.assign(module.exports, retrieval, { ATTR_STORED, RETRIEVED_LINE, storeAfterWipe, searchChest });
