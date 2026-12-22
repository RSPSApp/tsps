"use strict";

/** The permanent-Deadman guarded zones (data/guarded-zones.json, the Wiki's town protection polygons), on plane 0. */
const { zones } = require("./data/guarded-zones.json");

/** Even-odd test of a tile in a polygon of corner tiles. */
function inside(polygon, x, y) {
  let hit = false;
  for (let i = 0, j = polygon.length - 1; i < polygon.length; j = i++) {
    const [xi, yi] = polygon[i];
    const [xj, yj] = polygon[j];
    if ((yi > y) !== (yj > y) && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) hit = !hit;
  }
  return hit;
}

/** The guarded zone holding the location, or null. */
function zoneAt(location) {
  if (!location || location.getZ() !== 0) return null;
  const x = location.getX();
  const y = location.getY();
  return zones.find((zone) => inside(zone.polygon, x, y)) ?? null;
}

module.exports = { zoneAt, inGuarded: (location) => zoneAt(location) !== null };
