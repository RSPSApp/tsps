"use strict";

// The coarse travel map: the main map cut into AREA x AREA squares per floor. Each area knows its nodes (the entrances on its
// borders, where its transports start and land) and the walking cost between them inside it, built once, the first time a route
// touches it, and shared by every player. A long route is then a search over these nodes, then one small tile search per hop
// (live 2026-12-21: one search over the whole map took 42 s for a route to Sedridor, and long routes stopped at its 600k bound
// as "No route" while they existed).
//
// Pure: collision (`getFlag`), transports (rows `{ from: [x, y, z], to: [x, y, z], ... }`) and closed doors (`doorAt`) are passed
// in. The step rules are searchTravel's own (`stepsFrom`), so the coarse map and the tile search agree on what a step is.

const { stepsFrom, key, BLOCKED } = require("../../../agent/mcp/TravelRoutes.AgentMcp");

const UNDERGROUND_DY = 6400;
// planLong routes around this many hops the player cannot pass before it asks the full search.
const HOP_RETRIES = 3;
const unkey = (k) => ({ z: Math.floor(k / 268435456), x: Math.floor(k / 16384) % 16384, y: k % 16384 });

const AREA = 32;
// No bound on one coarse search by default (a caller may set one): it may use every area of the map, every floor and the underground,
// so it answers "no way" only when there is none. The map is finite and each node is taken once, so a search always ends.
const MAX_NODES = Infinity;
// Areas one coarse search may build: no bound by default. A route whose way runs away from the goal needs many (upstairs in East
// Ardougne to Kourend: east to the boat while the goal lies west; live 2026-12-22, six bots got "No route" at a bound of 400). Built
// areas are kept for every player, so each is built once.
const MAX_NEW_AREAS = Infinity;
const ENTRANCE_SPACING = 8;

const areaKey = (x, y, z) => `${z}:${x >> 5}:${y >> 5}`;
const boxOf = (k) => {
  const [z, ax, ay] = k.split(":").map(Number);
  return { z, minX: ax * AREA, minY: ay * AREA, maxX: ax * AREA + AREA - 1, maxY: ay * AREA + AREA - 1 };
};
const inBox = (box, x, y) => x >= box.minX && x <= box.maxX && y >= box.minY && y <= box.maxY;

// The most tiles without a floor drawn that are still ground: a roof's ridge (the Theatre of Blood's is four), closed in by collision.
const RIDGE_TILES = 32;
/**
 * Whether a tile is open air: an upper-floor tile with no floor drawn (`hasFloor`), which collision leaves unflagged, that runs on over
 * more than RIDGE_TILES such tiles. Fewer, closed in by collision, are walked on.
 */
function openAir({ getFlag, hasFloor }) {
  // What is known of each map square's tiles, a byte each (0: not looked at): one Map of them all outgrew what a Map holds.
  const AIR = 1, GROUND = 2, squares = new Map();
  const square = (x, y) => {
    const id = ((x >> 6) << 8) | (y >> 6);
    if (!squares.has(id)) squares.set(id, new Uint8Array(4 * 64 * 64));
    return squares.get(id);
  };
  const at = (x, y, z) => (z << 12) | ((x & 63) << 6) | (y & 63);
  return (x, y, z) => {
    if (z <= 0 || hasFloor(x, y, z)) return false;
    const known = square(x, y)[at(x, y, z)];
    if (known) return known === AIR;
    if (getFlag(x, y, z) & BLOCKED) return false;
    const stretch = new Set([key(x, y, z)]);
    let air = false; // beside a tile known to be air, or too many of them
    for (const tile of stretch) {
      if (air ||= stretch.size > RIDGE_TILES) break;
      const t = unkey(tile);
      for (const s of stepsFrom(t.x, t.y, z, { getFlag, transportsAt: () => [], transports: false })) {
        if (hasFloor(s.x, s.y, z)) continue;
        stretch.add(key(s.x, s.y, z));
        air ||= square(s.x, s.y)[at(s.x, s.y, z)] === AIR;
      }
    }
    for (const tile of stretch) { const t = unkey(tile); square(t.x, t.y)[at(t.x, t.y, z)] = air ? AIR : GROUND; }
    return air;
  };
}

