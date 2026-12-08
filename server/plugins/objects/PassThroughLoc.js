"use strict";

/**
 * Draynor Manor's haunted doors, bookcases and the secret-room lever, driven by the live capture
 * `captures/draynor_manor.bin` (rev 243.1, transcript `captures/draynor_manor.txt`).
 *
 * The capture shows the server never moves the player through these locs: it swaps the locs,
 * plays the sounds and sends the messages, and the player's own click walk carries them through
 * (the client routes a door click to the far side). Our engine's route stops short, so callers use
 * `walk` to make the same few steps on the captured ticks; nothing here teleports (`moveTo`).
 *
 * Geometry, as captured:
 * - a wall loc's open leaf stands one tile past the edge it blocks; its rotation is
 *   (face + 1) & 3, except a mirrored double-door leaf (the front doors' left leaf is 0, right 2);
 * - the bookcases' two closed panels (155 at 3097,3358 and 156 at 3097,3359) slide OUTWARD to
 *   157 at 3097,3357 and 3097,3360, clearing the middle tiles;
 * - a persistent door keeps its open leaf until Close (the manor's panelled doors 11470/11471).
 */
const ObstacleRunner = require("../skills/agility/ObstacleRunner.Agility");

/** The tile past the edge a wall loc blocks, by face (0 west, 1 north, 2 east, 3 south). */
const PAST_EDGE = Object.freeze([[-1, 0], [0, 1], [1, 0], [0, -1]]);

/**
 * Replaces locs exactly as the capture shows. `remove` and `add` are
 * `[id, x, y, z, type, face]` rows. Returns the function that puts the removed locs back and
 * takes the added ones away.
 */
function swapLocs(core, remove, add) {
  const removed = [];
  for (const [id, x, y, z] of remove) {
    const object = core.MapObjects.get(id, new core.Location(x, y, z), null);
    if (!object) continue;
    core.ObjectManager.deregister(object, true);
    removed.push(object);
  }
  const added = [];
  for (const [id, x, y, z, type, face] of add) {
    const object = new core.GameObject(id, new core.Location(x, y, z), type, face, null);
    core.ObjectManager.register(object, true);
    added.push(object);
  }
  return () => {
    for (const object of added) core.ObjectManager.deregister(object, true);
    for (const object of removed) core.ObjectManager.register(object, true);
  };
}

/**
 * The far side of a wall loc's blocked edge: from the neighbour side the player crosses onto the
 * loc's own tile, from the loc's own side onto the neighbour. The captured backdoor player stops
 * on the doorway tile; the captured front-door player (two tiles out) reaches the leaf tile.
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

/**
 * A forced walk through `steps` (ObstacleRunner's vocabulary): one tile per tick, or two with
 * `tilesPerTick: 2` (the captured lever exit and door steps of two tiles).
 */
function walk(api, player, steps) {
  return ObstacleRunner.run({ player }, steps);
}

module.exports = {
  PAST_EDGE,
  swapLocs,
  wallDoorDestination,
  pastDoorwayDestination,
  walk,
};
