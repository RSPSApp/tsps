"use strict";

const Mode = require("../league/Common.LeagueMode");
const Areas = require("./Common.LeagueAreaUnlocks");
const AreaInterface = require("./Interface.LeagueAreaUnlocks");

const DEMONIC_PACTS = 6;
const WAYSTONE_PREFIX = "league_6_yama_waystone_";
const ROOTS = "league_6_yama_roots_corner";
const SCENERY = 10;
const GROUND_DECORATION = 22;
const { placements } = require("../data/league-waystones.json");
const CORNERS = [[0, 0], [0, 1], [1, 0], [1, 1]];
const waystones = new Map();

function spawn() {
  if (Mode.worldLeague() !== DEMONIC_PACTS) return;
  const { CacheDefinitions, GameObject, Location, ObjectManager, RegionManager } = Areas.core;
  const roots = CacheDefinitions.getLocId(ROOTS);
  for (const [area, x, y, rotation, rootRotations] of placements) {
    const id = CacheDefinitions.getLocId(WAYSTONE_PREFIX + area);
    if (id == null) continue;
    const region = Areas.areaByName(area === "desert" ? "kharidian desert" : area);
    if (!region) continue;
    waystones.set(id, region.id);
    RegionManager.loadMapFiles(x, y);
    ObjectManager.register(new GameObject(id, new Location(x, y, 0), SCENERY, rotation, null), true);
    if (roots == null) continue;
    for (const [corner, [dx, dy]] of CORNERS.entries()) {
      ObjectManager.register(new GameObject(roots, new Location(x + dx, y + dy, 0), GROUND_DECORATION, rootRotations[corner], null), true);
    }
  }
}

function channel({ player, object }) {
  if (Areas.leagueOf(player) !== DEMONIC_PACTS || !waystones.has(object?.getId?.())) return false;
  return AreaInterface.open({ player });
}

function channelArea({ player, object }) {
  const areaId = waystones.get(object?.getId?.());
  if (Areas.leagueOf(player) !== DEMONIC_PACTS || areaId === undefined) return false;
  return AreaInterface.open({ player, areaId });
}

function channelActions() {
  const { CacheDefinitions } = Areas.core;
  const actions = { Channel: channel };
  for (const [area] of placements) {
    const id = CacheDefinitions.getLocId(WAYSTONE_PREFIX + area);
    const action = id === null ? null : CacheDefinitions.getObject(id)?.actions?.[1];
    if (action) actions[action] = channelArea;
  }
  return actions;
}

module.exports = function attach(api) {
  api.onServerStartup(spawn);
  api.onObjectInteraction("Waystone", channelActions());
};
