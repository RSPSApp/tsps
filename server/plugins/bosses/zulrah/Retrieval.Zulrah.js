"use strict";

/**
 * Priestess Zul-Gwenwynig keeps what a death at Zulrah's shrine loses: the shared service,
 * bosses/itemretrieval/Service.ItemRetrieval.js. Wiki (Zulrah; Priestess Zul-Gwenwynig):
 * - free before 50 kills (rsprox 237/01161 from tick 18456), then 100,000 coins a death (227/910306 t29857-29870);
 * - always free for Ultimate Ironmen, whose items go straight into the inventory, a rune pouch first.
 */
const Shared = require("./Shared.Zulrah");
const Fight = require("./Fight.Zulrah");
const { isPouch } = require("../../items/runepouch/Common.RunePouch");
const { createItemRetrieval } = require("../itemretrieval/Service.ItemRetrieval");

const FREE_RETRIEVALS = 50;

const retrieval = createItemRetrieval({
  attribute: Shared.ATTR.RETRIEVAL,
  fee: 100000,
  // Free and paid for look the same: no title.
  states: { unpaid: 33, paid: 0 },
  inside: (player) => Fight.fightOf(player) != null || Shared.inShrine(player.getLocation()),
  retrieved: "Priestess Zul-Gwenwynig has retrieved some of your items. You can collect them from her at the pier in Zul-Andra.",
});

function isUltimateIronman(player) {
  const request = { player, mode: "none" };
  Shared.api().emitCustomEvent("ironman:mode", request);
  return request.mode === "ultimate";
}

function handOver(player, lot) {
  const { Item } = Shared.core();
  const entries = lot.items.filter(Boolean);
  const pouch = ({ id }) => isPouch(new Item(id));
  retrieval.take(player, lot, [...entries.filter(pouch), ...entries.filter((entry) => !pouch(entry))]);
  if (!retrieval.held(player)) player.sendMessage("You collect your items from the priestess.");
}

function collect({ player }) {
  const lot = retrieval.held(player);
  if (!lot) {
    Shared.npcSay(player, Shared.NPC.PRIESTESS, "I'm afraid I don't have anything for you to collect. If I had any of your items, but you died before collecting them from me, I'd lose them.");
    return true;
  }
  const ultimate = isUltimateIronman(player);
  if (ultimate || (Number(player.getAttribute(Shared.ATTR.KILLS)) || 0) < FREE_RETRIEVALS) lot.paid = true;
  if (ultimate) handOver(player, lot);
  else retrieval.open(player);
  return true;
}

module.exports = { ...retrieval, collect };
