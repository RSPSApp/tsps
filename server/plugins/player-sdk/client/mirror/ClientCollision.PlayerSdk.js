"use strict";

// Collision as a client knows it, for the routes the SDK plans (findPath, long routes, travel). A client builds its collision
// from its map and the loc frames it is sent for its scene, and nothing else: inside its scene that is the map (the cache's map
// files, or for an instance the template chunks its palette copies) with every LOC_ADD_CHANGE / LOC_DEL it was sent laid over it,
// the same view ClientWorld draws objects from. So an object hidden for this one player (hideMapObjectFor) is not in its routes,
// an object shown only to its owner is in the owner's routes only, and an instance's spawned locs are in the routes of the players
// who were sent them; the server's shared clipping, which differs from every one of these, is not read. Outside its scene the
// client has only the map, the same everywhere for everyone (a wiki map): a door someone opened in another town, a tree felled out
// of view, are not known there. The walk itself is pathed by the server, as a client's walk click is, for a bot as for a player.

const { core } = require("../../core/Core.PlayerSdk");
const ClientView = require("./ClientView.PlayerSdk");
const Scene = require("./Scene.PlayerSdk");

const SCENE_TILES = 104;

/** The tiles of `player`'s client scene, `{ baseX, baseY }`, or null before its first rebuild. */
function sceneBase(player, api = core()) {
  const region = ClientView.track(player, api.World).scene.region;
  return region ? { baseX: (region.regionX - 6) * 8, baseY: (region.regionY - 6) * 8 } : null;
}

/**
 * A `getFlag(x, y, z)` for `player`'s routes: the collision its client builds on the tiles of its scene (the map and the loc
 * frames it was sent), the cache map's beyond them. The scene is read once, so one route is planned against one scene. `api` is
 * the core (`RegionManager`, `World`): the bound one by default.
 */
function flagsFor(player, api = core()) {
  const { RegionManager } = api;
  const scene = player ? ClientView.track(player, api.World).scene : null;
  const region = scene?.region ?? null;
  if (!region) return (x, y, z) => RegionManager.getMapClipping(x, y, z);
  const baseX = (region.regionX - 6) * 8;
  const baseY = (region.regionY - 6) * 8;
  const inScene = (x, y) => x >= baseX && x < baseX + SCENE_TILES && y >= baseY && y < baseY + SCENE_TILES;
  const palette = region.instance ? region : null;
  const mapFlag = palette ? (x, y, z) => Scene.paletteClipAt(palette, x, y, z) : (x, y, z) => RegionManager.getMapClipping(x, y, z);
  const sent = sentOverlay(api, scene, palette, mapFlag, inScene);
  const flags = (x, y, z) => {
    if (palette || inScene(x, y)) return sent.get(tileKey(x, y, z)) ?? mapFlag(x, y, z);
    return RegionManager.getMapClipping(x, y, z);
  };
  // The tiles its client has more open than the map: something it was sent took a loc away (a door opened, rubble cleared).
  flags.opened = () => [...sent].map(([k, flag]) => ({ tile: k.split(",").map(Number), flag }))
    .filter(({ tile, flag }) => (mapFlag(...tile) & ~flag) !== 0).map(({ tile: [x, y, z] }) => ({ x, y, z }));
  return flags;
}

const tileKey = (x, y, z) => `${x},${y},${z}`;

/**
 * The tiles the client's loc frames changed, with their flags: for each loc it was sent (by tile and layer, the latest), the map's
 * own loc in that layer taken out and the sent one put in, by the server's own clipping rules on a layer whose untouched tiles are
 * the map's.
 */
function sentOverlay(api, scene, palette, mapFlag, inScene) {
  const { GameObject } = require("../../../../src/main/typescript/elvarg/game/entity/impl/object/GameObject");
  const { Location } = require("../../../../src/main/typescript/elvarg/game/model/Location");
  const { RegionManager } = api;
  const clips = new Map();
  const keyOf = (location) => tileKey(location.getX(), location.getY(), location.getZ());
  const layer = {
    hasClip: () => true,
    getClip: (location) => clips.get(keyOf(location)) ?? mapFlag(location.getX(), location.getY(), location.getZ()),
    setClip: (location, value) => { clips.set(keyOf(location), value); },
  };
  // A loc that clips onto the layer (not registered anywhere; RegionManager's map overlay does the same).
  const onLayer = (id, x, y, z, type, face) => {
    const object = new GameObject(id, new Location(x, y, z), type, face, null);
    object.getPrivateArea = () => layer;
    return object;
  };
  for (const loc of scene.locs.values()) {
    if (!inScene(loc.x, loc.y)) continue; // a boat deck's own scene
    const slot = Scene.layerOf(loc.shape);
    for (const original of mapLocsAt(api, palette, loc.x, loc.y, loc.z)) {
      if (Scene.layerOf(original.type) === slot) RegionManager.removeObjectClipping(onLayer(original.id, loc.x, loc.y, loc.z, original.type, original.face));
    }
    if (loc.id >= 0) RegionManager.addObjectClipping(onLayer(loc.id, loc.x, loc.y, loc.z, loc.shape, loc.rotation));
  }
  return clips;
}

/**
 * The locs the map itself puts on a tile, `{ id, type, face }`: a palette's template locs, or the main world's map objects as the
 * cache has them (RegionManager.mapObjectsAt: those standing now, and those the world removed since).
 */
function mapLocsAt(api, palette, x, y, z) {
  if (palette) return Scene.paletteLocsAt(palette, x, y, z);
  return api.RegionManager.mapObjectsAt(x, y, z).map((object) => ({ id: object.getId(), type: object.getType(), face: object.getFace() }));
}

module.exports = { flagsFor, sceneBase };
