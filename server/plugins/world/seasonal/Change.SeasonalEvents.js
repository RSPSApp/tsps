"use strict";

// What the seasonal scenes share when one is laid out or taken away: trying again when it could not be done yet, leaving
// a tile that something else has until it is clear, and giving a player whom the change closed in a tile to walk on.
//
// A scene's row is { x, y, z, shape, object, covers }: the object it places (null for one that only clears its tile) and
// which map objects there it stands in for. `placed` and `normal` (the map objects it hides) are kept here.
const RETRY_TICKS = 10; // ours, as Christmas 2026 waits for its boxes' tiles
const REACH = 5; // the largest event object is 5 tiles wide
const POCKET = 6; // the events leave pockets of up to 5 tiles, and something may land on the player beside one; the smallest room they close is 11
const STEPS = [[0, 1], [1, 0], [0, -1], [-1, 0]];
/** What waits (an event key, or a part of its scene) -> the task that tries it again. */
const waiting = new Map();
const PUT_BACK = "put-back";
/** Map objects a closed scene hid whose tile something else has: { object, repair }. */
const hiddenStill = [];
/**
 * Ground tiles that an event's opening or closing closes in, for a player who was away meanwhile: [x, y, toX, toY], the last
 * two the nearest tile they could have walked to before (tests/event-window-restores-world.test.cjs works them out).
 */
const closedInTiles = require("./data/closed-in-tiles.json");
const closedInKeys = new Set(closedInTiles.map(([x, y]) => `${x},${y}`));
let keeping = false;

/** The tiles a player can walk to within REACH, nearest first, stopping past `most`. */
function walkable(core, from, most = Infinity) {
  const x = from.getX(), y = from.getY(), z = from.getZ();
  const tiles = [[x, y]], seen = new Set([`${x},${y}`]);
  for (const [atX, atY] of tiles) {
    if (tiles.length > most) break;
    if (Math.max(Math.abs(atX - x), Math.abs(atY - y)) === REACH) continue;
    for (const [dx, dy] of STEPS) {
      const next = `${atX + dx},${atY + dy}`;
      if (seen.has(next) || !core.RegionManager.canMove(atX, atY, atX + dx, atY + dy, z, 1, 1, null)) continue;
      seen.add(next);
      tiles.push([atX + dx, atY + dy]);
    }
  }
  return tiles;
}
/**
 * Whether someone there has only a pocket to stand in. Not upstairs: the air outside counts as walkable there, so scenery
 * across a gap in the railing makes a room look closed.
 */
function closedIn(core, at) { return at.getZ() === 0 && walkable(core, at, POCKET).length <= POCKET; }
/** A tile to put a player on. */
function clear(core, at) { return !core.RegionManager.blocked(at, null) && !closedIn(core, at); }

/**
 * Runs `change`, then moves every player it closed in (a tree on their tile, a crate across their corner) to the nearest
 * tile they could have walked to before it. A player who was closed in already, or whom the change moved, stays. Within
 * another one it only runs `change`.
 */
function keepPlayersFree(api, change) {
  if (keeping) { change(); return; }
  const { core } = api, before = new Map(), around = new Map();
  for (const player of core.World.getPlayers()) {
    if (!player?.isRegistered?.() || player.getPrivateArea() || player.getLocation().getZ() !== 0) continue;
    const at = player.getLocation().clone(), key = `${at.getX()},${at.getY()},${at.getZ()}`;
    if (!around.has(key)) around.set(key, walkable(core, at));
    if (around.get(key).length > POCKET) before.set(player, { at, tiles: around.get(key) });
  }
  keeping = true;
  try { change(); } finally { keeping = false; }
  for (const [player, { at, tiles }] of before) {
    if (!player.isRegistered() || player.getPrivateArea() || !player.getLocation().equals(at) || !closedIn(core, at)) continue;
    const free = tiles.map(([x, y]) => new core.Location(x, y, 0)).find((tile) => clear(core, tile));
    if (free) player.moveTo(free);
  }
}
/** The tile beside `at` for someone who left it before an event closed it in; null when they can walk on from it. */
function freeTile({ core }, at) {
  if (at.getZ() !== 0) return null;
  const rows = closedInTiles.filter(([x, y]) => x === at.getX() && y === at.getY());
  if (!rows.length) return null;
  for (const dx of [-2 * REACH, 0, 2 * REACH]) for (const dy of [-2 * REACH, 0, 2 * REACH]) core.RegionManager.loadMapFiles(at.getX() + dx, at.getY() + dy, false);
  if (!closedIn(core, at)) return null;
  return rows.map(([, , x, y]) => new core.Location(x, y, 0)).find((tile) => clear(core, tile)) ?? null;
}
/**
 * "events:free-tile" { location, tile }, for whoever puts a player back where they were and leaves something there for them:
 * a tile to use instead goes into `tile`.
 */
