"use strict";

const { server } = require("./Game.ScriptBots");
const { readBotSites } = require("./Sites.ScriptBots");
const { isLoadoutAvailable } = require("./PvpLoadoutRegistry.ScriptBots");
const { listPvpProfiles } = require("./PvpProfileRegistry.ScriptBots");
const { normalizeRegionDensity } = require("./RegionDensity.ScriptBots");
const fs = require("fs");
const path = require("path");

function freezeArea(area) {
  if (!area || !Number.isFinite(area.minX) || !Number.isFinite(area.maxX) ||
      !Number.isFinite(area.minY) || !Number.isFinite(area.maxY)) {
    throw new Error("[pvp bot loadouts] hotspot has an invalid area");
  }
  return Object.freeze({
    minX: area.minX,
    maxX: area.maxX,
    minY: area.minY,
    maxY: area.maxY,
    z: area.z ?? 0,
  });
}

function freezeHotspot(hotspot) {
  return Object.freeze({
    ...hotspot,
    area: freezeArea(hotspot.area),
    // Free worlds only have f2p gear, which can't reach members combat bands.
    combatLevelRange: server().membersWorld() ? hotspot.combatLevelRange : undefined,
    anchor: Object.freeze({ ...(hotspot.anchor ?? {}) }),
    roamRadius: Number.isFinite(hotspot.roamRadius) ? Math.max(1, Math.floor(hotspot.roamRadius)) : 3,
    lingerMs: Number.isFinite(hotspot.lingerMs) ? Math.max(0, Math.floor(hotspot.lingerMs)) : 10000,
    maxSimultaneousFights: Number.isFinite(hotspot.maxSimultaneousFights)
      ? Math.max(1, Math.floor(hotspot.maxSimultaneousFights))
      : null,
    allowedProfiles: Object.freeze([...(hotspot.allowedProfiles ?? [])]),
    allowedLoadouts: Object.freeze([...hotspot.allowedLoadouts]),
    activityWeights: Object.freeze({ ...(hotspot.activityWeights ?? {}) }),
  });
}

/**
 * PvP bots are configured with the rest of the bot population, in bot-sites.json: the
 * "pvp" block holds pool size and active-region spread, and every site with a `pvp`
 * block is a hotspot. Its gear is the loadout groups `pvp.loadouts` lists from
 * pvp-bot-loadouts.json or, without that list, the groups tagged with its `style`.
 */
//
// Read on first use, not when the module loads: the sites apply the world config, which the bot
// reads through the core API the PlayerSdk plugin binds at register.
let loaded = null;
function registry() {
  if (loaded) return loaded;
  const sitesFile = readBotSites();
  const config = sitesFile.pvp ?? {};
  const pool = Math.max(0, Math.floor(Number(config.botPool ?? 0)));
  const hotspots = loadWildernessHotspots(sitesFile);
  loaded = {
    smiteOnlyRegions: new Set(config.smiteOnlyRegions ?? []),
    settings: Object.freeze({
      botPool: pool,
      activeRegionBotsPerRegion: Math.max(0, Math.floor(Number(config.activeRegionBotsPerRegion ?? 0))),
      activeRegionBotsByRegion: normalizeRegionDensity(config.activeRegionBotsByRegion, pool),
      activeRegionInset: Math.max(0, Math.floor(Number(config.activeRegionInset ?? 0))),
    }),
    hotspots,
    ids: Object.freeze(Object.keys(hotspots)),
  };
  return loaded;
}


