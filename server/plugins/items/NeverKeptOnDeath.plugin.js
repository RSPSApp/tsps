"use strict";

/**
 * Items that are never kept on death (https://oldschool.runescape.wiki/w/Items_Kept_on_Death#Items_that_are_never_kept):
 * the clue box, the Chronicle, League trophies, the degraded amulet of the damned and the items with no ground state
 * (the Flamtaer bag, Lunar equipment with its staff, the Ring of Charos, Steel gauntlets and their enchanted forms, the
 * magic butterfly net), and Monkey Madness II's monkey ("always deleted upon player death", Wiki, oldid=15419191), by
 * its cache name, as other items are called Monkey. The Wiki gives no PvP qualifier for them: an unsafe death, PvP or
 * PvM, destroys them even if they are the most valuable items or Protect Item is on. They take no kept slot, are not
 * dropped for a killer, go to no grave and are not given back. Items with a death rule of their own (the rune pouch,
 * bolt pouch, looting bag, jar generator, salamanders) handle it in their own plugins.
 *
 * Others are never kept but not destroyed (`lostNotDestroyed`): the ancient artefacts ("always dropped on death", Wiki,
 * Ancient artefacts), Larran's keys and zombie pirate keys (both pages: a killer gets them, any other death puts them in
 * the gravestone). They too take no kept slot, and then go where any lost tradeable item goes. Revenant ether has the same
 * rule in the Wilderness only (`lostInWilderness`: "always dropped on death in the Wilderness", Wiki, Revenant ether).
 */
const DATA = require("./data/never-kept-on-death.json");

const NAMES = new Set([
  ...DATA.items,
  ...DATA.leagueTrophies.leagues.flatMap((league) => DATA.leagueTrophies.tiers.map((tier) => `${league} ${tier} trophy`)),
].map((name) => name.toLowerCase()));

const LOST_NOT_DESTROYED = new Set(DATA.lostNotDestroyed.map((name) => name.toLowerCase()));
const LOST_IN_WILDERNESS = new Set(DATA.lostInWilderness.map((name) => name.toLowerCase()));

/** The Wilderness level the Items Kept on Death screen previews; 0 for a real death. */
const PREVIEW_LEVEL_ATTRIBUTE = "items-kept-on-death:preview-level";

let core;

function isNeverKept(item) {
  const definition = item?.getDefinition?.();
  // A noted clue box is a tradeable stack, not the item the Wiki means: it drops or goes to the grave as before.
  if (!definition || definition.isNoted?.() === true) return false;
  return NAMES.has(String(definition.getName() ?? "").toLowerCase())
    || DATA.objs.some((name) => core.CacheDefinitions.getObjId(name) === item.getId());
}

/** Notes too: "Items which are 'Never protected' on death [...] will now also be lost on death when noted" (Wiki, Items Kept on Death, 28 February 2019). */
function isLostNotDestroyed(item) {
  return LOST_NOT_DESTROYED.has(String(item?.getDefinition?.()?.getName() ?? "").toLowerCase());
}

/** On the Wilderness map only, not a PvP world's other ground; or in the Wilderness the Items Kept on Death screen's level toggle previews. */
function isLostHere(item, player) {
  return LOST_IN_WILDERNESS.has(String(item?.getDefinition?.()?.getName() ?? "").toLowerCase())
    && (core.Wilderness.isGeographicPvp(player?.getLocation?.()) || player?.getAttribute?.(PREVIEW_LEVEL_ATTRIBUTE) > 0);
}

/** Never one of the kept items, however valuable. */
function neverKept(event) {
  if (isNeverKept(event.item) || isLostNotDestroyed(event.item) || isLostHere(event.item, event.player)) event.keep = false;
}

/** For the Items Kept on Death screen: `items:never-kept-on-death` { item, neverKept }. */
function answerNeverKept(query) {
  if (isNeverKept(query?.item)) query.neverKept = true;
}

/** Destroyed on any unsafe death: not dropped, not to the grave, not given back. */
function lostOnDeath(event) {
  if (event.kept || event.shouldDropItems === false) return;
  if (isNeverKept(event.item)) event.handled = true;
}

module.exports = {
  name: "NeverKeptOnDeath",
  description: "Destroys the items that are never kept on death (the clue box, League trophies, the Chronicle, items with no ground state) on an unsafe death, instead of keeping, dropping or graving them. Ancient artefacts, Larran's keys and zombie pirate keys, and in the Wilderness revenant ether, are never kept either, but are lost as other items are.",
  members: true,
  _test: { isNeverKept, isLostNotDestroyed, NAMES },
  register(api) {
    core = api.core;
    api.onShouldKeepItemOnDeath(neverKept);
    api.onPlayerDeathItemDrop(lostOnDeath);
    api.onCustomEvent("items:never-kept-on-death", answerNeverKept);
  },
};
