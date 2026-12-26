"use strict";

// Routes over open water for a boat: sdk.planSail's planner, with nothing of the game in it (the caller says which
// tiles a hull may cover). A boat is steered by one of 16 compass headings, turns 128 of 2048 angle units a tick
// whatever its speed, and may not cover a tile that isn't open water (BoatManager.isSailable), so a route is a
// walk over the tiles around which the whole hull fits, kept short by cutting corners wherever the line is clear.

const FINE_UNITS_PER_TILE = 128;
const HEADINGS = 16;
const ANGLE_UNITS = 2048;
/** A search stops after this many tiles: a route that long is no route (a lake the goal is not in). */
const MAX_NODES = 400_000;
/** How far past the start and goal's box a route may wander (tiles). */
const SEARCH_MARGIN = 600;
/** When every way leads through a hazard, a tile in it costs this many of open sea: crossed where it is thin. */
const HAZARD_COST = 25;
/** A tile where an aggressive creature would take the boat on costs this many: gone round, unless that is far longer. */
const WATCHED_COST = 8;
/** The same for a boat that starts in a hazard and has a safe way on from its edge: it leaves by the nearest one. */
const ESCAPE_COST = 1000;
/** The safe water round a goal is looked over this far (tiles) to see whether a hazard shuts it off. */
const ENCLOSED_TILES = 20_000;
/** How far off a hazard the boat's middle keeps, in tiles: it doesn't steer to the tile. */
const HAZARD_BERTH = 3;
/** How far on along its leg a boat is pointed, in tiles: nearer it swings from side to side, further it drifts off the leg. */
const LOOK_AHEAD = 6;
const DIAGONAL = Math.SQRT2;
const NEIGHBOURS = [[1, 0], [-1, 0], [0, 1], [0, -1], [1, 1], [1, -1], [-1, 1], [-1, -1]];

const cheb = (a, b) => Math.max(Math.abs(a.x - b.x), Math.abs(a.y - b.y));
const octile = (a, b) => {
  const dx = Math.abs(a.x - b.x);
  const dy = Math.abs(a.y - b.y);
  return Math.max(dx, dy) + (DIAGONAL - 1) * Math.min(dx, dy);
};
const keyOf = (x, y) => x * 0x8000 + y;

/**
 * The tiles' clearance radii to try, widest first: the hull turns freely, so the safe one is its half-diagonal
 * (rounded up to whole tiles); narrower ones follow for harbours and channels a full-width berth would close.
 * `hull`: { width, length } in fine units (a boat's hull rectangle).
 */
function clearances(hull) {
  const half = Math.hypot(hull.width, hull.length) / 2 / FINE_UNITS_PER_TILE;
  const widest = Math.max(1, Math.ceil(half));
  const tiers = [widest, Math.max(1, Math.ceil(Math.min(hull.width, hull.length) / 2 / FINE_UNITS_PER_TILE)), 0];
  return [...new Set(tiers)].sort((a, b) => b - a);
}

/**
 * A route from `from` to within `tolerance` tiles of `to` (tiles { x, y }) for a boat whose hull may cover a tile
 * when `isSailable(x, y)`, and out of the waters that `isHazardous(x, y)`: a safe way is taken however long it is and however narrow (a boat that
 * starts in a hazard first leaves it by the nearest edge), and a hazard is crossed only when no safe way is found. Water that
 * `isWatched(x, y)` (an aggressive creature's reach) is gone round where that is not far longer. Tries each clearance
 * of the hull, widest first, and answers with the first that finds a way:
 *   { result: "planned", waypoints: [{ x, y }], length (tiles), clearance (tiles kept clear around the boat) }
 *   { result: "no-route", reason }
 */
function planSail(isSailable, from, to, { hull, tolerance = 2, maxNodes = MAX_NODES, isHazardous = () => false, isWatched = () => false } = {}) {
  if (!hull || !(hull.width > 0) || !(hull.length > 0)) return { result: "no-route", reason: "no hull" };
  const sailable = new Map();
  const open = (x, y) => {
    const key = keyOf(x, y);
    let value = sailable.get(key);
    if (value === undefined) sailable.set(key, value = !!isSailable(x, y));
    return value;
  };
  const hazards = new Map();
  const risky = (x, y) => {
    const key = keyOf(x, y);
    let value = hazards.get(key);
    if (value === undefined) {
      value = isHazardous(x, y) || NEIGHBOURS.some(([dx, dy]) => isHazardous(x + dx * HAZARD_BERTH, y + dy * HAZARD_BERTH));
      hazards.set(key, value);
    }
    return value;
  };
  const reach = Math.max(0, tolerance);
  if (cheb(from, to) <= reach) return { result: "planned", waypoints: [], length: 0, clearance: clearances(hull)[0] };
  for (const safeOnly of safeWayPossible(open, risky, from, to, reach) ? [true, false] : [false]) {
    let ranOut = false;
    for (const watched of [isWatched, () => false]) {
      for (const clearance of clearances(hull)) {
        const found = search(open, from, to, clearance, reach, maxNodes, risky, safeOnly, watched);
        if (found?.waypoints) return { result: "planned", ...found, clearance };
        ranOut ||= found?.ranOut === true;
      }
      if (!ranOut) break; // no way at all, watched or not
    }
  }
  return { result: "no-route", reason: "no open water leads there for this hull" };
}

