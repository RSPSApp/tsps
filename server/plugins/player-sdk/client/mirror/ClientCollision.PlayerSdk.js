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
/** Walls, wall decorations, scenery and floor decorations: a tile holds one loc of each. */
const LAYERS = 4;

/** A scene's south-west tile: the last player sync's, as the scene moves with no rebuild in a private area drawn from the cache map (PlayerSession's sceneRebuildFor). */
function baseOf(scene) {
  if (!scene?.region) return null;
  if (scene.synced) return { baseX: scene.baseX, baseY: scene.baseY };
  return { baseX: (scene.region.regionX - 6) * 8, baseY: (scene.region.regionY - 6) * 8 };
}

/** The tiles of `player`'s client scene, `{ baseX, baseY }`, or null before its first rebuild. */
const sceneBase = (player, api = core()) => baseOf(ClientView.track(player, api.World).scene);

/**
 * A `getFlag(x, y, z)` for `player`'s routes: the collision its client builds on the tiles of its scene (the map and the loc
 * frames it was sent), the cache map's beyond them (for an instance that is one straight copy of the map, that map's). The scene is read once, so one route is planned against one scene. `api` is
 * the core (`RegionManager`, `World`): the bound one by default.
 */
function flagsFor(player, api = core()) {
  const { RegionManager } = api;
  const scene = player ? ClientView.track(player, api.World).scene : null;
  const region = scene?.region ?? null;
  if (!region) return (x, y, z) => RegionManager.getMapClipping(x, y, z);
  const { baseX, baseY } = baseOf(scene);
  const inScene = (x, y) => x >= baseX && x < baseX + SCENE_TILES && y >= baseY && y < baseY + SCENE_TILES;
  const palette = region.instance ? region : null;
  const mapFlag = palette ? (x, y, z) => Scene.paletteClipAt(palette, x, y, z) : (x, y, z) => RegionManager.getMapClipping(x, y, z);
  const sent = sentOverlay(api, scene, palette, mapFlag, inScene);
  const copied = palette && straightCopy(palette);
  const flags = (x, y, z) => {
    if (copied && !inScene(x, y)) return RegionManager.getMapClipping(x - copied.x, y - copied.y, z);
    if (palette || inScene(x, y)) return sent.get(tileKey(x, y, z)) ?? mapFlag(x, y, z);
    return RegionManager.getMapClipping(x, y, z);
  };
  // The tiles its client has more open than the map: something it was sent took a loc away (a door opened, rubble cleared).
  flags.opened = () => [...sent].map(([k, flag]) => ({ tile: k.split(",").map(Number), flag }))
    .filter(({ tile, flag }) => (mapFlag(...tile) & ~flag) !== 0).map(({ tile: [x, y, z] }) => ({ x, y, z }));
  return flags;
}

const layers = new WeakMap();

/** NPCs a shot does not pass, by their ids' names: the Castle Wars and Soul Wars barricades. */
const STOPS_SHOTS = "Barricade";

/**
 * `flagsFor` as the map layer the server's own rules take (`hasClip`, `getClip`), for whether a tile is blocked or a line is clear in the
 * player's scene: a room set up on the real map (the Inferno's supports) is in the locs its client was sent, and no region rebuild tells of it.
 * One a tick. Null before the client's first rebuild, and on a boat, whose deck is a scene of its own (mapLayer has it).
 */
function layerFor(player, api = core()) {
  const scene = player ? ClientView.track(player, api.World).scene : null;
  const me = scene?.players.get(scene.localIndex);
  if (!scene?.region || (me && [...scene.boats.values()].some((boat) => boat.scene && Scene.inDeck(boat, me.x, me.y)))) return null;
  const known = layers.get(scene);
  if (known?.tick === scene.tick && known.locs === scene.locs.size) return known.layer;
  const flags = flagsFor(player, api);
  const stops = new Set();
  for (const npc of scene.npcs.values()) if (api.NpcDefinition?.forId(npc.typeId)?.getName() === STOPS_SHOTS) stops.add(tileKey(npc.x, npc.y, npc.z));
  const layer = {
    hasClip: () => true,
    getClip: (location) => {
      const [x, y, z] = [location.getX(), location.getY(), location.getZ()];
      return flags(x, y, z) | (stops.has(tileKey(x, y, z)) ? api.RegionManager.PROJECTILE_TILE_BLOCKED : 0);
    },
  };
  layers.set(scene, { tick: scene.tick, locs: scene.locs.size, layer });
  return layer;
}

const straightCopies = new WeakMap();

/**
 * How far an instance lies from the map it copies, `{ x, y }`, when its whole palette is one straight copy (every chunk shifted alike,
 * none turned): what lies beyond the scene is then that map going on, as a player who knows the place knows. Null for a patchwork.
 */
function straightCopy(region) {
  if (straightCopies.has(region)) return straightCopies.get(region);
  let shift = null;
  let straight = true;
  region.instance.forEach((plane, z) => plane.forEach((column, cx) => column.forEach((packed, cy) => {
    const chunk = Scene.unpackChunk(packed);
    if (!chunk || !straight) return;
    const x = (region.regionX - 6 + cx - chunk.chunkX) * 8;
    const y = (region.regionY - 6 + cy - chunk.chunkY) * 8;
    shift ??= { x, y };
    straight = chunk.rotation === 0 && chunk.plane === z && shift.x === x && shift.y === y;
  })));
  const copy = straight ? shift : null;
  straightCopies.set(region, copy);
  return copy;
}

/**
 * For a player in an instance that is one straight copy of the map: `(x, y) => { x, y }`, the map's tile a tile past their scene copies,
 * or null for one in the scene. Null (no function) in a patchwork, where nothing is known past the scene, and in the main world.
 */
function mapPastScene(player, api = core()) {
  const scene = player ? ClientView.track(player, api.World).scene : null;
  const copied = scene?.region?.instance ? straightCopy(scene.region) : null;
  if (!copied) return null;
  const { baseX, baseY } = baseOf(scene);
  return (x, y) => (x >= baseX && x < baseX + SCENE_TILES && y >= baseY && y < baseY + SCENE_TILES ? null : { x: x - copied.x, y: y - copied.y });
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

/** The locs a client has on a tile, `{ id, type, face }`: the map's own, those it was sent in their layers' place. */
function locsAt(player, x, y, z, api = core()) {
  const source = mapPastScene(player, api)?.(x, y);
  if (source) {
    api.RegionManager.getClipping(source.x, source.y, z, null); // loads the region's map objects
    return mapLocsAt(api, null, source.x, source.y, z);
  }
  const scene = player ? ClientView.track(player, api.World).scene : null;
  const palette = scene?.region?.instance ? scene.region : null;
  const locs = new Map(mapLocsAt(api, palette, x, y, z).map((loc) => [Scene.layerOf(loc.type), loc]));
  for (let layer = 0; layer < LAYERS; layer++) {
    const sent = scene?.locs.get(`${tileKey(x, y, z)},${layer}`);
    if (!sent) continue;
    if (sent.id >= 0) locs.set(layer, { id: sent.id, type: sent.shape, face: sent.rotation });
    else locs.delete(layer);
  }
  return [...locs.values()];
}

module.exports = { flagsFor, locsAt, mapPastScene, sceneBase, layerFor };
