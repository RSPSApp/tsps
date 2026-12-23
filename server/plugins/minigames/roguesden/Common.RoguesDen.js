"use strict";

/**
 * Rogues' Den: what every unit shares - the plugin api, the cache's own object placements, the
 * tile indexes built from them, and the small helpers (levels, messages, items, timing).
 *
 * The maze is the real Burthorpe map (region 11854-11855/12110-12111, plane 1); nothing here
 * re-places terrain or walls. The traps, blades, ledges, doors and safes are read from
 * MapObjects once, so their ids and tiles are the cache's, not a hand-written list.
 */
const fs = require("fs");
const path = require("path");

const DATA = JSON.parse(fs.readFileSync(path.join(__dirname, "..", "data", "rogues-den.json"), "utf8"));

/**
 * Rotation -> the way an obstacle faces out of its wall, and the side of its tile a wall loc stands
 * on: 0 west, 1 north, 2 east, 3 south (the crushers at 5087 r1 and 5089 r3 face each other).
 */
const FACING = [[-1, 0], [0, 1], [1, 0], [0, -1]];
/** Collision bits that keep a player off a tile: loc, floor decoration, floor. Wall edges do not. */
const BLOCKED = 0x100 | 0x40000 | 0x200000;

let api = null;
let core = null;
let scanned = false;

const ids = DATA.ids.objects;
const itemIds = DATA.ids.items;
const npcIds = DATA.ids.npcs;

const objectsById = new Map();
const objectsByTile = new Map();
/** Tile -> the trap that fires there: { object, id, wall, tiles }. */
const floorTraps = new Map();
const wallTraps = new Map();
const spinningTiles = new Set();
/** Tile -> the pendulum or blade that carries a player standing there across. */
const crossings = new Map();
const ledges = new Map();
const grills = new Map();
const passageways = new Map();
const doors = new Map();
const mazeSafes = [];
const lobbySafes = [];
const chests = [];

function init(pluginApi) {
  api = pluginApi;
  core = pluginApi.core;
}

const tileKey = (x, y, z) => `${x},${y},${z}`;
const keyOf = (location) => tileKey(location.getX(), location.getY(), location.getZ());

function walkable(x, y, z) {
  const region = core.RegionManager.getRegion(x, y);
  return region != null && region.getClip(x, y, z) === 0;
}

/** A tile a player can stand on, whatever wall edges it has. */
function standable(x, y, z) {
  const region = core.RegionManager.getRegion(x, y);
  return region != null && (region.getClip(x, y, z) & BLOCKED) === 0;
}

function inBounds(location) {
  const b = DATA.bounds.maze;
  return location.getZ() === b.z
    && location.getX() >= b.minX && location.getX() <= b.maxX
    && location.getY() >= b.minY && location.getY() <= b.maxY;
}

function inMaze(location) {
  // The doorway stands on the lobby tile y=4991; y=4992 is the first maze tile.
  return inBounds(location) && location.getY() >= 4992;
}

function inLobby(location) {
  const b = DATA.bounds.lobby;
  return location.getZ() === b.z
    && location.getX() >= b.minX && location.getX() <= b.maxX
    && location.getY() >= b.minY && location.getY() <= b.maxY;
}

function inSafeRoom(location) {
  const [minX, maxX, minY, maxY, z] = DATA.lobby.safeRoom;
  return location.getZ() === z
    && location.getX() >= minX && location.getX() <= maxX
    && location.getY() >= minY && location.getY() <= maxY;
}

/**
 * Experience per drained level, in tenths, for leaving the maze at `location`. Recorded (the
 * user's recordings, docs/rogues-den.md): 0.3 at the first floor traps, 1.8 in the gas corridor,
 * 11 in the last guards' rooms and 12 at the safes.
 * Ours: where one rate gives way to the next; each area pays the last recorded rate before it.
 */
function experienceTenths(location) {
  if (inSafeRoom(location)) return DATA.xp.safeTenths;
  const [x, y] = [location.getX(), location.getY()];
  const zone = DATA.xp.zones.find(({ areas }) => areas.some(([minX, maxX, minY, maxY]) => (
    x >= minX && x <= maxX && y >= minY && y <= maxY)));
  return zone?.tenths ?? DATA.xp.defaultTenths;
}

function footprint(object, definition) {
  const sizeX = definition?.sizeX ?? object.getDefinition?.()?.getSizeX?.() ?? 1;
  const sizeY = definition?.sizeY ?? object.getDefinition?.()?.getSizeY?.() ?? 1;
  const face = object.getFace() & 3;
  const width = face % 2 === 0 ? sizeX : sizeY;
  const height = face % 2 === 0 ? sizeY : sizeX;
  const at = object.getLocation();
  const tiles = [];
  for (let dx = 0; dx < width; dx++) {
    for (let dy = 0; dy < height; dy++) {
      tiles.push([at.getX() + dx, at.getY() + dy, at.getZ()]);
    }
  }
  return tiles;
}

