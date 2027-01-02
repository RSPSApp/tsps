/**
 * Which area a map square (64 x 64 tiles, the cache's map archive) belongs to, built once per
 * league from the data's rectangles and squares over the cache's own map list
 * (CacheMaps.getRegionIds). The rules (data `regionRules`): the lowest-numbered area that names a
 * square owns it, a league's overrides reassign squares, an unnamed underground square (map y >=
 * 100) follows its surface square, and a square nobody names is open to everyone.
 * Sourced tile outlines refine only mixed squares; explicit underground ownership wins over
 * the legacy surface-offset approximation. League overrides remain last.
 */
const Common = require("./Common.LeagueAreaUnlocks");

const UNDERGROUND_ROWS = 100;

/** league type -> map square id -> area id. */
const byLeague = new Map();
/** Sparse tile detail, only for mixed squares; league overrides still take precedence. */
const tilesByLeague = new Map();

function squareId(mapX, mapY) {
  return ((mapX & 0xff) << 8) | (mapY & 0xff);
}

function squareOf(x, y) {
  return squareId(x >> 6, y >> 6);
}

function claim(index, mapX, mapY, area, cacheSquares) {
  const id = squareId(mapX, mapY);
  if (cacheSquares.has(id)) index.set(id, area);
}

function claimRect(index, [minX, minY, maxX, maxY], area, cacheSquares) {
  for (let mapX = minX; mapX <= maxX; mapX++) {
    for (let mapY = minY; mapY <= maxY; mapY++) claim(index, mapX, mapY, area, cacheSquares);
  }
}

function build(type) {
  const cacheSquares = new Set(Common.core.CacheMaps.getRegionIds());
  const index = new Map();
  const tiles = new Map();
  const ids = [...Common.areas.keys()].sort((a, b) => a - b);
  for (const id of ids) {
    const area = Common.area(id);
    const own = new Map();
    for (const [mapX, mapY] of area.squares) claim(own, mapX, mapY, id, cacheSquares);
    for (const rect of area.rects) claimRect(own, rect, id, cacheSquares);
    for (const [square, owner] of own) if (!index.has(square)) index.set(square, owner);
    for (const polygon of area.tilePolygons) {
      for (const [mapX, mapY] of polygon.squares) {
        const square = squareId(mapX, mapY);
        if (!cacheSquares.has(square)) continue;
        if (!tiles.has(square)) tiles.set(square, []);
        tiles.get(square).push({ area: id, outline: polygon.outline });
      }
    }
  }
  for (const override of Common.league(type)?.overrides ?? []) {
    const own = new Map();
    claimRect(own, override.rect, override.area, cacheSquares);
    for (const [square, owner] of own) {
      index.set(square, owner);
      tiles.delete(square);
    }
  }
  for (const square of cacheSquares) {
    const mapY = square & 0xff;
    if (mapY < UNDERGROUND_ROWS || index.has(square)) continue;
    const surface = squareId(square >> 8, mapY - UNDERGROUND_ROWS);
    if (index.has(surface)) index.set(square, index.get(surface));
  }
  byLeague.set(type, index);
  tilesByLeague.set(type, tiles);
  return index;
}

function indexFor(type) {
  return byLeague.get(type) ?? build(type);
}

/** Wiki vertices are tile grid lines; classify each tile by its centre with the crossing rule. */
function contains(outline, x, y) {
  x += 0.5;
  y += 0.5;
  let inside = false;
  for (let i = 0, j = outline.length - 1; i < outline.length; j = i++) {
    const [ax, ay] = outline[j], [bx, by] = outline[i];
    if ((ay > y) !== (by > y) && x < (bx - ax) * (y - ay) / (by - ay) + ax) inside = !inside;
  }
  return inside;
}

/** The area id owning the tile, or null when it is open to everyone. */
function areaAt(type, x, y) {
  const index = indexFor(type);
  const square = squareOf(x, y);
  for (const polygon of tilesByLeague.get(type).get(square) ?? []) {
    if (contains(polygon.outline, x, y)) return polygon.area;
  }
  return index.get(square) ?? null;
}

/** Whether a same-square move needs the tile-level check; no scan of unrelated players/areas. */
function hasTileDetail(type, x, y) {
  indexFor(type);
  return tilesByLeague.get(type).has(squareOf(x, y));
}

/** Whether the character may stand on the tile: open ground, or an area it unlocked in a league that offers it. */
function isOpen(type, player, x, y) {
  const area = areaAt(type, x, y);
  if (area === null) return true;
  return Common.league(type).areas.includes(area) && Common.unlocked(player).includes(area);
}

function isOpenAt(type, player, location) {
  return isOpen(type, player, location.getX(), location.getY());
}

/** By league type: the surface as { minX, minY, size, area } blocks that each belong to one area; ground open to everyone has none. */
const blocksByLeague = new Map();

/** The block as it is when all its tiles are one area's, else its quarters, down to single tiles. */
function pushBlocks(type, minX, minY, size, blocks) {
  const area = areaAt(type, minX, minY);
  for (let x = minX; x < minX + size; x++) {
    for (let y = minY; y < minY + size; y++) {
      if (areaAt(type, x, y) === area) continue;
      const half = size >> 1;
      for (const [dx, dy] of [[0, 0], [0, half], [half, 0], [half, half]]) pushBlocks(type, minX + dx, minY + dy, half, blocks);
      return;
    }
  }
  if (area !== null) blocks.push({ minX, minY, size, area });
}

function blocksFor(type) {
  if (blocksByLeague.has(type)) return blocksByLeague.get(type);
  const blocks = [];
  const mixed = tilesByLeague.get(type);
  for (const square of new Set([...indexFor(type).keys(), ...mixed.keys()])) {
    if ((square & 0xff) >= UNDERGROUND_ROWS) continue;
    const minX = (square >> 8) * 64, minY = (square & 0xff) * 64;
    if (mixed.has(square)) {
      pushBlocks(type, minX, minY, 64, blocks);
      continue;
    }
    const area = areaAt(type, minX, minY);
    if (area !== null) blocks.push({ minX, minY, size: 64, area });
  }
  blocksByLeague.set(type, blocks);
  return blocks;
}

/**
 * The surface ground the character may not stand on, as [minX, minY, maxX, maxY] tile rects, to the
 * tile. For the world map's shading.
 */
function lockedRects(type, player) {
  indexFor(type);
  const offered = Common.league(type).areas, unlocked = Common.unlocked(player);
  const isLocked = ({ area }) => !(offered.includes(area) && unlocked.includes(area));
  return stacked(blocksFor(type).filter(isLocked).map(({ minX, minY, size }) => [minX, minY, minX + size - 1, minY + size - 1]));
}

/** Rects of one column that touch are joined, to keep the content packet small (about 45 KB without them). */
function stacked(rects) {
  rects.sort((a, b) => a[0] - b[0] || a[2] - b[2] || a[1] - b[1]);
  const joined = [];
  for (const rect of rects) {
    const last = joined.at(-1);
    if (last && last[0] === rect[0] && last[2] === rect[2] && last[3] + 1 === rect[1]) last[3] = rect[3];
    else joined.push([...rect]);
  }
  return joined;
}

module.exports = { areaAt, isOpen, isOpenAt, squareId, squareOf, indexFor, hasTileDetail, lockedRects };
