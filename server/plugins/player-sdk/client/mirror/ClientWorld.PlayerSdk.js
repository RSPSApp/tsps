"use strict";

// What a client draws around the player: NPCs, players, map objects and ground items within `radius` tiles on the player's plane,
// all of it from what the client was sent and what it has locally. NPCs and players are the client scene (ClientScene: decoded
// player and NPC updates); map objects are the map (the cache's map files: the main world's, or the template chunks an instance or a
// boat's deck copies) with the loc frames the client was sent since its scene was built laid over it; ground stacks are the
// ground-item frames. Names, options and levels come from the cache.

const { PLAYER_INTERACTION_OFFSET, clientScene, deckTileToWorld, healthRatio, boatAt, deckOf } = require("./ClientScene.PlayerSdk");
const ClientView = require("./ClientView.PlayerSdk");
const Scene = require("./Scene.PlayerSdk");

const tile = (location) => ({ x: location.getX(), y: location.getY(), z: location.getZ() });

/**
 * The locs on the tiles within `radius` of `center` (`{ x, y, z }`), one a layer: the map's, then the loc frames over them (a Map: read its values).
 * `region` is the palette scene the tiles are in (an instance, a deck), or null for the main world's map.
 */
function locsAround(core, decoded, center, radius, region) {
  const { MapObjects, RegionManager } = core;
  const found = new Map();
  // A number, not text: hundreds of players read thousands of tiles a tick.
  const span = 2 * radius + 1;
  const keyOf = (x, y, type) => ((x - center.x + radius) * span + (y - center.y + radius)) * 4 + Scene.layerOf(type);
  const put = (x, y, z, type, id, face) => found.set(keyOf(x, y, type), { id, x, y, z, type, face });
  if (!region) {
    for (let x = center.x - radius; x <= center.x + radius; x += 64 - (x & 63)) {
      for (let y = center.y - radius; y <= center.y + radius; y += 64 - (y & 63)) RegionManager?.loadMapFiles?.(x, y, false);
    }
  }
  for (let x = center.x - radius; x <= center.x + radius; x++) {
    for (let y = center.y - radius; y <= center.y + radius; y++) {
      if (region) {
        for (const loc of Scene.paletteLocsAt(region, x, y, center.z)) put(x, y, center.z, loc.type, loc.id, loc.face);
        continue;
      }
      for (const object of MapObjects.mapObjects.get(MapObjects.getHash(x, y, center.z)) ?? []) {
        const at = object.getLocation();
        if (at.getX() === x && at.getY() === y && at.getZ() === center.z) put(x, y, center.z, object.getType(), object.getId(), object.getFace());
      }
    }
  }
  for (const loc of decoded.locs.values()) {
    if (loc.z !== center.z || Math.abs(loc.x - center.x) > radius || Math.abs(loc.y - center.y) > radius) continue;
    const key = keyOf(loc.x, loc.y, loc.shape);
    if (loc.id < 0) found.delete(key);
    else found.set(key, { id: loc.id, x: loc.x, y: loc.y, z: loc.z, type: loc.shape, face: loc.rotation, sent: true });
  }
  return found;
}

/**
 * The locs of the boat's deck around the player, all on the level the player stands on. Everyone aboard stands on level 0 of the deck
 * scene, where a click resolves too, while the client draws the deck's own objects (helm, sails, facilities) on the template's deck
 * plane above it (BoatDeckArea.addLoc). Of two on one tile the upper is the one on deck.
 */
function deckLocsAround(core, decoded, here, radius, boat) {
  const deckLevel = deckOf(boat.configId)?.deckLevel ?? 1;
  const found = new Map();
  for (let z = here.z; z <= Math.max(here.z, deckLevel); z++) {
    for (const loc of locsAround(core, decoded, { x: here.x, y: here.y, z }, radius, boat.scene).values()) {
      found.set(`${loc.x},${loc.y},${Scene.layerOf(loc.type)}`, { ...loc, z: here.z });
    }
  }
  return [...found.values()];
}

/** Where the player is out at sea or on land: its boat's tile, aboard one. */
const seaTileOf = (here) => (here.aboard && here.boat ? here.boat : here);
const within = (a, b, radius) => Math.max(Math.abs(a.x - b.x), Math.abs(a.y - b.y)) <= radius;

/** The other ships any part of which can lie within `radius` tiles of the player (of its boat, aboard one). What stands on them is measured by the sea tile it is over. */
function shipsAround(decoded, here, radius) {
  const own = boatAt(decoded, here.x, here.y);
  return [...decoded.boats.values()].filter((boat) => {
    if (!boat.scene || boat === own) return false;
    const { sizeX = 8, sizeZ = 8 } = deckOf(boat.configId) ?? {};
    // However it is turned, no part of the deck is farther from the boat's tile than its two sides together.
    return within({ x: Math.floor(boat.fineX / 128), y: Math.floor(boat.fineY / 128) }, seaTileOf(here), radius + sizeX + sizeZ);
  });
}