/** A crusher or gas vent fires on the corridor tiles under it, a spike in front of its wall. */
function addWallTrap(object, id) {
  const [dx, dy] = FACING[object.getFace() & 3];
  let tiles = footprint(object, core.CacheDefinitions.getObject(id));
  if (id === ids.wallSpikes) tiles = tiles.map(([x, y, z]) => [x + dx, y + dy, z]);
  tiles = tiles.filter((tile) => standable(...tile));
  const trap = { object, id, wall: true, tiles };
  for (const tile of tiles) wallTraps.set(tileKey(...tile), trap);
}

/**
 * Pendulums and blades have a wall across their middle (the cache's own collision), so a player
 * stops on the near side and is carried to the far one: east-west at rotation 1/3, else north-south.
 */
function addCrossing(object, id) {
  const tiles = footprint(object, core.CacheDefinitions.getObject(id));
  const axis = (object.getFace() & 1) === 1 ? 0 : 1;
  const along = tiles.map((tile) => tile[axis]);
  const crossing = { object, id, axis, min: Math.min(...along), max: Math.max(...along) };
  for (const tile of tiles) if (standable(...tile)) crossings.set(tileKey(...tile), crossing);
}

/** The trap a Search was clicked on (the packet can carry another instance of the same loc). */
function trapFor(object) {
  const at = keyOf(object.getLocation());
  const floor = floorTraps.get(at);
  if (floor) return floor;
  for (const trap of wallTraps.values()) {
    if (trap.id === object.getId() && keyOf(trap.object.getLocation()) === at
      && trap.object.getFace() === object.getFace()) return trap;
  }
  return null;
}

/** The armed-by-nature trap at a tile, floor or wall; a pitfall (7250) never fires (Wiki). */
function trapAt(key) {
  const trap = floorTraps.get(key) ?? wallTraps.get(key);
  return !trap || trap.temporary || trap.id === ids.floorTrapdoor ? null : trap;
}

function addLedge(object, id) {
  const key = tileKey(object.getLocation().getX(), object.getLocation().getY(), object.getLocation().getZ());
  if (ledges.has(key)) return;
  ledges.set(key, { object, id, group: null });
}

/** Groups touching ledges facing the same way into one line: two run side by side over each pit. */
function groupLedges() {
  const seen = new Set();
  for (const [key, entry] of ledges) {
    if (seen.has(key)) continue;
    const group = [];
    const queue = [key];
    seen.add(key);
    while (queue.length) {
      const current = queue.pop();
      const item = ledges.get(current);
      if (!item) continue;
      group.push(item);
      const at = item.object.getLocation();
      for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
        const nextKey = tileKey(at.getX() + dx, at.getY() + dy, at.getZ());
        const next = ledges.get(nextKey);
        if (!seen.has(nextKey) && next?.id === item.id && next.object.getFace() === item.object.getFace()) {
          seen.add(nextKey);
          queue.push(nextKey);
        }
      }
    }
    const xs = group.map((entry) => entry.object.getLocation().getX());
    const ys = group.map((entry) => entry.object.getLocation().getY());
    const horizontal = Math.max(...xs) - Math.min(...xs) >= Math.max(...ys) - Math.min(...ys);
    const info = {
      horizontal,
      minX: Math.min(...xs), maxX: Math.max(...xs),
      minY: Math.min(...ys), maxY: Math.max(...ys),
      z: group[0].object.getLocation().getZ(),
      length: group.length,
      face: group[0].object.getFace() & 3,
    };
    for (const entry of group) entry.group = info;
  }
}

