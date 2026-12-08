"use strict";

/**
 * Draynor Manor's haunted doors, bookcases and the secret-room lever open only for the player
 * crossing them: the closed loc makes way for its open leaf, inviswall 38848 holds the doorway,
 * the opener is walked through one tile per tick (collision bypassed, as a forced walk), and the
 * closed loc is back two ticks later. Nothing here teleports the player.
 *
 * Captured on the closet door (rsprox 106205 [12159]-[12160]: 38848 replaces door 131, open leaf
 * 11445 stands at the next tile east turned a quarter, sound 58, two ticks) and the secret-room
 * lever (106205 [12004]-[12008]: the player steps out under the lever at +2 and leaves through
 * the bookcase at +4 with sound 42). The bug reports of 5 December 2026 ask for the same
 * behaviour on the manor's other doors and bookcases, and complain that the old handlers moved
 * the player with `moveTo` on the click tick instead.
 *
 * The open leaf follows the cache: a wall loc's leaf stands one tile past the edge it blocks,
 * turned a quarter (face + 1), exactly where the capture shows 11445; scenery such as the
 * bookcases swaps on its own tile.
 */
const ObstacleRunner = require("../skills/agility/ObstacleRunner.Agility");

/** The actionless blocker the captured doors hold their doorway with (cache gameval `inviswall`). */
const OPEN_DOORWAY = "inviswall";

/** The blocker's loc id, from the cache; 38848 is the same loc when the cache names it. */
function doorwayId(core) {
  return core.CacheDefinitions.getLocId(OPEN_DOORWAY) ?? 38848;
}
/** The tile past the edge a wall loc blocks, by face (0 west, 1 north, 2 east, 3 south). */
const PAST_EDGE = Object.freeze([[-1, 0], [0, 1], [1, 0], [0, -1]]);

/** Open placements by doorway tile, so a second click walks through the same opening. */
const OPEN_PLACES = new Map();

function keyOf(location) {
  return `${location.getX()},${location.getY()},${location.getZ()}`;
}

/**
 * Where a player crossing `object` from `from` lands: the far side of the edge the loc blocks.
 * The doorway tile itself is held by the blocker while the loc is open, so the crossing always
 * ends one tile beyond it.
 */
function crossingDestination(object, from) {
  const at = object.getLocation();
  const [nx, ny] = PAST_EDGE[object.getFace() & 3];
  const side = (from.getX() - at.getX()) * nx + (from.getY() - at.getY()) * ny;
  return [at.getX() + (side > 0 ? -nx : nx), at.getY() + (side > 0 ? -ny : ny)];
}

/**
 * Shows `object`'s open leaf in place of the closed loc. A wall loc's leaf stands one tile past
 * the edge it blocks, turned a quarter, with the blocker on the doorway; `doorway: false` swaps
 * the scenery loc on its own tile (the bookcases). Returns the function that puts it back.
 */
function openPlace(core, object, openId, { doorway = true } = {}) {
  const at = object.getLocation().clone();
  const face = object.getFace() & 3;
  const closed = new core.GameObject(object.getId(), at.clone(), object.getType(), face, null);
  let blocker = null;
  let leaf;
  if (doorway) {
    blocker = new core.GameObject(doorwayId(core), at.clone(), 0, face, null);
    const [dx, dy] = PAST_EDGE[face];
    leaf = new core.GameObject(
      openId,
      new core.Location(at.getX() + dx, at.getY() + dy, at.getZ()),
      0,
      (face + 1) & 3,
      null
    );
    core.ObjectManager.replaceInPlace(closed, blocker);
    core.ObjectManager.register(leaf, true);
  } else {
    leaf = new core.GameObject(openId, at.clone(), object.getType(), face, null);
    core.ObjectManager.replaceInPlace(closed, leaf);
  }
  return () => {
    if (blocker) {
      core.ObjectManager.deregister(leaf, true);
      core.ObjectManager.replaceInPlace(blocker, closed);
    } else {
      core.ObjectManager.replaceInPlace(leaf, closed);
    }
  };
}

/**
 * Opens `object` for `ticks` and walks `player` through it. `destination` overrides where they
 * land (the lever's exit); otherwise the far side of the blocked edge is used. Returns true.
 */
function passThrough(api, { player, object, openId, doorway = true, ticks = 2, destination = null }) {
  const core = api.core;
  const key = keyOf(object.getLocation());
  if (!OPEN_PLACES.has(key)) {
    const close = openPlace(core, object, openId, { doorway });
    OPEN_PLACES.set(key, close);
    core.TaskManager.submit(new core.CountdownTask(null, ticks, () => {
      OPEN_PLACES.delete(key);
      close();
    }));
  }
  const path = destination ? [destination] : [crossingDestination(object, player.getLocation())];
  ObstacleRunner.run({ player }, [{ walk: path }]);
  return true;
}

/** A forced walk through `steps` (ObstacleRunner's vocabulary): the lever's two-step exit. */
function walk(api, player, steps) {
  return ObstacleRunner.run({ player }, steps);
}

module.exports = { crossingDestination, openPlace, passThrough, walk };