/** The locs of another ship's deck, on the level its crew stands on, each with the sea tile it is over. */
function shipLocs(core, decoded, boat) {
  const { sizeX = 8, sizeZ = 8, deckLevel = 1 } = deckOf(boat.configId) ?? {};
  const [x, y] = [boat.scene.regionX * 8, boat.scene.regionY * 8];
  const locs = new Map();
  for (let z = 0; z <= deckLevel; z++) {
    for (const loc of locsAround(core, decoded, { x, y, z }, Math.max(sizeX, sizeZ), boat.scene).values()) {
      if (loc.x < x || loc.y < y || loc.x >= x + sizeX || loc.y >= y + sizeZ) continue;
      locs.set(`${loc.x},${loc.y},${Scene.layerOf(loc.type)}`, { ...loc, z: 0, sea: deckTileToWorld(boat, loc.x, loc.y) });
    }
  }
  return [...locs.values()];
}

/**
 * The map objects a client draws around it, with the cache's names and options (those with neither, and not sent to it, are scenery).
 * `at`: only those on this tile, none when it is no pair of whole numbers. `ships`: those on the decks of the other ships in view too.
 * Every read of the map objects comes through here: `radius` is a number of tiles, and no more than a scene is wide is looked through.
 */
function sceneObjects(core, p, radius, at = null, ships = false) {
  if (!(Number.isFinite(radius) && radius >= 0)) throw new RangeError("A radius is a number of tiles, 0 or more");
  radius = Math.min(radius, Scene.SCENE_TILES);
  if (at && !(Number.isInteger(at.x) && Number.isInteger(at.y))) return [];
  const scene = clientScene(core, p);
  const here = scene.self;
  if (!here) return [];
  const decoded = ClientView.track(p, core.World).scene;
  const boat = boatAt(decoded, here.x, here.y);
  const world = decoded.region?.instance ? decoded.region : null;
  if (at && !boat) {
    if (Math.max(Math.abs(at.x - here.x), Math.abs(at.y - here.y)) > radius) return [];
    return named(core, p, locsAround(core, decoded, { x: at.x, y: at.y, z: here.z }, 0, world).values());
  }
  const locs = boat
    // A boat deck has two scenes: the sea around the boat's tile, and the deck around the player.
    ? [...locsAround(core, decoded, { ...here.boat, z: 0 }, radius, world).values(), ...deckLocsAround(core, decoded, here, radius, boat)]
    : [...locsAround(core, decoded, here, radius, world).values()];
  if (ships) for (const ship of shipsAround(decoded, here, radius)) locs.push(...shipLocs(core, decoded, ship).filter(({ sea }) => within(sea, seaTileOf(here), radius)));
  const objects = named(core, p, locs);
  return at ? objects.filter((loc) => loc.x === at.x && loc.y === at.y) : objects;
}

/** `locs` as the client names them. */
function named(core, p, locs) {
  const { ObjectDefinition } = core;
  const vars = require("../navigation/Doors.PlayerSdk").clientVars(p, core.World, core.CacheDefinitions);
  const objects = [];
  for (const loc of locs) {
    if (loc.id < 0) continue;
    const definition = ObjectDefinition.forPlayer(loc.id, vars);
    const options = definition?.getInteractions()?.filter(Boolean);
    const name = definition?.getName?.();
    if (options?.length || loc.sent || (name && name !== "null")) {
      objects.push({
        id: loc.id, displayId: definition?.id ?? loc.id, name, options: options ?? [],
        type: loc.type, orientation: loc.face, x: loc.x, y: loc.y, z: loc.z,
        ...(loc.sea ? { sea: loc.sea } : {}),
      });
    }
  }
  return objects;
}

/**
 * The NPC type a client draws for a type id: a multi-NPC (one that changes form with a varbit or varp, as quest NPCs and pets do)
 * resolves from the variables the client was sent, as the client resolves it; null when the form shown is none.
 */
function npcDefinitionFor(core, typeId, vars) {
  const cached = core.CacheDefinitions?.getNpc?.(typeId);
  const transforms = cached?.transforms;
  if (!transforms?.length) return core.NpcDefinition.forId(typeId) ?? null;
  const sender = vars.getPacketSender();
  const index = cached.transformVarbit !== -1 ? sender.getVarbit(cached.transformVarbit)
    : cached.transformVarp !== -1 ? sender.getVarp(cached.transformVarp) : -1;
  const resolved = index >= 0 && index < transforms.length - 1 ? transforms[index] : transforms[transforms.length - 1];
  return resolved === -1 ? null : core.NpcDefinition.forId(resolved) ?? null;
}