/**
 * Whether a way that keeps out of the hazards could reach the goal: false when the goal lies in one, or in a small water a hazard shuts
 * off, so that the whole sea is not searched for it. It looks at ENCLOSED_TILES tiles round the goal and as many on from there; with
 * no answer by then it says true, and the search decides.
 */
function safeWayPossible(open, risky, from, to, tolerance) {
  const safe = (x, y) => open(x, y) && !risky(x, y);
  const queue = [];
  const seen = new Set();
  const visit = (x, y) => {
    const key = keyOf(x, y);
    if (seen.has(key) || !safe(x, y)) return;
    seen.add(key);
    queue.push([x, y]);
  };
  let looked = 0;
  for (let dx = -tolerance; dx <= tolerance; dx++) {
    for (let dy = -tolerance; dy <= tolerance; dy++) {
      if (++looked > ENCLOSED_TILES) return true;
      visit(to.x + dx, to.y + dy);
    }
  }
  if (!queue.length) return false;
  if (risky(from.x, from.y)) return true;
  const start = keyOf(from.x, from.y);
  for (let i = 0; i < queue.length; i++) {
    if (seen.has(start) || seen.size > ENCLOSED_TILES) return true;
    for (const [dx, dy] of NEIGHBOURS) visit(queue[i][0] + dx, queue[i][1] + dy);
  }
  return seen.has(start);
}

/** Whether a hull's clearance square around a tile is open water. */
function fits(open, x, y, clearance) {
  for (let dx = -clearance; dx <= clearance; dx++) {
    for (let dy = -clearance; dy <= clearance; dy++) if (!open(x + dx, y + dy)) return false;
  }
  return true;
}

/** One search for one clearance. `safeOnly`: a hazard is never entered, only left. { ranOut } when it stopped at `maxNodes`. */
function search(open, from, to, clearance, tolerance, maxNodes, risky, safeOnly, isWatched) {
  const free = new Map();
  const isFree = (x, y) => {
    const key = keyOf(x, y);
    let value = free.get(key);
    if (value === undefined) free.set(key, value = fits(open, x, y, clearance));
    return value;
  };
  const box = {
    x0: Math.min(from.x, to.x) - SEARCH_MARGIN, x1: Math.max(from.x, to.x) + SEARCH_MARGIN,
    y0: Math.min(from.y, to.y) - SEARCH_MARGIN, y1: Math.max(from.y, to.y) + SEARCH_MARGIN,
  };
  const startKey = keyOf(from.x, from.y);
  const best = new Map([[startKey, 0]]);
  const parent = new Map();
  // A binary heap on f = g + h; entries are [f, x, y].
  const heap = [[octile(from, to), from.x, from.y]];
  const push = (entry) => {
    heap.push(entry);
    let i = heap.length - 1;
    while (i > 0) {
      const up = (i - 1) >> 1;
      if (heap[up][0] <= heap[i][0]) break;
      [heap[up], heap[i]] = [heap[i], heap[up]];
      i = up;
    }
  };
  const pop = () => {
    const top = heap[0];
    const last = heap.pop();
    if (heap.length) {
      heap[0] = last;
      let i = 0;
      for (;;) {
        const l = 2 * i + 1;
        const r = l + 1;
        let m = i;
        if (l < heap.length && heap[l][0] < heap[m][0]) m = l;
        if (r < heap.length && heap[r][0] < heap[m][0]) m = r;
        if (m === i) break;
        [heap[m], heap[i]] = [heap[i], heap[m]];
        i = m;
      }
    }
    return top;
  };
  let expanded = 0;
  while (heap.length) {
    const [, x, y] = pop();
    const key = keyOf(x, y);
    const g = best.get(key);
    if (cheb({ x, y }, to) <= tolerance) return finish((tx, ty) => isFree(tx, ty) && !risky(tx, ty) && !isWatched(tx, ty), parent, from, { x, y });
    if (++expanded > maxNodes) return { ranOut: true };
    const inHazard = risky(x, y);
    for (const [dx, dy] of NEIGHBOURS) {
      const nx = x + dx;
      const ny = y + dy;
      if (nx < box.x0 || nx > box.x1 || ny < box.y0 || ny > box.y1) continue;
      if (!isFree(nx, ny)) continue;
      // A diagonal squeezes between two tiles: both must be free, or a corner is clipped.
      if (dx !== 0 && dy !== 0 && !(isFree(x + dx, y) && isFree(x, y + dy))) continue;
      const hazard = risky(nx, ny);
      if (safeOnly && hazard && !inHazard) continue;
      const cost = g + (dx !== 0 && dy !== 0 ? DIAGONAL : 1) * (hazard ? (safeOnly ? ESCAPE_COST : HAZARD_COST) : isWatched(nx, ny) ? WATCHED_COST : 1);
      const nKey = keyOf(nx, ny);
      if (cost >= (best.get(nKey) ?? Infinity)) continue;
      best.set(nKey, cost);
      parent.set(nKey, key);
      push([cost + Math.max(0, octile({ x: nx, y: ny }, to) - tolerance), nx, ny]);
    }
  }
  return null;
}