/** Loads the maze's regions and indexes the cache's placements once. */
function scan() {
  if (scanned) return;
  const { RegionManager, MapObjects } = core;
  for (let x = DATA.bounds.maze.minX; x <= DATA.bounds.maze.maxX; x += 64) {
    for (let y = DATA.bounds.lobby.minY; y <= DATA.bounds.maze.maxY; y += 64) {
      RegionManager.loadMapFiles(x, y);
    }
  }
  for (const { minX, minY, maxX, maxY, z } of [DATA.bounds.maze, DATA.bounds.lobby]) {
    for (const object of MapObjects.mapObjects.inArea(minX, minY, maxX, maxY, z)) {
      const location = object.getLocation();
      const id = object.getId();
      if (!objectsById.has(id)) objectsById.set(id, []);
      objectsById.get(id).push(object);
      const key = keyOf(location);
      if (!objectsByTile.has(key)) objectsByTile.set(key, []);
      objectsByTile.get(key).push(object);

      switch (id) {
        case ids.floorSpikes:
        case ids.floorSpring:
        case ids.floorExplosive:
        case ids.floorTrapdoor:
          for (const [x, y, z] of footprint(object, core.CacheDefinitions.getObject(id))) {
            floorTraps.set(tileKey(x, y, z), { object, id, wall: false, tiles: [[x, y, z]] });
          }
          break;
        case ids.wallSpikes:
        case ids.wallGas:
        case ids.wallCrusher:
          addWallTrap(object, id);
          break;
        case ids.spinningBlades:
          for (const [x, y, z] of footprint(object, core.CacheDefinitions.getObject(id))) spinningTiles.add(tileKey(x, y, z));
          break;
        case ids.pendulum:
        case ids.floorBlade:
        case ids.wallBlade:
        case ids.wallSaw:
          addCrossing(object, id);
          break;
        case ids.ledgeBalance:
        case ids.ledgeHandholds:
          addLedge(object, id);
          break;
        case ids.grill:
          grills.set(key, object);
          break;
        case ids.passagewayA:
        case ids.passagewayB:
          passageways.set(key, object);
          break;
        case ids.mazeDoor:
        case ids.gearDoor:
        case ids.mosaicDoor:
        case ids.shortcutDoor:
          doors.set(key, object);
          break;
        case ids.mazeSafe:
          mazeSafes.push(object);
          break;
        case ids.lobbySafe:
          lobbySafes.push(object);
          break;
        case ids.chest:
          chests.push(object);
          break;
        default:
          break;
      }
    }
  }
  groupLedges();
  scanned = true;
}

function level(player, skill) {
  return player.getSkillManager().getCurrentLevel(core.Skill[skill]);
}

function maxLevel(player, skill) {
  return player.getSkillManager().getMaxLevel(core.Skill[skill]);
}

function setLevel(player, skill, value) {
  player.getSkillManager().setCurrentLevel(core.Skill[skill], Math.max(0, value), true);
}

function message(name, values = {}) {
  return String(DATA.messages[name] ?? "").replace(/\{(\w+)\}/g, (_, field) => String(values[field] ?? ""));
}

function spam(player, text) {
  player.getPacketSender().sendTypedMessage(core.ChatType.SPAM, text);
}

function showTo(at, send) {
  core.World.forEachNetworkPlayer((viewer) => {
    if (viewer.getPrivateArea() == null && viewer.getLocation().isViewableFrom(at)) send(viewer.getPacketSender());
  });
}

/**
 * Draws loc `id` at `at` for everyone nearby for `ticks`, then `original` again (nothing when it is
 * null). Only the picture changes: the grills, safes and spikes behave the same throughout.
 */
function showBriefly(original, id, at, type, face, ticks) {
  const shown = new core.GameObject(id, at.clone(), type, face, null);
  showTo(at, (sender) => sender.sendObject(shown));
  core.TaskManager.submit(new (class extends core.Task {
    constructor() { super(ticks); }
    execute() {
      this.stop();
      showTo(at, (sender) => (original ? sender.sendObject(original) : sender.sendObjectRemoval(shown)));
    }
  })());
  return shown;
}

function hasItem(player, id) {
  return player.getInventory().contains(id);
}

function freeSlots(player) {
  return player.getInventory().getFreeSlots();
}

/** Adds `id`; returns false when it does not fit (stackables only need an existing stack). */
function give(player, id, amount = 1) {
  const definition = core.ItemDefinition.forId(id);
  const stackable = definition?.isStackable?.() ?? false;
  if (!stackable && freeSlots(player) < amount) return false;
  if (stackable && freeSlots(player) <= 0 && !hasItem(player, id)) return false;
  player.getInventory().adds(id, amount);
  return true;
}

function take(player, id, amount = 1) {
  player.getInventory().delete(id, amount);
}

function randomInt(min, max) {
  return min + Math.floor(Math.random() * (max - min + 1));
}

function weighted(entries) {
  const total = entries.reduce((sum, entry) => sum + entry.weight, 0);
  let roll = Math.random() * total;
  for (const entry of entries) {
    roll -= entry.weight;
    if (roll < 0) return entry;
  }
  return entries[entries.length - 1];
}

module.exports = {
  DATA, FACING, init, scan,
  ids, itemIds, npcIds,
  objectsById, objectsByTile, floorTraps, wallTraps, spinningTiles, crossings,
  ledges, grills, passageways, doors,
  mazeSafes, lobbySafes, chests,
  tileKey, keyOf, walkable, standable, inBounds, inMaze, inLobby, inSafeRoom, experienceTenths,
  footprint, trapFor, trapAt, spam, showBriefly,
  level, maxLevel, setLevel, message, hasItem, freeSlots, give, take, randomInt, weighted,
  api: () => api,
  core: () => core,
};
