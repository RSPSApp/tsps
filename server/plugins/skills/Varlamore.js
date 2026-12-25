"use strict";

/**
 * Varlamore, in tiles: the mainland, Aldarin and the Stranglewood, as the league areas map them (modes/data/league-areas.json
 * "varlamore", map squares x 17-28, y 44-52), and north of that the Custodia Mountains and the Stranglewood's end, up to the
 * bridge where the Border Guard stands (1270, 3442). Vatrachos Island, the next square to the east, is not part of it (Wiki).
 * The same tiles 6,400 up are what lies beneath it: Cam Torum, Neypotzli, the Ruins of Tapoyauik and Tonali Cavern.
 */
const AREAS = [
  { minX: 1088, maxX: 1855, minY: 2816, maxY: 3391 },
  { minX: 1088, maxX: 1471, minY: 3392, maxY: 3442 },
];
const UNDERGROUND = 6400;

function inVarlamore(location) {
  if (!location) return false;
  const x = location.getX(), y = location.getY();
  return AREAS.some(({ minX, maxX, minY, maxY }) => x >= minX && x <= maxX
    && ((y >= minY && y <= maxY) || (y - UNDERGROUND >= minY && y - UNDERGROUND <= maxY)));
}

module.exports = { inVarlamore };
