// The PvP hotspots: the Wilderness places (plugins/areas/wilderness/hotspots.json, a fact of the
// world) with the settings of the bots that fight there (data/hotspots.json, by id):
// `{ id, combat?: [min, max], smite?, profiles?, fightsPerHour?, maxFights? }`: the combat band
// its bots' kits are drawn in; protection prayers off (Smite only); the PvP profiles its bots
// play (all when absent); how often each bot starts a fight (always when absent); and how many
// fights it holds at once. How many bots stand in one is a plan row's count (Plans.BotScripts).

const fs = require("fs");
const path = require("path");
const { server } = require("./Game.BotScripts");
const { listPvpProfiles } = require("./PvpProfileRegistry.BotScripts");
const { wildernessHotspots } = require("../../../areas/wilderness/Hotspots.Wilderness");

const HOTSPOTS_FILE = path.join(__dirname, "data", "hotspots.json");

/** A world hotspot with its bots' settings, in the shape the PvP engine reads. */
function toHotspot(place, spot) {
  return Object.freeze({
    ...place,
    // Free worlds only have f2p gear, which can't reach members combat bands.
    combatLevelRange: spot.combat && server().membersWorld() ? Object.freeze({ min: spot.combat[0], max: spot.combat[1] }) : undefined,
    smiteOnly: spot.smite === true,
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
  const settings = new Map(JSON.parse(fs.readFileSync(HOTSPOTS_FILE, "utf8")).map((spot) => [spot.id, spot]));
  for (const place of wildernessHotspots()) hotspots.set(place.id, toHotspot(place, settings.get(place.id) ?? {}));
  for (const id of settings.keys()) if (!hotspots.has(id)) throw new Error(`[hotspots] ${id} has settings but no place`);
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
