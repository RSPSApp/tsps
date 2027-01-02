// The PvP hotspots: the Wilderness places (plugins/areas/wilderness/hotspots.json, a fact of the
// world) with the settings of the bots that fight there (data/hotspots.json, by id):
// `{ id, combat?: [min, max], smite?, profiles?, fightsPerHour?, maxFights? }`: the combat band
// its bots' kits are drawn in; protection prayers off (Smite only); the PvP profiles its bots
// play (all when absent); how often each bot starts a fight (always when absent); and how many
// fights it holds at once. How many bots stand in one is a plan row's count.

const fs = require("fs");
const path = require("path");
const { server } = require("./World.PlanPvp");
const { listPvpProfiles } = require("./Profiles.PlanPvp");

const HOTSPOTS_FILE = path.join(__dirname, "data", "hotspots.json");

/** A world hotspot with its bots' settings, in the shape the PvP engine reads. */
function toHotspot(place, spot) {
  return Object.freeze({
    ...place,
    // Free worlds only have f2p gear, which can't reach members combat bands.
    combatLevelRange: spot.combat && server().data.cache.membersWorld() ? Object.freeze({ min: spot.combat[0], max: spot.combat[1] }) : undefined,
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
  for (const place of server().data.server.wildernessHotspots()) hotspots.set(place.id, toHotspot(place, settings.get(place.id) ?? {}));
  for (const id of settings.keys()) if (!hotspots.has(id)) throw new Error(`[hotspots] ${id} has settings but no place`);
  const all = Object.freeze([...hotspots.values()]);
  // On a free-to-play world only a free-to-play hotspot with its anchor in free land is usable.
  const usable = Object.freeze(all.filter((hotspot) =>
    (server().data.cache.membersWorld() || hotspot.f2p) && !server().data.cache.membersArea(hotspot.anchor.x, hotspot.anchor.y)));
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
  return state?.pvp?.smiteOnly === true || getWildernessHotspot(state?.pvp?.hotspotId)?.smiteOnly === true;
}

function hotspotContainsLocation(hotspot, location) {
  if (!hotspot?.area || !location) return false;
  const x = location.getX?.() ?? location.x;
  const y = location.getY?.() ?? location.y;
  const z = location.getZ?.() ?? location.z;
  if (!Number.isFinite(x) || !Number.isFinite(y) || !Number.isFinite(z)) return false;
  return z === hotspot.area.z && x >= hotspot.area.minX && x <= hotspot.area.maxX &&
    y >= hotspot.area.minY && y <= hotspot.area.maxY &&
    (!hotspot.area.polygon || hotspot.area.rows[y - hotspot.area.minY].some(([left, right]) => left <= x && x <= right));
}

/** Draw without replacement. Never fall back to a safe, blocked or out-of-area tile. */
function* polygonTiles(area, sdk = server()) {
  const tiles = [];
  for (const [offset, runs] of area.rows.entries()) {
    for (const [left, right] of runs) for (let x = left; x <= right; x++) {
      tiles.push({ x, y: area.minY + offset, z: area.z });
    }
  }
  const queries = sdk.client.queries;
  while (tiles.length) {
    const index = Math.floor(Math.random() * tiles.length);
    const tile = tiles[index];
    tiles[index] = tiles[tiles.length - 1];
    tiles.pop();
    if (queries.wildernessTile(tile) && !queries.tileBlocked(null, tile) && !sdk.data.cache.water(tile)) yield tile;
  }
}

function polygonSpawns(area, count, sdk, used, allowPartial = false) {
  if (count <= 0) return [];
  const chosen = [];
  for (const tile of polygonTiles(area, sdk)) {
    if (used?.has(tile.z * 268435456 + tile.x * 16384 + tile.y)) continue;
    chosen.push(tile);
    if (chosen.length === count) break;
  }
  if (!allowPartial && chosen.length < count) throw new Error(`Hotspot has only ${chosen.length} valid PvP tiles for ${count} fighters`);
  if (used) for (const tile of chosen) used.add(tile.z * 268435456 + tile.x * 16384 + tile.y);
  return chosen;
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
  polygonSpawns,
  polygonTiles,
  getEnabledWildernessHotspots,
  getWildernessHotspot,
  hotspotContainsLocation,
  isOutsideWildernessHotspots,
  listWildernessHotspots,
  usesSmiteOnlyPrayers,
};
