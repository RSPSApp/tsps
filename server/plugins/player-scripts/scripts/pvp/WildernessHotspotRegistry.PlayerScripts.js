"use strict";

// The PvP hotspots (data/hotspots.json): places in the Wilderness where PvP bots stay and fight
// each other. Each is `{ id, x, y, radius, combat?: [min, max], smite?, f2p?, profiles?,
// fightsPerHour?, maxFights? }`: the square of `radius` around x/y; the combat band its bots' kits
// are drawn in; protection prayers off (Smite only); free-to-play kits; the PvP profiles its bots
// play (all when absent); how often each bot starts a fight (always when absent); and how many
// fights it holds at once. How many bots stand in one is a plan row's count (Plans.PlayerScripts).

const fs = require("fs");
const path = require("path");
const { server } = require("./Game.PlayerScripts");
const { listPvpProfiles } = require("./PvpProfileRegistry.PlayerScripts");

const HOTSPOTS_FILE = path.join(__dirname, "data", "hotspots.json");

/** A hotspots.json entry in the shape the PvP engine reads. */
function toHotspot(spot) {
  if (!spot?.id || !Number.isInteger(spot.x) || !Number.isInteger(spot.y)) {
    throw new Error(`[hotspots] ${spot?.id ?? "a hotspot"} needs an id and integer x and y`);
  }
  const z = spot.z ?? 0;
  const radius = spot.radius ?? 6;
  return Object.freeze({
    id: spot.id,
    anchor: Object.freeze({ x: spot.x, y: spot.y, z }),
    area: Object.freeze({ minX: spot.x - radius, maxX: spot.x + radius, minY: spot.y - radius, maxY: spot.y + radius, z }),
    // Free worlds only have f2p gear, which can't reach members combat bands.
    combatLevelRange: spot.combat && server().membersWorld() ? Object.freeze({ min: spot.combat[0], max: spot.combat[1] }) : undefined,
    smiteOnly: spot.smite === true,
    f2p: spot.f2p === true,
    // How often each bot here starts a fight; null: whenever it has a target.
    fightsPerHour: Number.isFinite(spot.fightsPerHour) ? Math.max(0, spot.fightsPerHour) : null,
    maxSimultaneousFights: Number.isFinite(spot.maxFights) ? Math.max(1, Math.floor(spot.maxFights)) : null,
    allowedProfiles: Object.freeze([...(spot.profiles ?? listPvpProfiles().map((profile) => profile.id))]),
  });
}

// Read on first use: the world type (members or not) is known by then.
let loaded = null;
function registry() {
  if (loaded) return loaded;
  const hotspots = new Map();
  for (const spot of JSON.parse(fs.readFileSync(HOTSPOTS_FILE, "utf8"))) {
    if (hotspots.has(spot?.id)) throw new Error(`[hotspots] ${spot.id} is listed twice`);
    hotspots.set(spot.id, toHotspot(spot));
  }
  const all = Object.freeze([...hotspots.values()]);
  // On a free-to-play world only a free-to-play hotspot with its anchor in free land is usable.
  const usable = Object.freeze(all.filter((hotspot) =>
    (server().membersWorld() || hotspot.f2p) && !server().membersArea(hotspot.anchor.x, hotspot.anchor.y)));
  loaded = { hotspots, all, usable };
  return loaded;
}

function getWildernessHotspot(hotspotId) {
  return registry().hotspots.get(hotspotId) ?? null;
}

function listWildernessHotspots() {
  return [...registry().all];
}

function getEnabledWildernessHotspots() {
  return [...registry().usable];
}

function usesSmiteOnlyPrayers(player, state) {
  return getWildernessHotspot(state?.pvp?.hotspotId)?.smiteOnly === true;
}

function hotspotContainsLocation(hotspot, location) {
  if (!hotspot?.area || !location) return false;
  const x = location.getX?.() ?? location.x;
  const y = location.getY?.() ?? location.y;
  const z = location.getZ?.() ?? location.z;
  if (!Number.isFinite(x) || !Number.isFinite(y) || !Number.isFinite(z)) return false;
  return z === hotspot.area.z && x >= hotspot.area.minX && x <= hotspot.area.maxX &&
    y >= hotspot.area.minY && y <= hotspot.area.maxY;
}

/** The hotspot's anchor tile, `{ x, y, z }`. */
function hotspotAnchorTile(hotspot) {
  return hotspot?.anchor ? { ...hotspot.anchor } : null;
}

function isOutsideWildernessHotspots(location) {
  return !registry().usable.some((hotspot) => hotspotContainsLocation(hotspot, location));
}

module.exports = {
  hotspotAnchorTile,
  getEnabledWildernessHotspots,
  getWildernessHotspot,
  hotspotContainsLocation,
  isOutsideWildernessHotspots,
  listWildernessHotspots,
  usesSmiteOnlyPrayers,
};
