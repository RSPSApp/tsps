"use strict";

/**
 * The collection log's per-page and per-item varbits, from cache DB names:
 *   collection_other_<page>_completed   one flag per "Other" page
 *   collection_item_<symbol>            an obtained count the client reads by its own varbit
 *
 * This sends the flags whose names map unambiguously to a current category or item. Names that
 * do not (gorillas, chaos, venators, barbarian_notes and the unresolved item symbols) stay
 * unsent until a capture or a cache mapping says what they mean; docs/collection-log.md records
 * the gap. Item varbits are counts, not flags: 44 of the resolving ones are 8 or 16 bits wide, so
 * they send min(obtained, mask) and are resent after every obtain, repeat fills included. The
 * client's generic log reads the obtained set; these varbits are display parity.
 */

const Data = require("./Data.CollectionLog");
const Progress = require("./Progress.CollectionLog");

/** collection_other_<key>_completed -> the category's cache name, where the mapping is exact. */
const PAGE_ALIASES = {
  aerial_fishing: "Aerial Fishing",
  brimhaven_agility: "Brimhaven Agility Arena",
  camdozaal: "Camdozaal",
  champions: "Champion's Challenge",
  chompy: "Chompy Bird Hunting",
  colossal_wyrm_agility: "Colossal Wyrm Agility",
  creature_creation: "Creature Creation",
  cyclopes: "Cyclopes",
  forestry: "Forestry",
  fossil_notes: "Fossil Island Notes",
  hunter_guild: "Hunter Guild",
  lost_schematics: "Lost Schematics",
  misc: "Miscellaneous",
  monkey_backpack: "Monkey Backpacks",
  motherlode: "Motherlode Mine",
  ocean_encounters: "Ocean Encounters",
  pets: "All Pets",
  random: "Random Events",
  revenants: "Revenants",
  rooftop: "Rooftop Agility",
  sailing_misc: "Sailing Miscellaneous",
  sailing_paint: "Boat Paints",
  sea_treasures: "Sea Treasures",
  shayzien: "Shayzien Armour",
  skilling: "Skilling Pets",
  slayer: "Slayer",
  star: "Shooting Stars",
  tormented_demons: "Tormented Demons",
  tzhaar: "TzHaar",
  vale_totems: "Vale Totems",
  volcanic_mine: "Volcanic Mine",
};

let api;
let initialized = false;
/** { varbit, category } for page flags. */
const pageFlags = [];
/** { varbit, itemId } for item flags. */
const itemFlags = [];

function categoryNamed(name) {
  return Data.tabs().flatMap((tab) => tab.categories).find((category) => category.name === name) ?? null;
}

/** Read the varbit names lazily: the plugin registers before the cache pipeline is initialized. */
function ensureInit() {
  if (initialized) return;
  initialized = true;
  for (const [varbit, name] of api.core.CacheDefinitions.getVarbitNames()) {
    const page = /^collection_other_(.+)_completed$/.exec(name);
    if (page) {
      const category = categoryNamed(PAGE_ALIASES[page[1]]);
      if (category) pageFlags.push({ varbit, category });
      continue;
    }
    const item = /^collection_item_(.+)$/.exec(name);
    if (!item) continue;
    let itemId = null;
    try {
      itemId = api.core.CacheDefinitions.getObjId(item[1]);
    } catch {
      itemId = null;
    }
    if (itemId != null && Data.isLogged(itemId)) itemFlags.push({ varbit, itemId });
  }
}

function complete(player, category) {
  return category.items.every((itemId) => Progress.obtained(player, itemId) > 0);
}

/** A varbit's largest value: the client clamps out-of-range values to 0, not the cap. */
function varbitMask(varbit) {
  const { startBit, endBit } = api.core.CacheDefinitions.getVarbit(varbit);
  return 2 ** (endBit - startBit + 1) - 1;
}

function sendItem(sender, player, flag) {
  sender.sendVarbit(flag.varbit, Math.min(Progress.obtained(player, flag.itemId), varbitMask(flag.varbit)));
}

function sendFlags(player) {
  ensureInit();
  const sender = player.getPacketSender();
  for (const { varbit, category } of pageFlags) sender.sendVarbit(varbit, complete(player, category) ? 1 : 0);
  for (const flag of itemFlags) sendItem(sender, player, flag);
}

function onLogin({ player }) {
  if (player) sendFlags(player);
}

/** Every obtain resends its count: a second vial of blood is 2, not a slot that stays at 1. */
function onItemObtained({ player, itemId }) {
  if (!player) return;
  ensureInit();
  const sender = player.getPacketSender();
  for (const flag of itemFlags) if (flag.itemId === itemId) sendItem(sender, player, flag);
  for (const { varbit, category } of pageFlags) {
    if (category.items.includes(itemId) && complete(player, category)) sender.sendVarbit(varbit, 1);
  }
}

function attachItemVarbits(pluginApi) {
  api = pluginApi;
  pluginApi.onPlayerLogin(onLogin);
  pluginApi.onCustomEvent("collection-log:item-obtained", onItemObtained);
}

module.exports = attachItemVarbits;
Object.assign(module.exports, {
  init: (pluginApi) => { api = pluginApi; },
  sendFlags,
  sendItem,
  onItemObtained,
  varbitMask,
  PAGE_ALIASES,
});
Object.defineProperties(module.exports, {
  pageFlags: { get() { ensureInit(); return pageFlags; } },
  itemFlags: { get() { ensureInit(); return itemFlags; } },
});