function answerFreeTile(api, request) { request.tile = freeTile(api, request.location); }
/** A player who logged out on a tile that an event has closed in since then is put beside it. */
function freeAtLogin(api, { player }) {
  const free = player.getPrivateArea() ? null : freeTile(api, player.getLocation());
  if (free) player.moveTo(free);
}
/** The same for a player put back on such a tile without asking. A tick later, when a private area they came from has let them go. */
function freeOnReturn(api, { player, location }) {
  if (location.getZ() !== 0 || !closedInKeys.has(`${location.getX()},${location.getY()}`)) return;
  const { CountdownTask, TaskManager } = api.core;
  TaskManager.submit(new CountdownTask(player, 1, () => { if (player.isRegistered()) freeAtLogin(api, { player }); }));
}
/** Whether the latest load of its square still had a hidden map object; if not (the square has another map now), it is let go. */
function stillHidden(core, object) {
  const at = object.getLocation(), removed = core.World.getRemovedObjects();
  if (core.RegionManager.wasRemovedOnLoad(object.getId(), object.getType(), object.getFace(), at.getX(), at.getY(), at.getZ())) return true;
  const index = removed.findIndex((other) => !other.getPrivateArea() && !other.getOwner() && other.getId() === object.getId()
    && other.getType() === object.getType() && other.getFace() === object.getFace() && other.getLocation().equals(at));
  if (index >= 0) removed.splice(index, 1);
  return false;
}
/**
 * After a scene's square was loaded again: hides the map objects that now stand where `covers` says, and answers all the ones
 * the scene hides there. Another event may have given the square a different map, so an object it hid before and the loaded
 * map no longer has (`hidden`) is let go: it must not come back at the close, nor stay hidden for good.
 */
function hideAgain(core, { x, y, z }, hidden, covers) {
  const { MapObjects, ObjectManager } = core;
  const kept = hidden.filter((object) => stillHidden(core, object));
  const standing = [...(MapObjects.mapObjects.get(MapObjects.getHash(x, y, z)) ?? [])]
    .filter((object) => object.isMapOriginal() && !object.getPrivateArea() && !object.getOwner() && covers(object));
  for (const object of standing) ObjectManager.deregister(object, true);
  return [...kept, ...standing];
}

function stopWaiting(key) {
  waiting.get(key)?.stop();
  waiting.delete(key);
}
/** Tries `attempt` every RETRY_TICKS until it answers true or `stopWaiting(key)`. */
function tryAgain(api, key, attempt) {
  stopWaiting(key);
  const { Task, TaskManager } = api.core;
  const task = new (class RetrySeasonalScene extends Task {
    constructor() { super(RETRY_TICKS, `seasonal-scene:${key}`, false); }
    execute() {
      if (!attempt()) return;
      this.stop();
      if (waiting.get(key) === this) waiting.delete(key);
    }
  })();
  waiting.set(key, task);
  TaskManager.submit(task);
}

/**
 * Runs `attempt`, which opens or closes the scene of `key` and answers { handled, error }, and tries again while it can't be
 * done. Each new reason is logged once under `label`. A later change of the same event replaces it; the server's own
 * shutdown is tried once.
 */
function change(api, { key, shutdown }, label, attempt) {
  stopWaiting(key);
  let reason = null;
  const tried = () => {
    const { handled, error } = attempt();
    if (!handled && error !== reason) api.log(`${label}: ${error}`);
    reason = error;
    return handled;
  };
  if (!tried() && !shutdown) tryAgain(api, key, tried);
}

function onTile(object, row) {
  const at = object.getLocation();
  return !object.getPrivateArea() && !object.getOwner() && object.getType() === row.shape
    && at.getX() === row.x && at.getY() === row.y && at.getZ() === row.z;
}
/** A map object, or one put back in its place (a door closed again). */
function isNative(object) { return object.isMapOriginal() || object.isBaseMap(); }
function standing(core, row) {
  return [...new Set([...(core.MapObjects.mapObjects.get(core.MapObjects.getHash(row.x, row.y, row.z)) ?? []),
    ...core.ObjectManager.objectsAt(new core.Location(row.x, row.y, row.z))])].filter((object) => onTile(object, row));
}
/**
 * Whether anything but the map's own object stands on the row's tile. A player's fire burns out for it; whatever else is
 * there (a cannon, a trap, another event's scenery) stays, as its owner would lose it.
 */