function clientWorld(core, p, radius, { ships = false } = {}) {
  const { NpcDefinition } = core;
  const scene = clientScene(core, p);
  const here = scene.self;
  if (!here) return { npcs: [], objects: [], groundItems: [], players: [], here: null };
  // Aboard a boat two places are in view: the deck, and the sea around the boat.
  const from = here.aboard && here.boat ? [here, here.boat] : [here];
  const near = (at) => from.some((spot) => at.z === spot.z && Math.abs(at.x - spot.x) <= radius && Math.abs(at.y - spot.y) <= radius);
  // `interactingIndex` is the index alone; players and NPCs are numbered apart, so `interactingPlayer` says which it is.
  const facedIndex = (entry) => (entry.rawFaces < 0 ? -1 : entry.rawFaces & 0xffff);
  const facesPlayer = (entry) => entry.rawFaces >= PLAYER_INTERACTION_OFFSET;

  const vars = require("../navigation/Doors.PlayerSdk").clientVars(p, core.World, core.CacheDefinitions);
  // Whoever is on another ship's deck is where that ship lies.
  const decoded = ClientView.track(p, core.World).scene;
  const others = ships ? shipsAround(decoded, here, radius) : [];
  const seaUnder = (entry) => {
    const ship = others.length ? boatAt(decoded, entry.x, entry.y) : null;
    const sea = ship && others.includes(ship) ? deckTileToWorld(ship, entry.x, entry.y) : null;
    return sea && within(sea, seaTileOf(here), radius) ? { sea } : null;
  };
  const npcs = scene.npcs.filter((entry) => near(entry) || seaUnder(entry)).map((entry) => {
    const definition = npcDefinitionFor(core, entry.typeId, vars);
    const max = definition?.getHitpoints?.() || 1;
    return {
      index: entry.index, id: entry.typeId, shownId: definition?.getId?.() ?? entry.typeId, name: entry.name ?? definition?.getName?.(),
      // The client knows a full bar until it is hit; a bar shows a fraction of the cache's maximum, and is gone again a while after (`healthShown`).
      healthShown: !!entry.bar,
      hitpoints: entry.bar ? Math.round(healthRatio(entry) * max) : max, maxHitpoints: max, headIcon: entry.headIcon ?? -1,
      bars: entry.bars,
      combatLevel: definition?.getCombatLevel?.() ?? 0, size: Math.max(1, definition?.getSize?.() ?? 1), interactingIndex: facedIndex(entry), interactingPlayer: facesPlayer(entry),
      animation: entry.anim?.id ?? null, animationTick: entry.anim?.tick ?? null,
      graphics: entry.spots.map((spot) => ({ ...spot })),
      // The tile it was last turned to look at.
      facing: entry.faceTile && { ...entry.faceTile },
      chat: entry.chat?.text ?? null, chatTick: entry.chat?.tick ?? null,
      options: (definition?.getActions() ?? []).filter((action, slot) => action && Scene.opShown(entry.enabledOps, slot)), x: entry.x, y: entry.y, z: entry.z,
      ...seaUnder(entry),
    };
  });

  // What the client was sent (the ground-item frames, decoded into the mirror).
  const groundByKey = new Map();
  const root = here.aboard && here.boat ? { ...here.boat, z: 0 } : here;
  for (const stack of ClientView.groundItemsSeen(p, core.World)) {
    const at = { x: stack.x, y: stack.y, z: stack.level };
    const close = (center) => at.z === center.z && Math.abs(at.x - center.x) <= radius && Math.abs(at.y - center.y) <= radius;
    if (!close(root) && !(here.aboard && close(here))) continue;
    groundByKey.set(`${stack.itemId}@${at.x},${at.y},${at.z}`, {
      id: stack.itemId, name: core.ItemDefinition.forId(stack.itemId)?.getName?.(), amount: stack.quantity, ...at,
    });
  }

  // Other players in view: what the client draws (worn gear, skull, overhead prayer, who they face, a health bar while fighting).
  const players = scene.players.filter((entry) => entry !== here && near(entry)).map((entry) => ({
    index: entry.index, name: entry.name, username: entry.name, combatLevel: entry.combat, x: entry.x, y: entry.y, z: entry.z,
    equipment: entry.worn, skull: entry.skull, overheadPrayer: entry.prayerIcon, animation: entry.anim?.id ?? null,
    interactingIndex: facedIndex(entry), interactingPlayer: facesPlayer(entry), inCombat: !!entry.bar,
    graphics: entry.spots.map(({ id, tick }) => ({ id, tick })),
    ...(entry.bar ? { healthPercent: Math.round(100 * healthRatio(entry)) } : {}),
  }));
  const world = { npcs, groundItems: [...groundByKey.values()], players, here: { x: here.x, y: here.y, z: here.z } };
  // The map objects only when read, once: they cost a definition lookup for every loc on every tile in range, and getNearbyNpcs,
  // getNearbyPlayers and getGroundItems never read them.
  let objects = null;
  Object.defineProperty(world, "objects", {
    enumerable: true, configurable: true,
    get: () => (objects ??= sceneObjects(core, p, radius, null, ships)),
    set: (value) => { objects = value; },
  });
  return world;
}

module.exports = { clientWorld, sceneObjects, locsAround, tile, npcDefinitionFor };