/** How many goals' least costs are kept (createAreas' `leastTo`); how far beside its origin a transport is worked from. */
const LEASTS_KEPT = 64;
const BESIDE = 2;
const fold = (y) => (y >= UNDERGROUND_DY ? y - UNDERGROUND_DY : y);
const pointBox = (x, y) => ({ minX: x, maxX: x, minY: y, maxY: y });
const around = (box, x, y) => ({ minX: Math.min(box.minX, x), maxX: Math.max(box.maxX, x), minY: Math.min(box.minY, y), maxY: Math.max(box.maxY, y) });
const gap = (a0, a1, b0, b1) => Math.max(0, b0 - a1, a0 - b1);
/**
 * The least two stretches of Y lie apart when a whole number of maps (6400 tiles: the surface, the underground under it) may be taken off.
 * The same on either side of every map's edge: one step never changes it by more than a tile, which the search counts on.
 */
const mapGap = (a0, a1, b0, b1) => {
  const low = b0 - a1, high = b1 - a0;
  const over = ((low % UNDERGROUND_DY) + UNDERGROUND_DY) % UNDERGROUND_DY; // how far the least of their differences is past a whole map
  return over === 0 || over + high - low >= UNDERGROUND_DY ? 0 : Math.min(over, UNDERGROUND_DY - over - (high - low));
};
/** The tiles between two boxes, one underground counted where it lies under the surface if that is nearer. */
const apart = (a, b) => Math.max(gap(a.minX, a.maxX, b.minX, b.maxX), mapGap(a.minY, a.maxY, b.minY, b.maxY));

/** Binary min-heap of [cost, tileKey]. */
class Heap {
  constructor() { this.items = []; }
  get size() { return this.items.length; }
  push(cost, k) {
    const a = this.items;
    a.push([cost, k]);
    for (let i = a.length - 1; i > 0;) {
      const up = (i - 1) >> 1;
      if (a[up][0] <= a[i][0]) break;
      [a[up], a[i]] = [a[i], a[up]];
      i = up;
    }
  }
  pop() {
    const a = this.items, top = a[0], last = a.pop();
    if (a.length) {
      a[0] = last;
      for (let i = 0; ;) {
        const l = 2 * i + 1, r = l + 1;
        let m = i;
        if (l < a.length && a[l][0] < a[m][0]) m = l;
        if (r < a.length && a[r][0] < a[m][0]) m = r;
        if (m === i) break;
        [a[m], a[i]] = [a[i], a[m]];
        i = m;
      }
    }
    return top;
  }
}

// Where entrances go along a run of crossable tiles from a to b: its middle, or every ENTRANCE_SPACING along a longer run.
const spots = (a, b) => {
  if (b - a + 1 <= ENTRANCE_SPACING) return [(a + b) >> 1];
  const out = [];
  for (let p = a + ENTRANCE_SPACING / 2; p <= b; p += ENTRANCE_SPACING) out.push(p);
  return out;
};

/**
 * @param getFlag (x, y, z) => collision flags (the static map's: the coarse map is the same for every player)
 * @param transports iterable of transport rows
 * @param doorAt (x, y, z) => a closed door on that tile, or null
 * @param missing (box) => what the map still lacks to build the area of `box` (its tiles and one around them), an empty list when nothing:
 *   a search yields it as `{ missing }` until it is there (a worker thread is handed the map as it goes)
 */