function occupied(api, row) {
  for (const object of standing(api.core, row)) if (!isNative(object)) api.emitCustomEvent("firemaking:burn-out", { object });
  return standing(api.core, row).some((object) => !isNative(object));
}
/** Whether the row has to wait: its tile is occupied, or someone else hid the map object there (a felled tree). */
function taken(api, row) {
  return occupied(api, row) || api.core.World.getRemovedObjects().some((object) => onTile(object, row));
}
/** The map objects the row stands in for, as they are now. */
function covered(core, row) { return standing(core, row).filter((object) => isNative(object) && row.covers(object)); }

/** Places every row whose tile is clear; true once none waits. */
function fillIn(api, rows, repair) {
  const { ObjectManager } = api.core;
  const placed = rows.filter((row) => !row.placed && !taken(api, row));
  if (placed.length) keepPlayersFree(api, () => {
    for (const row of placed) {
      row.normal = covered(api.core, row);
      for (const object of row.normal) ObjectManager.deregister(object, true);
      if (row.object) ObjectManager.register(row.object, true);
      row.placed = true;
    }
    // Placing only adds clipping; hiding a map object may clear a neighbour's.
    repair(placed.filter((row) => row.normal.length));
  });
  return rows.every((row) => row.placed);
}
/** Lays a scene out. A tile that is taken stays as it is, and is filled in once it is clear. `repair(rows)` mends the clipping. */
function layOut(api, key, label, rows, repair) {
  putBack(api);
  for (const row of rows) Object.assign(row, { placed: false, normal: [] });
  if (fillIn(api, rows, repair)) return;
  api.log(`${label}: ${rows.filter((row) => !row.placed).length} objects wait for their tile to clear`);
  tryAgain(api, `${key}:tiles`, () => fillIn(api, rows, repair));
}

function putBack(api) {
  const { MapObjects, ObjectManager } = api.core;
  for (const entry of hiddenStill.splice(0)) {
    const { object, repair } = entry, at = object.getLocation();
    if (MapObjects.get(object.getId(), at, null) === object) continue;
    const row = { x: at.getX(), y: at.getY(), z: at.getZ(), shape: object.getType() };
    if (occupied(api, row)) { hiddenStill.push(entry); continue; }
    keepPlayersFree(api, () => {
      ObjectManager.register(object, true);
      repair([{ ...row, object: null, normal: [object] }]);
    });
  }
  return !hiddenStill.length;
}
/** A square loaded again with another map: what that no longer has is not put back into it. */
function regionLoaded(api, { regionId }) {
  for (const entry of hiddenStill.splice(0)) {
    const at = entry.object.getLocation();
    if (api.core.RegionManager.regionIdForTile(at.getX(), at.getY()) !== regionId || stillHidden(api.core, entry.object)) hiddenStill.push(entry);
  }
}
/** Takes a scene away and puts the map objects back, each once its tile is clear. */
function takeAway(api, key, rows, repair) {
  const { ObjectManager, World } = api.core;
  stopWaiting(`${key}:tiles`);
  const placed = rows.filter((row) => row.placed);
  keepPlayersFree(api, () => {
    for (const { object } of placed) if (object && World.getObjects().includes(object)) ObjectManager.deregister(object, true);
    for (const { normal } of placed) for (const object of normal) hiddenStill.push({ object, repair });
    if (!putBack(api) && !waiting.has(PUT_BACK)) tryAgain(api, PUT_BACK, () => putBack(api));
    repair(placed);
  });
}

/** After a scene's square was loaded again: puts its rows there back over the map's objects. */
function replay(api, rows, regionId, repair) {
  const { core } = api, { ObjectManager, RegionManager, World } = core;
  const here = rows.filter((row) => RegionManager.regionIdForTile(row.x, row.y) === regionId);
  const placed = here.filter((row) => row.placed);
  for (const row of placed) {
    row.normal = hideAgain(core, row, row.normal, (object) => onTile(object, row) && row.covers(object));
    // Again even while it stands: taking the map's object out of the tile takes ours out of the map as well.
    if (row.object && (World.getObjects().includes(row.object) || !occupied(api, row))) ObjectManager.register(row.object, true);
  }
  repair(placed);
  fillIn(api, here, repair);
}

module.exports = { answerFreeTile, change, covered, freeAtLogin, freeOnReturn, keepPlayersFree, layOut, occupied, regionLoaded, replay, stopWaiting, takeAway, taken, tryAgain };
