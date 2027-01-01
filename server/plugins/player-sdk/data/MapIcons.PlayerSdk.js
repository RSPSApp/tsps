"use strict";

// The world map's icons, as a player sees them on the map: banks, altars, anvils, fishing spots, mines, agility courses and the
// rest. The cache says which objects draw an icon (a marker placed in the world) but gives the icon no text, so the icon is
// named by what a player sees at it: the clickable object beside the marker ("Bank booth", "Anvil", "Altar"). Positions come
// from the server's own map (WorldLocations), so they are always the world's. `sdk.objectSites` is a client read
// (docs/agents/bot-scripts.md).

const WorldLocations = require("./WorldLocations.PlayerSdk");

let started = null; // the plugin api, from startMapIcons
let indexed = null; // { names: Map(elementId -> name), markersByElement: Map(elementId -> [objectId]) }

/** Remembers the plugin API; the icon index is built by readWorldMap, else on first use (it scans the world's map once). */
function startMapIcons(api) {
  started = api;
}

function readMapIcons() {
  if (indexed || !started) return indexed;
  const { CacheDefinitions } = require("../../../src/main/typescript/elvarg/game/cache/CacheDefinitions");
  const markersByElement = new Map();
  for (const { id, element } of CacheDefinitions.getMapIconObjects()) {
    const list = markersByElement.get(element) ?? [];
    list.push(id);
    markersByElement.set(element, list);
  }
  WorldLocations.build(started, [...markersByElement.values()].flat());
  indexed = { names: WorldLocations.nameElements(markersByElement), markersByElement };
  return indexed;
}

/**
 * Reads the map for the icons and objectSites now, so the first search does not hold up the game (about two seconds). For the
 * server's start, once its regions are there. What cannot be read now is tried again by the first search.
 */
function readWorldMap() {
  try {
    if (started?.getRegionManager().regions.size > 0) readMapIcons();
  } catch (error) {
    console.error("[PlayerSdk] could not read the world's map at the start", error);
  }
}

/** Where objects of a name are placed anywhere in the world (see WorldLocations.objectSites). */
function objectSites(query = {}) {
  readMapIcons();
  return WorldLocations.objectSites(query);
}

module.exports = { startMapIcons, readWorldMap, objectSites };