/** A bot-sites.json PvP site in the hotspot shape the PvP brain reads. */
function siteToHotspot(site, loadouts) {
  const { pvp } = site;
  const z = site.z ?? 0;
  const radius = site.radius ?? 6;
  let allowedLoadouts;
  if (pvp.loadouts !== undefined) {
    // An explicit list of loadout groups wins over the style's tags.
    const known = new Set(loadouts.map((loadout) => loadout.id));
    if (!Array.isArray(pvp.loadouts) || pvp.loadouts.length === 0) {
      throw new Error(`[bot sites] ${site.id}: pvp.loadouts must list at least one loadout`);
    }
    const unknown = pvp.loadouts.filter((id) => !known.has(id));
    if (unknown.length > 0) {
      throw new Error(`[bot sites] ${site.id}: unknown loadout ${unknown.join(", ")}`);
    }
    allowedLoadouts = [...new Set(pvp.loadouts)];
  } else {
    // f2p gear only joins f2p sites; a free world filters to f2p gear on its own.
    allowedLoadouts = loadouts
      .filter((loadout) => loadout.tags?.includes(pvp.style))
      .filter((loadout) => pvp.style === "f2p" || !loadout.tags.includes("f2p"))
      .map((loadout) => loadout.id);
    if (allowedLoadouts.length === 0) {
      throw new Error(`[bot sites] ${site.id}: no loadout is tagged '${pvp.style}'`);
    }
  }
  return {
    id: site.id,
    enabled: site.enabled === true,
    targetBots: site.bots,
    anchor: { x: site.x, y: site.y, z },
    area: site.area
      ? { ...site.area, z: site.area.z ?? z }
      : { minX: site.x - radius, maxX: site.x + radius, minY: site.y - radius, maxY: site.y + radius, z },
    roamRadius: pvp.roam,
    lingerMs: pvp.lingerMs,
    maxSimultaneousFights: pvp.maxFights,
    smiteOnly: pvp.smiteOnly === true,
    combatLevelRange: pvp.combat ? { min: pvp.combat[0], max: pvp.combat[1] } : undefined,
    allowedProfiles: pvp.profiles ?? listPvpProfiles().map((profile) => profile.id),
    allowedLoadouts,
    activityWeights: pvp.weights,
  };
}

function loadWildernessHotspots(sitesFile) {
  const loadoutFile = path.join(__dirname, "data", "pvp-bot-loadouts.json");
  const loadouts = JSON.parse(fs.readFileSync(loadoutFile, "utf8")).loadouts ?? [];
  const hotspots = {};
  for (const site of (sitesFile.sites ?? []).filter((entry) => entry.pvp)) {
    if (!site.id || hotspots[site.id]) {
      throw new Error("[bot sites] PvP site ids must be unique");
    }
    hotspots[site.id] = freezeHotspot(siteToHotspot(site, loadouts));
  }
  return Object.freeze(hotspots);
}

function getWildernessHotspot(hotspotId) {
  return registry().hotspots[hotspotId] ?? null;
}

function usesSmiteOnlyPrayers(player, state) {
  if (getWildernessHotspot(state?.pvp?.hotspotId)?.smiteOnly === true) return true;
  const location = player ? server().location(player) : null;
  return location != null && registry().smiteOnlyRegions.has(
    `${location.z}:${location.x >> 6}:${location.y >> 6}`
  );
}

function listWildernessHotspots() {
  const { ids, hotspots } = registry();
  return ids.map((hotspotId) => hotspots[hotspotId]);
}

// On a free-to-play world a hotspot also needs an f2p loadout and an anchor in free land.
function isHotspotUsable(hotspot) {
  return hotspot.enabled === true &&
    hotspot.allowedLoadouts.some(isLoadoutAvailable) &&
    !server().membersArea(hotspot.anchor.x, hotspot.anchor.y);
}

// The world type is fixed at startup, so the usable set is resolved once, on first use (the
// world's definition is read by then): bot navigation asks for it inside its tile loops.
let enabledHotspots = null;
function enabledWildernessHotspots() {
  enabledHotspots ??= Object.freeze(
    listWildernessHotspots().filter(isHotspotUsable)
  );
  return enabledHotspots;
}

function getEnabledWildernessHotspots() {
  return enabledWildernessHotspots().slice();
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
  if (!hotspot?.anchor) return null;
  return { x: hotspot.anchor.x, y: hotspot.anchor.y, z: hotspot.anchor.z ?? 0 };
}

function isOutsideWildernessHotspots(location) {
  return !enabledWildernessHotspots().some((hotspot) => hotspotContainsLocation(hotspot, location));
}

module.exports = {
  _test: { siteToHotspot },
  get PVP_BOT_SETTINGS() { return registry().settings; },
  get WILDERNESS_HOTSPOT_IDS() { return registry().ids; },
  get WILDERNESS_HOTSPOTS() { return registry().hotspots; },
  hotspotAnchorTile,
  getEnabledWildernessHotspots,
  getWildernessHotspot,
  hotspotContainsLocation,
  isOutsideWildernessHotspots,
  listWildernessHotspots,
  usesSmiteOnlyPrayers,
};
