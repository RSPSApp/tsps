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
/** A tile in a hazard costs this many of open sea: gone round when that is shorter, crossed when there is no other way. */
const HAZARD_COST = 25;
/** How far off a hazard the boat's middle keeps, in tiles: it doesn't steer to the tile. */
const HAZARD_BERTH = 3;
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
 * when `isSailable(x, y)`, keeping out of the waters that `isHazardous(x, y)` where it can. Tries each clearance of the hull, widest first, and answers with the first that finds a way:
 *   { result: "planned", waypoints: [{ x, y }], length (tiles), clearance (tiles kept clear around the boat) }
 *   { result: "no-route", reason }
 */
function planSail(isSailable, from, to, { hull, tolerance = 2, maxNodes = MAX_NODES, isHazardous = () => false } = {}) {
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
  for (const clearance of clearances(hull)) {
    const found = search(open, from, to, clearance, Math.max(0, tolerance), maxNodes, risky);
    if (found) return { result: "planned", ...found, clearance };
  }
  return { result: "no-route", reason: "no open water leads there for this hull" };
}

/** Whether a hull's clearance square around a tile is open water. */
function fits(open, x, y, clearance) {
  for (let dx = -clearance; dx <= clearance; dx++) {
    for (let dy = -clearance; dy <= clearance; dy++) if (!open(x + dx, y + dy)) return false;
  }
  return true;
}

function search(open, from, to, clearance, tolerance, maxNodes, risky) {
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
    if (cheb({ x, y }, to) <= tolerance) return finish((tx, ty) => isFree(tx, ty) && !risky(tx, ty), parent, from, { x, y });
    if (++expanded > maxNodes) return null;
    for (const [dx, dy] of NEIGHBOURS) {
      const nx = x + dx;
      const ny = y + dy;
      if (nx < box.x0 || nx > box.x1 || ny < box.y0 || ny > box.y1) continue;
      if (!isFree(nx, ny)) continue;
      // A diagonal squeezes between two tiles: both must be free, or a corner is clipped.
      if (dx !== 0 && dy !== 0 && !(isFree(x + dx, y) && isFree(x, y + dy))) continue;
      const cost = g + (dx !== 0 && dy !== 0 ? DIAGONAL : 1) * (risky(nx, ny) ? HAZARD_COST : 1);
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

module.exports = { planSail, clearances, headingToward, FINE_UNITS_PER_TILE };
