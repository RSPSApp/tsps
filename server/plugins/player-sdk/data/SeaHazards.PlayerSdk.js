"use strict";

// Where the sea looks dangerous, as the client's map shows it: every hazardous water is drawn with scenery of its own (reef rocks,
// storm clouds, ice, kelp, bubbling or tainted water), which nothing else in the world uses. A tile near such scenery counts as
// hazardous. Read from the map's own placements, a region at a time and then kept; the game's damage areas are not known here.

/** Each hazard's scenery (its loc ids, first and last) and how many tiles round one piece belong to the same water: sparse scenery reaches further. */
const SCENERY = Object.freeze([
  { ids: [60353, 60363], reach: 4 }, // fetid waters
  { ids: [60368, 60376], reach: 4 }, // profane waters
  { ids: [60377, 60382], reach: 3 }, // sunbaked seas
  { ids: [60390, 60408], reach: 4 }, // icy seas and the eternal cold
  { ids: [60409, 60414], reach: 4 }, // scalding waters
  { ids: [60415, 60423], reach: 3 }, // crystal-flecked waters
  { ids: [60426, 60430], reach: 12 }, // stormy seas
  { ids: [60445, 60451], reach: 10 }, // jagged reefs
  { ids: [60456, 60460], reach: 3 }, // tangled kelp
]);
const FIRST_ID = SCENERY[0].ids[0];
const LAST_ID = SCENERY.at(-1).ids[1];
const REGION = 64;

const scenery = new Map(); // region id -> [{ x, y, reach }]
const marked = new Map(); // region id -> Uint8Array of its tiles, or null when none is hazardous

function sceneryOf(readTemplateRegion, regionId) {
  const known = scenery.get(regionId);
  if (known) return known;
  const found = [];
  const template = readTemplateRegion(regionId);
  for (const chunk of template?.chunks ?? []) {
    for (const loc of chunk) {
      if (loc.id < FIRST_ID || loc.id > LAST_ID) continue;
      const kind = SCENERY.find(({ ids }) => loc.id >= ids[0] && loc.id <= ids[1]);
      const bridge = template.settings[(1 << 12) | (loc.localX << 6) | loc.localY] & 2;
      if (kind && loc.plane - (bridge ? 1 : 0) === 0) found.push({ x: (regionId >> 8) * REGION + loc.localX, y: (regionId & 0xff) * REGION + loc.localY, reach: kind.reach });
    }
  }
  scenery.set(regionId, found);
  return found;
}

function tilesOf(readTemplateRegion, regionX, regionY) {
  const x0 = regionX * REGION;
  const y0 = regionY * REGION;
  let tiles = null;
  for (let rx = Math.max(0, regionX - 1); rx <= regionX + 1; rx++) {
    for (let ry = Math.max(0, regionY - 1); ry <= regionY + 1; ry++) {
      for (const { x, y, reach } of sceneryOf(readTemplateRegion, (rx << 8) | ry)) {
        for (let tx = Math.max(x0, x - reach); tx <= Math.min(x0 + REGION - 1, x + reach); tx++) {
          for (let ty = Math.max(y0, y - reach); ty <= Math.min(y0 + REGION - 1, y + reach); ty++) (tiles ??= new Uint8Array(REGION * REGION))[(tx - x0) * REGION + ty - y0] = 1;
        }
      }
    }
  }
  return tiles;
}

/** Whether a surface tile lies in water drawn as hazardous. `readTemplateRegion(regionId)` reads a region of the map. */
function isHazardous(readTemplateRegion, x, y) {
  const regionX = x >> 6;
  const regionY = y >> 6;
  if (regionX < 0 || regionY < 0 || regionY > 0xff) return false;
  const regionId = (regionX << 8) | regionY;
  if (!marked.has(regionId)) marked.set(regionId, tilesOf(readTemplateRegion, regionX, regionY));
  return marked.get(regionId)?.[(x & 63) * REGION + (y & 63)] === 1;
}

module.exports = { isHazardous };