function createAreas({ getFlag, transports = [], doorAt = () => null, approaches = null, missing = null }) {
  const built = new Map();
  // Transports by the area they start in and the area they land in.
  const starting = new Map(), landing = new Map(), byOrigin = new Map(), landed = new Set();
  for (const row of transports) {
    const [fx, fy, fz] = row.from, [tx, ty, tz] = row.to;
    const push = (map, k) => { if (!map.has(k)) map.set(k, []); map.get(k).push(row); };
    push(starting, areaKey(fx, fy, fz));
    push(landing, areaKey(tx, ty, tz));
    push(byOrigin, key(fx, fy, fz));
    landed.add(key(tx, ty, tz));
  }
  const transportsAt = (x, y, z) => byOrigin.get(key(x, y, z)) ?? [];
  const walk = (x, y, z) => stepsFrom(x, y, z, { getFlag, transportsAt, doorAt, transports: false });
  const stepTo = (a, b) => walk(a.x, a.y, a.z).find((s) => s.x === b.x && s.y === b.y && s.z === b.z) ?? null;

  // A blocked tile with no door: nobody walks onto it, but whoever a transport puts there, or who stands there, steps off it.
  const offOnly = (x, y, z) => (getFlag(x, y, z) & BLOCKED) !== 0 && doorAt(x, y, z) === null;
  /** The rows of `map` (by area) whose `end` ("from" or "to") is in the box or one tile round it. */
  const rowsNear = (map, end, { z, minX, minY, maxX, maxY }) => {
    const areasBy = new Set([minX - 1, minX, maxX + 1].flatMap((x) => [minY - 1, minY, maxY + 1].map((y) => areaKey(x, y, z))));
    return [...areasBy].flatMap((k) => map.get(k) ?? [])
      .filter((row) => row[end][0] >= minX - 1 && row[end][0] <= maxX + 1 && row[end][1] >= minY - 1 && row[end][1] <= maxY + 1);
  };

  /**
   * Walking costs from (x, y, z) to every tile of `box` it reaches inside it (Dijkstra over stepsFrom, no transports). `stepsIn`
   * gives a tile's steps that stay in the box: one area's floods share it, so each tile's steps are worked out once per area, not once
   * per node.
   */
  function floodIn(from, box, stepsIn = (x, y, z) => walk(x, y, z).filter((s) => inBox(box, s.x, s.y))) {
    const cost = new Map([[key(from.x, from.y, from.z), 0]]);
    const heap = new Heap();
    heap.push(0, key(from.x, from.y, from.z));
    const done = new Set();
    while (heap.size) {
      const [c, k] = heap.pop();
      if (done.has(k)) continue;
      done.add(k);
      const z = Math.floor(k / 268435456), x = Math.floor(k / 16384) % 16384, y = k % 16384;
      for (const s of stepsIn(x, y, z)) {
        const nk = key(s.x, s.y, s.z), nc = c + s.cost;
        if (nc < (cost.get(nk) ?? Infinity)) { cost.set(nk, nc); heap.push(nc, nk); }
      }
    }
    return cost;
  }

  // The crossings of one border line, the same whichever side asks: `vertical` is the line between x = line and line + 1 (west
  // tile first), else between y = line and line + 1 (south tile first), along t from t0 to t1.
  function crossings(vertical, line, t0, t1, z) {
    const pair = (t) => (vertical ? [{ x: line, y: t, z }, { x: line + 1, y: t, z }] : [{ x: t, y: line, z }, { x: t, y: line + 1, z }]);
    const out = [];
    let runStart = null, prev = null;
    const close = (end) => { for (const s of spots(runStart, end)) out.push(pair(s)); runStart = null; };
    // Both tiles must be stood on: a step out of a blocked tile is allowed (stepsFrom checks where it lands), so a blocked tile would
    // join runs that are apart and leave a real gap without its entrance.
    // A door that fills its tile is stood on once open.
    const standable = (p) => !(getFlag(p.x, p.y, p.z) & BLOCKED) || doorAt(p.x, p.y, p.z) !== null;
    const joined = (p, q) => standable(p) && standable(q) && (stepTo(p, q) || stepTo(q, p));
    for (let t = t0; t <= t1 + 1; t++) {
      const [a, b] = t <= t1 ? pair(t) : [null, null];
      const step = a && joined(a, b), open = Boolean(step && !step.via);
      // Each leaf of a gate is an entrance of its own: a search that avoids one leaf still has the other.
      if (step?.via) out.push([a, b]);
      // A run goes on only while both its sides are one walk (a fence meeting the border splits it: each part gets its entrance).
      if (open && runStart !== null && !(joined(prev[0], a) && joined(prev[1], b))) close(t - 1);
      if (open && runStart === null) runStart = t;
      if (!open && runStart !== null) close(t - 1);
      prev = [a, b];
    }
    return out;
  }

  function build(k) {
    const box = boxOf(k), { z } = box;
    const nodes = new Map(), edges = new Map();
    const addNode = (x, y, nz) => {
      const nk = key(x, y, nz);
      if (!nodes.has(nk)) { nodes.set(nk, { x, y, z: nz }); edges.set(nk, []); }
      return nk;
    };
    const borders = [
      [true, box.minX - 1, box.minY, box.maxY], [true, box.maxX, box.minY, box.maxY],
      [false, box.minY - 1, box.minX, box.maxX], [false, box.maxY, box.minX, box.maxX],
    ];
    for (const [vertical, line, t0, t1] of borders) {
      for (const [a, b] of crossings(vertical, line, t0, t1, z)) {
        const [own, other] = inBox(box, a.x, a.y) ? [a, b] : [b, a];
        const ok = addNode(own.x, own.y, z);
        const step = stepTo(own, other);
        if (step) edges.get(ok).push({ to: key(other.x, other.y, z), cost: step.cost, ...(step.via ? { via: step.via } : {}) });
      }
    }
    for (const row of rowsNear(starting, "from", box)) {
      const [fx, fy, fz] = row.from, [tx, ty, tz] = row.to;
      const own = inBox(box, fx, fy), shut = (getFlag(fx, fy, fz) & BLOCKED) !== 0;
      if (!own && !shut) continue;
      const step = stepsFrom(fx, fy, fz, { getFlag, transportsAt: () => [row], doorAt: () => null }).find((s) => s.via === row);
      if (!step) continue;
      // A row whose origin is the blocked loc itself (a manhole, a trapdoor): taken from the tiles beside it it can be worked from
      // (`approaches(row)`: `[{ x, y, via }]`, the row as worked from there; by default any standable tile beside it).
      const origins = shut
        ? (approaches ? approaches(row) : [[0, 1], [1, 0], [0, -1], [-1, 0]].map(([dx, dy]) => ({ x: fx + dx, y: fy + dy, via: row })).filter((o) => !(getFlag(o.x, o.y, fz) & BLOCKED)))
          .filter((o) => inBox(box, o.x, o.y))
        : [{ x: fx, y: fy, via: row }];
      // From the blocked tile itself too, for whom another transport puts there or a door on it lets in.
      if (shut && own && (landed.has(key(fx, fy, fz)) || doorAt(fx, fy, fz) !== null)) origins.push({ x: fx, y: fy, via: row });
      for (const o of origins) edges.get(addNode(o.x, o.y, fz)).push({ to: key(tx, ty, tz), cost: step.cost, via: o.via });
    }
    for (const row of landing.get(k) ?? []) addNode(...row.to);
    // A step off a blocked landing over the border is no crossing (nobody comes back that way): an edge of its own, to a node on the other side.
    for (const l of new Set(rowsNear(landing, "to", box).map((row) => key(...row.to)))) {
      const { x, y } = unkey(l);
      if (!offOnly(x, y, z)) continue;
      const own = inBox(box, x, y);
      for (const s of walk(x, y, z)) {
        if (own && !inBox(box, s.x, s.y)) edges.get(l).push({ to: key(s.x, s.y, z), cost: s.cost, ...(s.via ? { via: s.via } : {}) });
        else if (!own && inBox(box, s.x, s.y)) addNode(s.x, s.y, z);
      }
    }
    // Inside the area: each node to every other it reaches by walking.
    const inside = new Map();
    const stepsIn = (x, y, sz) => {
      const tk = key(x, y, sz);
      let out = inside.get(tk);
      if (!out) { out = walk(x, y, sz).filter((s) => inBox(box, s.x, s.y)); inside.set(tk, out); }
      return out;
    };
    const offs = new Map(); // the blocked landings, each with its walk to every tile it reaches: a flood back from a goal finds none of them
    for (const [nk, n] of nodes) {
      const reached = floodIn(n, box, stepsIn);
      if (offOnly(n.x, n.y, n.z)) offs.set(nk, reached);
      for (const other of nodes.keys()) {
        if (other === nk || !reached.has(other)) continue;
        edges.get(nk).push({ to: other, cost: reached.get(other) });
      }
    }
    return { key: k, box, nodes, edges, offs };
  }

  const area = (k) => {
    let a = built.get(k);
    if (!a) { a = build(k); built.set(k, a); }
    return a;
  };

  // The transports that cost less than the tiles they pass over (boats, gliders, a cave to elsewhere), those between the same two areas
  // taken together: the box they start in, the box they land in and the least cost.
  let jumpGroups = null;
  const jumps = () => {
    if (jumpGroups) return jumpGroups;
    const groups = new Map();
    for (const row of transports) {
      const [fx, fy, fz] = row.from, [tx, ty, tz] = row.to;
      const cost = Math.max(1, row.ticks ?? Math.max(Math.abs(fx - tx), Math.abs(fold(fy) - fold(ty))));
      if (cost >= apart(pointBox(fx, fy), pointBox(tx, ty))) continue;
      const k = areaKey(fx, fy, fz) + ">" + areaKey(tx, ty, tz);
      const group = groups.get(k) ?? { from: pointBox(fx, fy), to: pointBox(tx, ty), cost };
      groups.set(k, { from: around(group.from, fx, fy), to: around(group.to, tx, ty), cost: Math.min(group.cost, cost) });
    }
    // A row whose origin is a blocked loc is worked from beside it.
    jumpGroups = [...groups.values()].map(({ from: { minX, maxX, minY, maxY }, ...rest }) =>
      ({ ...rest, from: { minX: minX - BESIDE, maxX: maxX + BESIDE, minY: minY - BESIDE, maxY: maxY + BESIDE } }));
    return jumpGroups;
  };

  /**
   * The least a way from (x, y) to `goal` can cost: the tiles between them, or those to a jump and the least from where it lands. Without
   * the jumps the search took the first boat it came to for the best (Rellekka to Neitiznot by way of Jatizso, 241 for 63): the walk to
   * the next one seemed to cost more than the whole way round. Which jumps the player may use is left out: it can only be more.
   */
  const leasts = new Map();
  const leastTo = (goal) => {
    const k = key(goal.x, goal.y, goal.z), end = pointBox(goal.x, goal.y);
    let kept = leasts.get(k);
    // `kept` goes from the least cost up.
    const least = (box) => {
      let cost = apart(box, end);
      for (const jump of kept) {
        if (jump.cost >= cost) break;
        cost = Math.min(cost, jump.cost + apart(box, jump.from));
      }
      return cost;
    };
    if (!kept) {
      kept = [];
      const open = jumps().map((jump) => ({ jump, cost: jump.cost + apart(jump.to, end) }));
      while (open.length) {
        let next = 0;
        for (let i = 1; i < open.length; i++) if (open[i].cost < open[next].cost) next = i;
        const { jump: { from }, cost } = open[next];
        open[next] = open[open.length - 1];
        open.pop();
        // No nearer than without it, from anywhere: most of them, for any one goal.
        if (cost >= least(from) + Math.max(from.maxX - from.minX, from.maxY - from.minY)) continue;
        kept.push({ from, cost });
        for (const other of open) other.cost = Math.min(other.cost, other.jump.cost + apart(other.jump.to, from) + cost);
      }
      if (leasts.size >= LEASTS_KEPT) leasts.delete(leasts.keys().next().value);
      leasts.set(k, kept);
    }
    return (x, y) => least(pointBox(x, y));
  };

  /**
   * The coarse route from `from` to within `goalReach` of `to`: A* over the areas' nodes, the start and goal joined by walking inside
   * their areas, transports only when `usable(transport)`. A generator (yields every `slice` nodes), returning
   * { hops: [{ from, to, via? }], cost, expansions }, null (no way), or { limited: true } when it stopped at `maxNodes`. A hop with `via` is that transport or door; one without is a walk inside
   * one area (or a step across a border).
   *
   * A "no way" covers every node the search reached: given `explored` (a Set), it is filled with them. Given `known` (such a set, from
   * an earlier search to the same goal with the same `usable`), a start whose own nodes are all in it has no way either, answered at
   * once (a bot walks towards its goal while it plans, so it asks again from another tile; review #9192: 8 s every walk).
   */
  function* route(from, to, { goalReach = 1, usable = () => true, slice = Infinity, maxNodes = MAX_NODES, maxNewAreas = MAX_NEW_AREAS, blocked = new Set(), known = null, explored = null } = {}) {
    const cut = (a, b) => blocked.has(a + ">" + b);
    const areaOfKey = (k) => { const n = unkey(k); return areaKey(n.x, n.y, n.z); };
    // An area not built yet is built between yields (each takes a few ms, and a long first route builds dozens), so a search spread over
    // ticks (actions.planRoute) never holds one tick for the lot.
    let fresh = 0;
    const areaOf = function* (k) {
      if (!built.has(k)) {
        fresh += 1;
        if (slice !== Infinity) yield 0;
        if (missing) for (let lacks = missing(boxOf(k)); lacks.length; lacks = missing(boxOf(k))) yield { missing: lacks };
      }
      return area(k);
    };
    const startArea = yield* areaOf(areaKey(from.x, from.y, from.z));
    const startCost = floodIn(from, startArea.box);
    const fromKey = key(from.x, from.y, from.z);
    const ownNodes = [...startCost.keys()].filter((k) => startArea.nodes.has(k));
    // On a transport's own blocked tile (a hole stood in): taken from there, though its node is the tiles beside it.
    const underfoot = getFlag(from.x, from.y, from.z) & BLOCKED
      ? stepsFrom(from.x, from.y, from.z, { getFlag, transportsAt, doorAt: () => null, usable }).filter((s) => s.via && !cut(fromKey, key(s.x, s.y, s.z))) : [];
    // Off a blocked tile over the area's border: the walk goes on there.
    const across = [];
    if (offOnly(from.x, from.y, from.z)) {
      for (const s of walk(from.x, from.y, from.z)) {
        if (inBox(startArea.box, s.x, s.y)) continue;
        const beyond = yield* areaOf(areaKey(s.x, s.y, s.z));
        across.push({ area: beyond, cost: new Map([...floodIn(s, beyond.box)].map(([k, c]) => [k, c + s.cost])) });
      }
    }
    if (known && !blocked.size && !underfoot.length && !across.length && ownNodes.length && ownNodes.every((k) => known.has(k))) return null;
    // Where it may end: the tiles within reach of the goal someone can stand on (in whichever area: a goal by a border is reached from
    // either side), and each node's walk, inside the end's area, to the nearest.
    const toEnd = new Map();
    for (let dx = -goalReach; dx <= goalReach; dx++) {
      for (let dy = -goalReach; dy <= goalReach; dy++) {
        const end = { x: to.x + dx, y: to.y + dy, z: to.z };
        if (missing) yield* areaOf(areaKey(end.x, end.y, end.z)); // its map first: a tile not there yet is not a blocked one
        const endKey = key(end.x, end.y, end.z);
        if (getFlag(end.x, end.y, end.z) & BLOCKED && doorAt(end.x, end.y, end.z) === null) {
          // Nobody walks onto a blocked tile, but stairs may land there: it is a node then, and only itself.
          if ((landing.get(areaKey(end.x, end.y, end.z)) ?? []).some((row) => key(...row.to) === endKey) && !cut(fromKey, endKey)) toEnd.set(endKey, { cost: 0, end });
          continue;
        }
        const endArea = yield* areaOf(areaKey(end.x, end.y, end.z));
        for (const [k, c] of floodIn(end, endArea.box)) {
          if (!endArea.nodes.has(k) && !(k === fromKey && endArea === startArea)) continue;
          if (cut(k, key(end.x, end.y, end.z))) continue;
          if (c < (toEnd.get(k)?.cost ?? Infinity)) toEnd.set(k, { cost: c, end });
        }
        // And from the blocked tiles that lead here: landings, and the start.
        const off = [...endArea.offs].map(([k, reached]) => [k, reached.get(endKey)]);
        if (offOnly(from.x, from.y, from.z)) off.push([fromKey, endArea === startArea ? startCost.get(endKey) : undefined], ...across.filter((a) => a.area === endArea).map((a) => [fromKey, a.cost.get(endKey)]));
        for (const [k, c] of off) if (c !== undefined && !cut(k, endKey) && c < (toEnd.get(k)?.cost ?? Infinity)) toEnd.set(k, { cost: c, end });
      }
    }
    // No tile within reach someone can stand on and walk to from any node: no way, known without searching the map.
    if (!toEnd.size) return null;
    let best = null;
    const direct = toEnd.get(fromKey);
    if (direct) best = { cost: direct.cost, node: null, end: direct.end };
    const least = leastTo(to);
    const estimates = new Map();
    const h = (k) => {
      let estimate = estimates.get(k);
      if (estimate === undefined) {
        const n = unkey(k);
        estimates.set(k, estimate = Math.max(0, least(n.x, n.y) - goalReach));
      }
      return estimate;
    };
    const g = new Map(), parent = new Map(), viaOf = new Map(), closed = new Set();
    const heap = new Heap();
    for (const k of startArea.nodes.keys()) {
      if (!startCost.has(k) || cut(fromKey, k)) continue;
      g.set(k, startCost.get(k));
      heap.push(startCost.get(k) + h(k), k);
    }
    for (const { area: beyond, cost } of across) {
      for (const [k, c] of cost) {
        if (!beyond.nodes.has(k) || cut(fromKey, k) || c >= (g.get(k) ?? Infinity)) continue;
        g.set(k, c);
        heap.push(c + h(k), k);
      }
    }
    for (const s of underfoot) {
      const k = key(s.x, s.y, s.z);
      if (s.cost >= (g.get(k) ?? Infinity)) continue;
      g.set(k, s.cost);
      viaOf.set(k, s.via);
      heap.push(s.cost + h(k), k);
    }
    let expansions = 0;
    while (heap.size) {
      const [f, k] = heap.pop();
      if (best && f >= best.cost) break;
      if (closed.has(k)) continue;
      closed.add(k);
      if (++expansions % slice === 0) yield expansions;
      if (expansions > maxNodes || fresh > maxNewAreas) { if (best) break; return { limited: true, expansions }; }
      const here = g.get(k);
      const finish = toEnd.get(k);
      if (finish && here + finish.cost < (best?.cost ?? Infinity)) best = { cost: here + finish.cost, node: k, end: finish.end };
      const n = unkey(k);
      const nodeArea = yield* areaOf(areaKey(n.x, n.y, n.z));
      for (const e of nodeArea.edges.get(k) ?? []) {
        if ((e.via && !usable(e.via)) || cut(k, e.to)) continue;
        // A walk across an area the player could not cross (route's `blocked` names it "area:<key>"): around it, by its borders.
        if (!e.via && blocked.has("area:" + nodeArea.key) && areaOfKey(e.to) === nodeArea.key) continue;
        const ng = here + e.cost;
        if (closed.has(e.to) || ng >= (g.get(e.to) ?? Infinity)) continue;
        g.set(e.to, ng);
        parent.set(e.to, k);
        if (e.via) viaOf.set(e.to, e.via); else viaOf.delete(e.to);
        heap.push(ng + h(e.to), e.to);
      }
    }
    if (!best) {
      if (explored && !blocked.size) for (const k of closed) explored.add(k);
      return null;
    }
    const chain = [];
    for (let k = best.node; k !== null && k !== undefined; k = parent.get(k)) chain.push(k);
    chain.reverse();
    const hops = [];
    let at = { x: from.x, y: from.y, z: from.z };
    for (const k of chain) {
      const next = unkey(k);
      const via = viaOf.get(k);
      if (at.x !== next.x || at.y !== next.y || at.z !== next.z) hops.push({ from: at, to: next, ...(via ? { via } : {}) });
      at = next;
    }
    if (at.x !== best.end.x || at.y !== best.end.y || at.z !== best.end.z) hops.push({ from: at, to: best.end });
    return { hops, cost: best.cost, expansions };
  }

  return {
    area,
    route,
    floodIn,
    transportsAt,
    size: () => built.size,
    clear: () => built.clear(),
  };
}

