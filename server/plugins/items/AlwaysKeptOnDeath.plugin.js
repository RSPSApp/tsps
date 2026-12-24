"use strict";

/**
 * Items an unsafe death always leaves with the player, beyond the kept count
 * (https://oldschool.runescape.wiki/w/Items_Kept_on_Death#Items_that_are_always_kept): "kept on death in the inventory on
 * PvM and PvP death, regardless of if they were one of your 3 most valuable items". An Ultimate Ironman keeps nothing.
 */
const DATA = require("./data/always-kept-on-death.json");

const NAMES = new Set(DATA.items.map((name) => name.toLowerCase()));
const IDS = new Set(Object.values(DATA.ids));

let api;

function isAlwaysKept(item) {
  if (IDS.has(item?.getId?.())) return true;
  const definition = item?.getDefinition?.();
  if (!definition || definition.isNoted?.() === true) return false;
  return NAMES.has(String(definition.getName() ?? "").toLowerCase());
}

function keepOnDeath(event) {
  if (!isAlwaysKept(event.item)) return;
  const query = { player: event.player, mode: null };
  api.emitCustomEvent("ironman:mode", query);
  if (query.mode !== "ultimate") event.keep = true;
}

module.exports = {
  name: "AlwaysKeptOnDeath",
  description: "Keeps the items the Wiki lists as always kept on death (the skavid map, the crystal chime, the giantsoul amulet and others) in the inventory, beyond the three kept items.",
  members: true,
  _test: { isAlwaysKept, NAMES, IDS },
  register(pluginApi) {
    api = pluginApi;
    api.onShouldKeepItemOnDeath(keepOnDeath);
  },
};
