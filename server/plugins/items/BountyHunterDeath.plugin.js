"use strict";

/**
 * Bounty Hunter equipment lost on a PvP death (Wiki: Bounty Hunter, Ancient Warriors' equipment). A protected item
 * stays whole, and any other death leaves it to the rules every untradeable follows.
 *
 * - Activated Ancient Warriors' equipment (bh): the coins that activated it go to the killer, and the victim keeps the
 *   inactive item.
 * - Imbued weapons (bh): the killer gets the plain weapon and the victim keeps the imbue scroll.
 *
 * The parts are answered to `player-death:components`, so each is then lost, stored in a loot key or kept as it would
 * be if it were carried; a plain barrelchest anchor becomes coins (QuestRewardDeathCoins).
 */
const { ItemIdentifiers } = require("../../src/main/typescript/elvarg/util/ItemIdentifiers");
const DATA = require("./data/bounty-hunter-death.json");

function idOf(name) {
  const id = ItemIdentifiers[name];
  if (!Number.isInteger(id)) throw new Error(`bounty-hunter-death.json: unknown item ${name}`);
  return id;
}

/** Item id -> { inactive, coins }. */
const ACTIVATED = new Map(DATA.activated.flatMap(({ coins, items }) => items
  .map((name) => [idOf(name), { inactive: idOf(`${name}INACTIVE_`), coins }])));

/** Item id -> { weapon, scroll }. */
const IMBUED = new Map(DATA.imbued.map(({ item, weapon, scroll }) => [idOf(item), { weapon: idOf(weapon), scroll: idOf(scroll) }]));

/** A preset copy was never paid for, so it leaves nothing: free gear would mint coins and scrolls. */
const isFree = (item) => item.isPresetItem?.() === true || item.isUntradeable?.() === true;

function splitOnPvpDeath(query, { Item }) {
  const { item } = query;
  if (isFree(item)) return;
  const activated = ACTIVATED.get(item.getId());
  if (activated) query.components = [new Item(activated.inactive, 1), new Item(ItemIdentifiers.COINS, activated.coins)];
  const imbued = IMBUED.get(item.getId());
  if (imbued) query.components = [new Item(imbued.weapon, 1), new Item(imbued.scroll, 1)];
}

const INACTIVE = new Set([...ACTIVATED.values()].map(({ inactive }) => inactive));
const SCROLLS = new Set([...IMBUED.values()].map(({ scroll }) => scroll));

/** `gravestones:pvp-stays`: "players are left with the inactive item", and "the imbue scroll is kept" (Wiki). */
function staysWithOwner(query) {
  const id = query.item.getId();
  if (INACTIVE.has(id) || SCROLLS.has(id) || (query.preview && ACTIVATED.has(id))) query.stays = true;
}

/** The Items Kept on Death preview: an imbued weapon is lost, and an activated item costs its activation coins. */
function previewLost(query) {
  if (IMBUED.has(query.item.getId()) && !isFree(query.item)) query.lost = true;
}

function previewDeathCost(query) {
  const activated = ACTIVATED.get(query.item.getId());
  if (activated && !isFree(query.item)) query.cost = activated.coins;
}

module.exports = {
  name: "BountyHunterDeath",
  description: "Gives a player killer the activation coins of Bounty Hunter equipment, or the plain form of an imbued weapon; the victim keeps the inactive item or the imbue scroll.",
  members: true,
  _test: { ACTIVATED, IMBUED },
  DATA,
  idOf,
  register(api) {
    api.onCustomEvent("player-death:components", (query) => splitOnPvpDeath(query, api.core));
    api.onCustomEvent("items:lost-to-pvp-killer", previewLost);
    api.onCustomEvent("broken-items:death-cost", previewDeathCost);
    api.onCustomEvent("gravestones:pvp-stays", staysWithOwner);
  },
};