/** The box a hop's detail search stays in: the area(s) of its two ends, one tile wider (a step along a border may use it). */
function hopBox(hop) {
  const a = boxOf(areaKey(hop.from.x, hop.from.y, hop.from.z)), b = boxOf(areaKey(hop.to.x, hop.to.y, hop.to.z));
  return { minX: Math.min(a.minX, b.minX) - 1, minY: Math.min(a.minY, b.minY) - 1, maxX: Math.max(a.maxX, b.maxX) + 1, maxY: Math.max(a.maxY, b.maxY) + 1 };
}

/**
 * One hop's tiles after its start: a transport's landing (a stile, stairs, a boat: taken as it is), or the tiles of `detail`'s search
 * (the player's own collision and doors, inside the hop's box). `detail(hop, { box, goalReach })` is a generator returning the steps
 * from hop.from to hop.to, or null.
 */
function* hopSteps(hop, detail) {
  if (hop.via && hop.via.type !== "map-door") return [{ ...hop.to, via: hop.via }];
  const found = yield* detail(hop, { box: hop.box ?? hopBox(hop), goalReach: 0 });
  return found ? found.slice(1) : null;
}

/**
 * A long route: the coarse route over `areas`, then one small detail search per hop, joined into one list of steps from `from`
 * ({ steps, cost, hops }). When the coarse route finds nothing or stops at a bound a caller set, or a hop's detail finds nothing (the
 * player's client sees something the static map does not: a door shut, a loc it was sent), `full()` (the single search) answers
 * instead, told (`full(none)`) whether the coarse map covered everything and has no way: the coarse map is the static map's, so that is
 * the player's answer only where its client sees the same ground. (A goal with no way costs both searches once; the
 * caller remembers the answer, Sdk.PlayerSdk's noRoutes.)
 */
