"use strict";

// Collision as a client knows it, for the routes the SDK plans (findPath, long routes, travel). A client builds its collision
// from the cache map and the loc changes it is sent for its scene; the server sends every shared change in a scene when the
// scene is built and as it happens (ObjectManager.onRegionChange), so inside the client's scene that is the server's live
// clipping. Outside it the client has only the cache map, the same everywhere for everyone (a wiki map): a door someone
// opened in another town, a tree felled out of view, are not known there. The walk itself is pathed by the server, as a
// client's walk click is.

const { core } = require("./Core.PlayerSdk");
const ClientView = require("./ClientView.PlayerSdk");

const SCENE_TILES = 104;

/** The tiles of `player`'s client scene, `{ baseX, baseY }`, or null before its first rebuild. */
function sceneBase(player, api = core()) {
  const region = ClientView.track(player, api.World).scene.region;
  return region ? { baseX: (region.regionX - 6) * 8, baseY: (region.regionY - 6) * 8 } : null;
}

/**
 * A `getFlag(x, y, z)` for `player`'s routes: the live clipping on the tiles of its scene, the cache map's beyond them. The
 * scene is read once, so one route is planned against one scene. `api` is the core (`RegionManager`, `World`): the bound one by default.
 */
function flagsFor(player, api = core()) {
  const { RegionManager } = api;
  const base = player ? sceneBase(player, api) : null;
  const inScene = (x, y) => base !== null &&
    x >= base.baseX && x < base.baseX + SCENE_TILES && y >= base.baseY && y < base.baseY + SCENE_TILES;
  return (x, y, z) => (inScene(x, y) ? RegionManager.getClipping(x, y, z, null) : RegionManager.getMapClipping(x, y, z));
}

module.exports = { flagsFor, sceneBase };