/** The found path as corner-cut waypoints (tile centres are the tiles themselves). */
function finish(isFree, parent, from, end) {
  const tiles = [end];
  let key = keyOf(end.x, end.y);
  const startKey = keyOf(from.x, from.y);
  while (key !== startKey) {
    key = parent.get(key);
    if (key === undefined) return null;
    tiles.push({ x: Math.floor(key / 0x8000), y: key % 0x8000 });
  }
  tiles.reverse();
  const kept = pull(isFree, tiles);
  let length = 0;
  for (let i = 1; i < kept.length; i++) length += Math.hypot(kept[i].x - kept[i - 1].x, kept[i].y - kept[i - 1].y);
  return { waypoints: kept.slice(1), length: Math.round(length * 10) / 10 };
}

/** String pulling: from each kept tile, jump to the farthest later tile with a clear straight line to it. */
function pull(isFree, tiles) {
  const kept = [tiles[0]];
  let at = 0;
  while (at < tiles.length - 1) {
    let next = at + 1;
    for (let candidate = tiles.length - 1; candidate > at + 1; candidate--) {
      if (lineClear(isFree, tiles[at], tiles[candidate])) {
        next = candidate;
        break;
      }
    }
    kept.push(tiles[next]);
    at = next;
  }
  return kept;
}

/** Whether every tile on the straight line (and the ones it brushes) is free for the hull. */
function lineClear(isFree, a, b) {
  const steps = Math.max(Math.abs(b.x - a.x), Math.abs(b.y - a.y)) * 2;
  if (steps === 0) return true;
  for (let i = 1; i < steps; i++) {
    const x = a.x + ((b.x - a.x) * i) / steps;
    const y = a.y + ((b.y - a.y) * i) / steps;
    // Both tiles a half-step could fall in: no clipping a corner between two free tiles.
    if (!isFree(Math.floor(x + 0.5), Math.floor(y + 0.5)) || !isFree(Math.floor(x), Math.floor(y))
      || !isFree(Math.ceil(x), Math.ceil(y))) return false;
  }
  return true;
}

/** The helm heading (0-15) from one tile to another: angle 0 is south, 512 west, 1024 north, clockwise. */
function headingToward(from, to) {
  const angle = Math.round(Math.atan2(-(to.x - from.x), -(to.y - from.y)) * (ANGLE_UNITS / (2 * Math.PI))) & (ANGLE_UNITS - 1);
  return Math.round(angle / (ANGLE_UNITS / HEADINGS)) & (HEADINGS - 1);
}

/**
 * Where to point a boat on `here` so that it keeps to the leg `from`-`to`: a few tiles on along the leg from the place on it nearest to the
 * boat, or its end. A boat has 16 headings, so one that points at the far end of a long leg runs up to 11 degrees beside it, onto rocks the
 * route goes clear of.
 */
function aimAlong(here, from, to) {
  const dx = to.x - from.x;
  const dy = to.y - from.y;
  const length = Math.hypot(dx, dy);
  if (length === 0) return to;
  const along = ((here.x - from.x) * dx + (here.y - from.y) * dy) / length + LOOK_AHEAD;
  if (along >= length) return to;
  const part = Math.max(0, along) / length;
  return { x: from.x + dx * part, y: from.y + dy * part };
}

module.exports = { planSail, clearances, headingToward, aimAlong, FINE_UNITS_PER_TILE };
