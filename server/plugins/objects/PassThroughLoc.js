"use strict";

/**
 * Draynor Manor's haunted doors, bookcases, basement gates and the secret-room lever, driven by
 * the live capture `captures/draynor_manor.bin` (rev 243.1, transcript
 * `captures/draynor_manor.txt`).
 *
 * The capture shows the server never teleports the player through these locs: it swaps the locs,
 * plays the sounds and sends the messages, and the player's own walk carries them through. Our
 * route finder stops short, so `walk` makes the same few steps; it uses the movement queue (the
 * client sees ordinary walking), ignores collision only for the doorway tiles, and holds the
 * player to walking (`setWalkOnly`) so running cannot outpace a gate that has not opened yet.
 *
 * Geometry, as captured:
 * - a wall loc's open leaf stands one tile past the edge it blocks; its rotation is
 *   (face + 1) & 3, except a mirrored double-door leaf (the front doors' left leaf is 0, right 2);
 * - the bookcases' two closed panels (155 at 3097,3358 and 156 at 3097,3359) slide OUTWARD to
 *   157 at 3097,3357 and 3097,3360, clearing the middle tiles;
 * - the basement prison gates (137-145) swap to `inactiveprisondoor_l` 1553 for two ticks.
 */
const IGNORE_CLIPPING_FLAG = "movement:ignore-clipping";
/** The player's own run setting stays; every step of the crossing is a walk. */
const WALK_ONLY_SOURCE = "draynor-manor:crossing";

/** Walks in progress, so a second call or a logout can release the flags. */
const WALKS = new WeakMap();

/**
 * Open loc states shared by every actor holding them. Two players can open the same bookcases or
 * gate before either restores: the locs stay open until the last holder releases them, and only
 * that release puts the map locs back. Keyed by the exact rows swapped.
 */
const OPEN_STATES = new Map();

/** The tile past the edge a wall loc blocks, by face (0 west, 1 north, 2 east, 3 south). */
const PAST_EDGE = Object.freeze([[-1, 0], [0, 1], [1, 0], [0, -1]]);

function stateKey(remove, add) {
  return JSON.stringify([remove, add]);
}

/**
 * Replaces locs exactly as the capture shows. `remove` and `add` are
 * `[id, x, y, z, type, face]` rows (only the first four are read for removals).
 * Returns the function that releases this opening; the removed locs go back when the last
 * holder releases it.
 */
function swapLocs(core, remove, add) {
  const key = stateKey(remove, add);
  let state = OPEN_STATES.get(key);
  if (!state) {
    const removed = [];
    for (const [id, x, y, z] of remove) {
      const object = core.MapObjects.get(id, new core.Location(x, y, z), null);
      if (!object) continue;
      core.ObjectManager.deregister(object, true);
      removed.push(object);
    }
    const added = [];
    for (const [id, x, y, z, type, face] of add) {
      const existing = core.MapObjects.get(id, new core.Location(x, y, z), null);
      if (existing && existing.getType() === type && existing.getFace() === face) continue;
      const object = new core.GameObject(id, new core.Location(x, y, z), type, face, null);
      core.ObjectManager.register(object, true);
      added.push(object);
    }
    state = { core, removed, added, holders: 0 };
    OPEN_STATES.set(key, state);
  }
  state.holders++;
  let released = false;
  return () => {
    if (released) return;
    released = true;
    state.holders--;
    if (state.holders > 0) return;
    OPEN_STATES.delete(key);
    for (const object of state.added) state.core.ObjectManager.deregister(object, true);
    for (const object of state.removed) {
      const at = object.getLocation();
      if (state.core.MapObjects.get(object.getId(), at, object.getPrivateArea?.() ?? null)) continue;
      state.core.ObjectManager.register(object, true);
    }
  };
}

/**
 * The far side of a wall loc's blocked edge: onto the loc's own tile from the neighbour side,
 * onto the neighbour from the loc's own side. The captured backdoor player stops on the doorway
 * tile; the captured front-door player (two tiles out) reaches the leaf tile.
 */
function wallDoorDestination(object, from) {
  const at = object.getLocation();
  const [nx, ny] = PAST_EDGE[object.getFace() & 3];
  const side = (from.getX() - at.getX()) * nx + (from.getY() - at.getY()) * ny;
  return side > 0 ? [at.getX(), at.getY()] : [at.getX() + nx, at.getY() + ny];
}

