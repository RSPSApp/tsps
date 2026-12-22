"use strict";

/**
 * Entrana's ground floor (https://oldschool.runescape.wiki/w/Entrana), where the monks refuse caskets,
 * lockboxes, supply crates and the like. Shared by every plugin that asks "is the player on Entrana?".
 */
const ENTRANA = Object.freeze({ minX: 2800, maxX: 2879, minY: 3320, maxY: 3391, z: 0 });

function onEntrana(player) {
  const at = player?.getLocation?.();
  return at != null && at.getZ() === ENTRANA.z && at.getX() >= ENTRANA.minX && at.getX() <= ENTRANA.maxX
    && at.getY() >= ENTRANA.minY && at.getY() <= ENTRANA.maxY;
}

/** The dungeon under it (its ladder lands at 2822,9774), reached only from the island. */
const DUNGEON = Object.freeze({ minX: 2816, maxX: 2879, minY: 9728, maxY: 9791 });

const inBox = (at, box) => at.getX() >= box.minX && at.getX() <= box.maxX && at.getY() >= box.minY && at.getY() <= box.maxY;

/** Anywhere the monks' search covers: the island's every floor, the ship's deck at its dock, and the dungeon. */
function withinEntrana(player) {
  const at = player?.getLocation?.();
  return at != null && (inBox(at, ENTRANA) || inBox(at, DUNGEON));
}

module.exports = { ENTRANA, onEntrana, withinEntrana };