function* planLong({ areas, from, to, goalReach = 1, usable = () => true, slice = Infinity, maxNewAreas = MAX_NEW_AREAS, detail, full, retries = HOP_RETRIES }) {
  const blocked = new Set();
  for (let attempt = 0; attempt <= retries; attempt++) {
    const coarse = yield* areas.route(from, to, { goalReach, usable, slice, maxNewAreas, blocked });
    if (!coarse || coarse.limited) return yield* full(coarse === null && !blocked.size);
    const steps = [{ x: from.x, y: from.y, z: from.z }];
    let failed = null;
    for (const hop of coarse.hops) {
      const part = yield* hopSteps(hop, detail);
      if (!part) { failed = hop; break; }
      steps.push(...part);
    }
    if (!failed) return { steps, cost: coarse.cost, hops: coarse.hops };
    // A hop the player cannot pass (a locked door, a toll, a loc its client was sent): routed around on the coarse map.
    blocked.add(hopKey(failed));
  }
  return yield* full(false);
}

/** The coarse edge a hop took, as route's `blocked` names it. */
// A walk inside one area names the area (every walk across it is likely shut the same way: a bridge, a gate); a door, a transport or a
// step across a border names its edge.
const hopKey = (hop) => {
  const a = areaKey(hop.from.x, hop.from.y, hop.from.z);
  if (!hop.via && a === areaKey(hop.to.x, hop.to.y, hop.to.z)) return "area:" + a;
  return key(hop.from.x, hop.from.y, hop.from.z) + ">" + key(hop.to.x, hop.to.y, hop.to.z);
};

/**
 * Whether a walk from `a` to `b` crosses more than one area on the map as a player sees it (an underground tile counted where it lies
 * under the surface): actions.walkTo walks such a route a hop at a time while it plans the next.
 */
function farApart(a, b) {
  const fold = (y) => (y >= UNDERGROUND_DY ? y - UNDERGROUND_DY : y);
  return Math.max(Math.abs((a.x >> 5) - (b.x >> 5)), Math.abs((fold(a.y) >> 5) - (fold(b.y) >> 5))) > 1;
}

module.exports = { AREA, ENTRANCE_SPACING, areaKey, boxOf, createAreas, farApart, hopBox, hopKey, hopSteps, openAir, planLong };
