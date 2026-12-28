"use strict";

// Where a boss's minions may come up: a tile that is free is not always one a player can get to.

/** canMoveIsBlocked's directions for a straight step (true: the step can be taken). */
const STEPS = [[0, 1, 1], [-1, 0, 3], [1, 0, 4], [0, -1, 6]];

/**
 * The tiles that can be walked to from `start` without leaving those `within(x, y)` allows, `start` first. The void
 * behind a lair's walls and the niches in them are not blocked, but nobody could reach a minion there.
 */
function reachableTiles({ Location, RegionManager }, start, within, area = null) {
  const tiles = [start];
  const seen = new Set([`${start.getX()},${start.getY()}`]);
  for (const from of tiles) {
    for (const [dx, dy, direction] of STEPS) {
      const x = from.getX() + dx;
      const y = from.getY() + dy;
      if (seen.has(`${x},${y}`) || !within(x, y) || !RegionManager.canMoveIsBlocked(from, direction, area)) continue;
      seen.add(`${x},${y}`);
      tiles.push(new Location(x, y, start.getZ()));
    }
  }
  return tiles;
}

module.exports = { reachableTiles };
