"use strict";

// Where the sea hazards are (data/sea-hazards.json). The cache has no areas for them, only their
// scenery, so each is a polygon around its scenery, fitted to where recorded boats were hurt and
// where they weren't (docs/sailing.md, Sea hazards).
const DATA = require("../data/sea-hazards.json");

function boundsOf(points) {
  const xs = points.map(([x]) => x);
  const ys = points.map(([, y]) => y);
  return { minX: Math.min(...xs), maxX: Math.max(...xs), minY: Math.min(...ys), maxY: Math.max(...ys) };
}

/** Every area: { hazard, points, bounds } and what its data adds (a jagged reef's `damage`). */
const AREAS = Object.entries(DATA).filter(([, areas]) => Array.isArray(areas)).flatMap(([hazard, areas]) =>
  areas.map((area) => ({ ...area, hazard, bounds: boundsOf(area.points) })));

/** Whether a point is in a polygon: how many of its edges a line east of the point crosses. */
function inPolygon(points, x, y) {
  let inside = false;
  for (let i = 0, j = points.length - 1; i < points.length; j = i++) {
    const [x1, y1] = points[i];
    const [x2, y2] = points[j];
    if ((y1 > y) !== (y2 > y) && x < ((x2 - x1) * (y - y1)) / (y2 - y1) + x1) inside = !inside;
  }
  return inside;
}

/** The hazard area at a point of the sea (world tiles, fractions and all), or undefined. Where the profane and
 * sunbaked waters touch, the first in the file has it. */
function areaAt(x, y) {
  return AREAS.find(({ bounds, points }) =>
    x >= bounds.minX && x <= bounds.maxX && y >= bounds.minY && y <= bounds.maxY && inPolygon(points, x, y));
}

module.exports = { AREAS, areaAt };