/** The tile past the blocked edge, past the doorway: the closet door has a blocker on its tile. */
function pastDoorwayDestination(object, from) {
  const at = object.getLocation();
  const [nx, ny] = PAST_EDGE[object.getFace() & 3];
  const side = (from.getX() - at.getX()) * nx + (from.getY() - at.getY()) * ny;
  return [at.getX() + (side > 0 ? -nx : nx), at.getY() + (side > 0 ? -ny : ny)];
}

/** Ends the player's crossing walk, releasing the walk-only and clipping flags it added. */
function endWalk(player, token = null) {
  const state = WALKS.get(player);
  if (!state || (token && state.token !== token)) return;
  WALKS.delete(player);
  state.task?.stop();
  state.stepTask?.stop();
  player.setWalkOnly?.(WALK_ONLY_SOURCE, false);
  if (!state.previousClipping) player.removeFlag?.(IGNORE_CLIPPING_FLAG);
}

/**
 * True when the queue no longer ends at the crossing's last tile: a walk click, another
 * interaction or a teleport replaced the route, so the borrowed clipping must end now, before
 * that route's first movement tick. The no-route case is only a replacement while the crossing
 * has not arrived yet; the caller checks arrival first.
 */
function routeReplaced(queue, last, z) {
  const destination = queue.getDestination?.() ?? null;
  if (!destination) return true;
  return destination.getX() !== last[0] || destination.getY() !== last[1]
    || destination.getZ() !== (last[2] ?? z);
}

/**
 * Walks the player through `tiles` (`[x, y]`, or `[x, y, z]`) one tile per tick: the movement
 * queue's own path, with clipping ignored for the blocked doorway and every step held to a walk.
 * `onStep(location)` runs after each movement tick, so a caller can react on the tick the player
 * actually stands on a tile (the basement gate opens on that step, not a fixed offset from the
 * click). `onArrive` runs once the last tile is reached; a refused or interrupted walk never
 * calls either. A walk click, interaction or teleport that replaces the route ends the crossing
 * on the next task tick, before that route moves, and gives the clipping back.
 */
function walk(api, player, tiles, { onArrive = null, onStep = null } = {}) {
  if (!tiles.length) return null;
  const core = api.core;
  endWalk(player);
  const queue = player.getMovementQueue();
  const token = {};
  const previousClipping = player.hasFlag?.(IGNORE_CLIPPING_FLAG) === true;
  const teleportSerial = player.getTeleportSerial?.();
  player.setWalkOnly?.(WALK_ONLY_SOURCE, true);
  if (!previousClipping) player.setFlag?.(IGNORE_CLIPPING_FLAG, true);
  queue.reset();
  const z = player.getLocation().getZ();
  for (const [x, y, tileZ] of tiles) queue.addSteps(new core.Location(x, y, tileZ ?? z));
  const task = new core.Task(1, false);
  const stepTask = onStep
    ? new core.Task(1, player.getIndex?.() ?? core.Task.DEFAULT_KEY)
    : null;
  WALKS.set(player, { token, previousClipping, task, stepTask, onArrive, teleportSerial });
  if (stepTask) {
    stepTask.type = core.TaskType.WALK_TO;
    stepTask.execute = () => {
      if (WALKS.get(player)?.token !== token) { stepTask.stop(); return; }
      if (player.isRegistered?.() && player.getHitpoints?.() > 0) onStep(player.getLocation());
    };
  }
  let ticks = tiles.length + 2;
  const last = tiles[tiles.length - 1];
  task.execute = () => {
    if (WALKS.get(player)?.token !== token) { task.stop(); return; }
    const at = player.getLocation();
    const arrived = at.getX() === last[0] && at.getY() === last[1] && at.getZ() === (last[2] ?? z);
    if (!player.isRegistered?.() || player.getHitpoints?.() <= 0 || arrived || --ticks <= 0
        || teleportSerial !== player.getTeleportSerial?.()
        || (!arrived && routeReplaced(queue, last, z))) {
      const callback = WALKS.get(player)?.onArrive;
      endWalk(player, token);
      if (arrived) callback?.();
    }
  };
  core.TaskManager.submit(task);
  if (stepTask) core.TaskManager.submit(stepTask);
  return task;
}

module.exports = {
  PAST_EDGE,
  swapLocs,
  wallDoorDestination,
  pastDoorwayDestination,
  walk,
  endWalk,
};
