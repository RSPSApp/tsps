"use strict";

/**
 * Entrana's ground floor (https://oldschool.runescape.wiki/w/Entrana), where the monks refuse caskets,
 * lockboxes, supply crates and the like. Shared by every plugin that asks "is the player on Entrana?".
 * From the ferry's stern at its dock (y 3327) north: Kent's islet from Sea Slug lies just south, up to y 3324.
 */
const ENTRANA = Object.freeze({ minX: 2800, maxX: 2879, minY: 3326, maxY: 3391, z: 0 });

function onEntrana(player) {
  const at = player?.getLocation?.();
  return at != null && at.getZ() === ENTRANA.z && at.getX() >= ENTRANA.minX && at.getX() <= ENTRANA.maxX
    && at.getY() >= ENTRANA.minY && at.getY() <= ENTRANA.maxY;
}

/** The dungeon under it (its ladder lands at 2822,9774), reached only from the island. */
const DUNGEON = Object.freeze({ minX: 2816, maxX: 2879, minY: 9728, maxY: 9791 });

const inBox = (at, box) => at.getX() >= box.minX && at.getX() <= box.maxX && at.getY() >= box.minY && at.getY() <= box.maxY;

/** The island on any floor, the ferry's deck at its dock included; the dungeon under it is not. */
function onIsland(player) {
  const at = player?.getLocation?.();
  return at != null && inBox(at, ENTRANA);
}

/**
 * Players the monks' search has passed who are on their way: a boat, a balloon flight or a teleport that has not landed.
 * Each holds a function saying whether the trip is still going, so a trip that ends anywhere (landing, a refused or
 * interrupted sail, a death, a logout) lets go of the player on its own.
 */
const bound = new WeakMap();

/** The search has passed for `player`; the trip counts as the island until `stillGoing()` says it is over. */
function bindTrip(player, stillGoing) {
  if (player && typeof stillGoing === "function") bound.set(player, stillGoing);
}

function releaseTrip(player) {
  if (player) bound.delete(player);
}

function onTheWay(player) {
  const stillGoing = player ? bound.get(player) : null;
  if (!stillGoing) return false;
  if (stillGoing()) return true;
  bound.delete(player);
  return false;
}

/** Anywhere the monks' search covers: the island's every floor, the ship's deck at its dock, the dungeon, and the way there. */
function withinEntrana(player) {
  const at = player?.getLocation?.();
  return (at != null && (inBox(at, ENTRANA) || inBox(at, DUNGEON))) || onTheWay(player);
}

module.exports = { ENTRANA, onEntrana, onIsland, withinEntrana, bindTrip, releaseTrip };
