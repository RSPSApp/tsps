// Route planning for travel_to: A* over tile collision on every floor, joined by transports
// (doors, stairs, shortcuts, boats ...) from plugins/agent/data/transports.json and closed doors
// found on the map. A transport is an edge from the tile a player clicks it from to where it
// takes them; the walk between transports follows the server's collision.
//
// Pure: collision, doors and which transports may be used are passed in.

// Collision flags, as in RsmodRouteFinding.
const WALL_NORTH_WEST = 0x1;
const WALL_NORTH = 0x2;
const WALL_NORTH_EAST = 0x4;
const WALL_EAST = 0x8;
const WALL_SOUTH_EAST = 0x10;
const WALL_SOUTH = 0x20;
const WALL_SOUTH_WEST = 0x40;
const WALL_WEST = 0x80;
const LOC = 0x100;
const FLOOR_BLOCKED = 0x200000 | 0x40000;
const BLOCKED = LOC | FLOOR_BLOCKED;

// Walls that stop a step into a tile, by the direction of the step.
const STRAIGHT = [
  { dx: 0, dy: 1, wall: WALL_SOUTH },
  { dx: 1, dy: 0, wall: WALL_WEST },
  { dx: 0, dy: -1, wall: WALL_NORTH },
  { dx: -1, dy: 0, wall: WALL_EAST },
];
const DIAGONAL = [
  { dx: 1, dy: 1, corner: WALL_SOUTH_WEST | WALL_SOUTH | WALL_WEST, x: WALL_WEST, y: WALL_SOUTH },
  { dx: -1, dy: 1, corner: WALL_SOUTH_EAST | WALL_SOUTH | WALL_EAST, x: WALL_EAST, y: WALL_SOUTH },
  { dx: 1, dy: -1, corner: WALL_NORTH_WEST | WALL_NORTH | WALL_WEST, x: WALL_WEST, y: WALL_NORTH },
  { dx: -1, dy: -1, corner: WALL_NORTH_EAST | WALL_NORTH | WALL_EAST, x: WALL_EAST, y: WALL_NORTH },
];

// Tiles searched per plan: bounds the cost of proving a goal unreachable.
const MAX_EXPANSIONS = 600000;
const UNDERGROUND_DY = 6400; // underground map squares sit this many tiles north of the ground above them
// A door costs a few steps more than walking past it, so open ways are preferred.
const DOOR_COST = 4;
// The goal tile may itself be blocked (a rock, a counter): this close counts.
const GOAL_REACH = 1;
// goalSealed looks at most at this many tiles back from a goal (about 0.1 s).
const SEALED_TILES = 20000;

const key = (x, y, z) => z * 268435456 + x * 16384 + y;
const unkey = (k) => ({ z: Math.floor(k / 268435456), x: Math.floor(k / 16384) % 16384, y: k % 16384 });
const chebyshev = (a, b) => Math.max(Math.abs(a.x - b.x), Math.abs(a.y - b.y));
// Underground y as the ground above it: a way in or out with no duration of its own (the holy barrier under Paterdomus) costs the
// tiles between its ends, not the 6400 between the two maps, or a route goes round the world to avoid it.
const foldUnderground = (y) => (y >= UNDERGROUND_DY ? y - UNDERGROUND_DY : y);

// Flat arrays, a page per map square and floor: kept as maps of tiles, one search over most of the map held tens of MB, and the bots'
// waiting ones together gigabytes (live 2026-12-23).
const PAGE_TILES = 64 * 64;
const PAGES_KEPT = 512;
const freePages = [];
const slotOf = (x, y) => (x & 63) * 64 + (y & 63);
// The step a tile was reached by: a walk by its direction (1-9), or a door or transport (the search keeps which).
const walkStep = (dx, dy) => (dx + 1) * 3 + dy + 2;
const STEP_VIA = 10;

/** What a search knows of each tile it reached; its pages are used again once it ends (`release`). */
class Tiles {
  constructor() {
    this.pages = new Map();
    this.last = null;
    this.lastId = -1;
  }
  /** The page a tile is on: `cost` (its cost so far + 1, 0 not reached), `done` and `step`, by slotOf. */
  page(x, y, z) {
    const id = (z * 256 + (x >> 6)) * 256 + (y >> 6);
    if (id === this.lastId) return this.last;
    let page = this.pages.get(id);
    if (!page) {
      page = freePages.pop() ?? { cost: new Float64Array(PAGE_TILES), done: new Uint8Array(PAGE_TILES), step: new Uint8Array(PAGE_TILES) };
      this.pages.set(id, page);
    }
    this.lastId = id;
    return this.last = page;
  }
  release() {
    for (const page of this.pages.values()) {
      if (freePages.length >= PAGES_KEPT) break;
      page.cost.fill(0);
      page.done.fill(0);
      page.step.fill(0);
      freePages.push(page);
    }
    this.pages.clear();
    this.last = null;
    this.lastId = -1;
  }
}

/** Binary min-heap of keys by f-score. */
class Heap {
  constructor() {
    this.items = [];
    this.scores = [];
  }
  push(item, score) {
    const { items, scores } = this;
    let index = items.length;
    items.push(item);
    scores.push(score);
    while (index > 0) {
      const up = (index - 1) >> 1;
      if (scores[up] <= score) break;
      items[index] = items[up];
      scores[index] = scores[up];
      index = up;
    }
    items[index] = item;
    scores[index] = score;
  }
  pop() {
    const { items, scores } = this;
    const top = items[0];
    const lastItem = items.pop();
    const lastScore = scores.pop();
    if (items.length > 0) {
      let index = 0;
      for (;;) {
        let child = index * 2 + 1;
        if (child >= items.length) break;
        if (child + 1 < items.length && scores[child + 1] < scores[child]) child += 1;
        if (scores[child] >= lastScore) break;
        items[index] = items[child];
        scores[index] = scores[child];
        index = child;
      }
      items[index] = lastItem;
      scores[index] = lastScore;
    }
    return top;
  }
  get size() {
    return this.items.length;
  }
}

/** Transport rows indexed by the tile they are clicked from. */
function indexTransports(data) {
  const byOrigin = new Map();
  const [from, to, menu, id, ...fields] = data.columns;
  for (const [type, rows] of Object.entries(data.transports)) {
    for (const row of rows) {
      const transport = { type, from: row[0], to: row[1], menu: row[2], id: row[3] };
      fields.forEach((field, index) => {
        if (row[4 + index] != null) transport[field] = row[4 + index];
      });
      const at = key(...transport.from);
      if (!byOrigin.has(at)) byOrigin.set(at, []);
      byOrigin.get(at).push(transport);
    }
  }
  return byOrigin;
}

/**
 * @param from {x, y, z}
 * @param to {x, y, z}
 * @param getFlag (x, y, z) => collision flags; a tile outside the map should report BLOCKED
 * @param transportsAt (x, y, z) => transports clicked from that tile
 * @param doorAt (x, y, z) => a closed door/gate on that tile as a transport-like
 *   { menu, id, object }, or null; used where no transport row crosses the wall
 * @param usable (transport) => true when the route may take it
 * @param goalReach how close to `to` counts as there (0: the exact tile)
 * @param box { minX, minY, maxX, maxY } or null: steps outside it are not taken (a coarse route's hop, TravelAreas)
 * @returns {{ steps: {x, y, z, via?}[], cost, expansions } | null} where `via` is the transport
 *   that reached that step (walks have none)
 */
function planTravel(options) {
  const search = searchTravel(options);
  for (;;) { const next = search.next(); if (next.done) return next.value?.limited ? null : next.value; }
}

/**
 * The tiles one step from (x, y, z), as searchTravel takes them: straight and diagonal walks, a closed door no transport row crosses
 * (door cost), and the transports clicked from that tile (`transports: false` leaves them out). Each `{ x, y, z, cost, via? }`.
 */
function stepsFrom(x, y, z, { getFlag, transportsAt, doorAt = () => null, usable = () => true, transports = true }) {
  const out = [];
  for (const move of STRAIGHT) {
    const nx = x + move.dx;
    const ny = y + move.dy;
    const flag = getFlag(nx, ny, z);
    if (flag & FLOOR_BLOCKED) continue;
    // A closed door blocking its whole tile (a diagonal door, a gate loc) is opened like one in a wall.
    const onTile = (flag & LOC) !== 0;
    if (onTile || flag & move.wall) {
      // Through a wall only by a closed door with no transport row of its own.
      if (transportsAt(x, y, z).some(({ to: [tx, ty, tz] }) => tx === nx && ty === ny && tz === z)) continue;
      const found = onTile ? doorAt(nx, ny, z) : doorAt(nx, ny, z) ?? doorAt(x, y, z);
      const door = found && { ...found, from: [x, y, z], to: [nx, ny, z] };
      if (door && usable(door)) out.push({ x: nx, y: ny, z, cost: DOOR_COST, via: door });
      continue;
    }
    out.push({ x: nx, y: ny, z, cost: 1 });
  }
  for (const move of DIAGONAL) {
    const nx = x + move.dx;
    const ny = y + move.dy;
    if (getFlag(nx, ny, z) & (BLOCKED | move.corner)) continue;
    if (getFlag(nx, y, z) & (BLOCKED | move.x)) continue;
    if (getFlag(x, ny, z) & (BLOCKED | move.y)) continue;
    out.push({ x: nx, y: ny, z, cost: 1 });
  }
  for (const transport of transports ? transportsAt(x, y, z) : []) {
    if (!usable(transport)) continue;
    const [tx, ty, tz] = transport.to;
    const span = chebyshev({ x, y: foldUnderground(y) }, { x: tx, y: foldUnderground(ty) });
    // A door is a step across on one floor. A ladder or staircase (another floor, or straight up or down) is not one,
    // though its folded span can be 0 or 1.
    const door = tz === z && chebyshev({ x, y }, { x: tx, y: ty }) === 1;
    out.push({ x: tx, y: ty, z: tz, cost: Math.max(1, transport.ticks ?? span, door ? DOOR_COST : 0), via: transport });
  }
  return out;
}

/**
 * planTravel as a generator: the same search, yielding after every `slice` expansions (never, by default) so a caller can spread
 * one search over several game ticks. Its return value is planTravel's; `limited` marks a search stopped by `maxExpansions`
 * with tiles still open (unknown, not proven unreachable), on a null result as `{ limited: true }`.
 */
function* searchTravel({ from, to, getFlag, transportsAt, doorAt = () => null, usable = () => true, goalReach = GOAL_REACH, maxExpansions = MAX_EXPANSIONS, slice = Infinity, box = null }) {
  const tiles = new Tiles();
  const via = new Map(); // tile => { transport, from }: the doors and transports taken
  const open = new Heap();
  const start = key(from.x, from.y, from.z);
  // Chebyshev distance, or the distance with underground y folded onto the ground above it (dungeons sit UNDERGROUND_DY north of
  // the ground, so a ladder's two ends share x and, folded, y), whichever is less: both are lower bounds where a ladder costs ticks,
  // not 6400 tiles. Without the fold every step north from beside the Taverley Dungeon ladder looked like progress towards a goal
  // under it, and the search spent its expansions north of the ladder and answered no-route.
  const heuristic = (x, y) => Math.max(Math.abs(x - to.x), Math.min(Math.abs(y - to.y), Math.abs(foldUnderground(y) - foldUnderground(to.y))));
  tiles.page(from.x, from.y, from.z).cost[slotOf(from.x, from.y)] = 1;
  open.push(start, heuristic(from.x, from.y));
  let expansions = 0;
  let found = null;

  try {
    while (open.size > 0 && expansions < maxExpansions) {
      const current = open.pop();
      const { x, y, z } = unkey(current);
      const page = tiles.page(x, y, z), slot = slotOf(x, y);
      if (page.done[slot]) continue;
      page.done[slot] = 1;
      const cost = page.cost[slot] - 1;
      expansions += 1;
      if (expansions % slice === 0) yield expansions;
      // Arrival by the real distance: the folded estimate puts the ground above a dungeon next to it.
      if (z === to.z && Math.max(Math.abs(x - to.x), Math.abs(y - to.y)) <= goalReach) {
        found = { x, y, z, cost };
        break;
      }
      for (const step of stepsFrom(x, y, z, { getFlag, transportsAt, doorAt, usable })) {
        // A hop of a coarse route (TravelAreas) stays inside its areas: `box` { minX, minY, maxX, maxY }.
        if (box && (step.x < box.minX || step.x > box.maxX || step.y < box.minY || step.y > box.maxY)) continue;
        const next = tiles.page(step.x, step.y, step.z), at = slotOf(step.x, step.y);
        if (next.done[at]) continue;
        const tentative = cost + step.cost;
        if (next.cost[at] !== 0 && tentative >= next.cost[at] - 1) continue;
        next.cost[at] = tentative + 1;
        next.step[at] = step.via ? STEP_VIA : walkStep(step.x - x, step.y - y);
        const k = key(step.x, step.y, step.z);
        if (step.via) via.set(k, { transport: step.via, from: current });
        open.push(k, tentative + heuristic(step.x, step.y));
      }
    }
    if (found === null) return open.size > 0 && expansions >= maxExpansions ? { limited: true, expansions } : null;
    const steps = [];
    for (let { x, y, z } = found; ;) {
      const code = tiles.page(x, y, z).step[slotOf(x, y)];
      const taken = code === STEP_VIA ? via.get(key(x, y, z)) : null;
      steps.push({ x, y, z, ...(taken ? { via: taken.transport } : {}) });
      if (code === 0) break;
      if (taken) ({ x, y, z } = unkey(taken.from));
      else { x -= Math.floor((code - 1) / 3) - 1; y -= (code - 1) % 3 - 1; }
    }
    steps.reverse();
    return { steps, cost: found.cost, expansions };
  } finally {
    tiles.release();
  }
}

/**
 * Whether no route from `from` can end within `goalReach` of `to`, proven from the goal's side: every tile that leads there, back over
 * searchTravel's own steps (doors and transports `usable` allows, too), is seen and `from` is not among them. true: proven. false: not
 * known (`from` found, or `maxTiles` reached with tiles still open). Behind a counter or on an island that is a few hundred tiles, where
 * the search from the player's side covers everything it can reach. `arrivalsAt` (x, y, z) => the transports that land on a tile. A
 * generator, as searchTravel: it yields every `slice` tiles.
 */
function* goalSealed({ from, to, getFlag, transportsAt, arrivalsAt, doorAt = () => null, usable = () => true, goalReach = GOAL_REACH, maxTiles = SEALED_TILES, slice = Infinity }) {
  const start = key(from.x, from.y, from.z);
  const seen = new Set();
  const line = [];
  const add = (x, y, z) => { const k = key(x, y, z); if (!seen.has(k)) { seen.add(k); line.push([x, y, z]); } };
  for (let dx = -goalReach; dx <= goalReach; dx++) for (let dy = -goalReach; dy <= goalReach; dy++) add(to.x + dx, to.y + dy, to.z);
  // Where a player can stand to step on: open floor, and a blocked tile only by the door on it, where a transport lands, or at the start.
  const stands = (x, y, z) => !(getFlag(x, y, z) & BLOCKED) || key(x, y, z) === start || doorAt(x, y, z) !== null || arrivalsAt(x, y, z).length > 0;
  for (let i = 0; i < line.length; i++) {
    if (seen.has(start) || i >= maxTiles) return false;
    if (i > 0 && i % slice === 0) yield i;
    const [x, y, z] = line[i];
    for (const { dx, dy } of [...STRAIGHT, ...DIAGONAL]) {
      const nx = x + dx, ny = y + dy;
      if (seen.has(key(nx, ny, z)) || !stands(nx, ny, z)) continue;
      if (stepsFrom(nx, ny, z, { getFlag, transportsAt, doorAt, usable, transports: false }).some((step) => step.x === x && step.y === y)) add(nx, ny, z);
    }
    for (const transport of arrivalsAt(x, y, z)) {
      if (!usable(transport)) continue;
      const [fx, fy, fz] = transport.from;
      add(fx, fy, fz);
      // One that starts on a blocked loc (an Open-first trapdoor) is worked from the tiles beside it.
      if (getFlag(fx, fy, fz) & BLOCKED) for (const { dx, dy } of STRAIGHT) if (stands(fx + dx, fy + dy, fz)) add(fx + dx, fy + dy, fz);
    }
  }
  return !seen.has(start);
}

/**
 * The requirements of a transport a player doesn't meet, as readable reasons, in the
 * Shortest Path table's notation: skills "30 Agility;50 Strength"; items "COINS=30",
 * "AXE=1&MACHETE=1" (all of), "AIR_RUNE=3|DUST_RUNE=3" (any of), a quantity of 0 meaning
 * none held; quests by name; varbits/varps "538=1", ">", "<", "&" (bits set), "@" (a
 * cooldown, not checked); an item alternative UNLOCK_<NAME> is an account unlock (a stored
 * canoe axe, a diary), and WORN_<item group or id> asks for the item worn, not only carried
 * (the beads of the dead at the ancient metal gate). `player` reads the state: level(skill name) (undefined when unknown),
 * count(item ids) carried or worn, worn(item ids), unlocked(name without UNLOCK_; false when the server doesn't track it),
 * questComplete(name), varbit(id), varp(id).
 */
function unmetRequirements(transport, itemGroups, player) {
  const reasons = [];
  const list = (text) => String(text ?? "").split(";").map((entry) => entry.trim()).filter(Boolean);
  for (const entry of list(transport.skills)) {
    const [level, ...name] = entry.split(/\s+/);
    const current = player.level(name.join(" "));
    if (current === undefined) reasons.push(`skill ${entry} (unknown here)`);
    else if (current < Number(level)) reasons.push(entry);
  }
  for (const all of String(transport.items ?? "").replace(/\s+/g, "").toUpperCase().split("&").filter(Boolean)) {
    const met = all.split("|").filter(Boolean).some((option) => {
      const [name, quantity] = option.split("=");
      if (name.startsWith("UNLOCK_")) return player.unlocked(name.slice("UNLOCK_".length)) === true;
      const worn = name.startsWith("WORN_");
      const item = worn ? name.slice("WORN_".length) : name;
      const ids = itemGroups[item] ?? (Number.isInteger(Number(item)) ? [Number(item)] : []);
      const required = Number(quantity) || 0;
      const held = worn ? player.worn(ids) : player.count(ids);
      return required === 0 ? held === 0 : held >= required;
    });
    if (!met) reasons.push(`items ${all}`);
  }
  for (const name of list(transport.quests)) {
    if (!player.questComplete(name)) reasons.push(`quest ${name}`);
  }
  for (const [field, read, label] of [["varbits", player.varbit, "varbit"], ["varps", player.varp, "varp"]]) {
    for (const entry of list(transport[field])) {
      const match = /^(\d+)([=&@<>])(\d+)$/.exec(entry);
      if (!match || match[2] === "@") continue;
      const value = Number(read(Number(match[1])) ?? 0);
      const wanted = Number(match[3]);
      const met = match[2] === "=" ? value === wanted : match[2] === ">" ? value > wanted
        : match[2] === "<" ? value < wanted : (value & wanted) !== 0;
      if (!met) reasons.push(`${label} ${entry} (is ${value})`);
    }
  }
  return reasons;
}

/** The steps split into walks (tile lists) and the transports between them. */
function toLegs(steps) {
  const legs = [];
  let walk = [steps[0]];
  for (const step of steps.slice(1)) {
    if (!step.via) {
      walk.push(step);
      continue;
    }
    if (walk.length > 1) legs.push({ kind: "walk", tiles: walk });
    legs.push({ kind: "transport", transport: step.via, arrive: { x: step.x, y: step.y, z: step.z } });
    walk = [{ x: step.x, y: step.y, z: step.z }];
  }
  if (walk.length > 1) legs.push({ kind: "walk", tiles: walk });
  return legs;
}

// skipWalks: tiles walked either side of an area change, so its enter and leave hooks run on a
// real step; and the shortest stretch worth moving over in one hop instead of walking.
const SKIP_MARGIN = 3;
const MIN_SKIP = 5;

/**
 * A walk leg's tiles split into stretches to skip and stretches to walk, as steps from tiles[0]:
 * `{ skip: i }` moves straight to tiles[i]; `{ walk: i }` walks to it. A walk covers `margin`
 * tiles either side of every change of `areaAt` (an Area's hooks, a multi-combat or wilderness
 * edge) and every tile `unsafe` marks; a skip shorter than `minSkip` is walked instead.
 */
function skipPlan(tiles, { areaAt, unsafe = () => false, margin = SKIP_MARGIN, minSkip = MIN_SKIP }) {
  const last = tiles.length - 1;
  const areas = tiles.map(areaAt);
  const walk = tiles.map(unsafe);
  for (let i = 1; i <= last; i++) {
    if (areas[i] === areas[i - 1]) continue;
    for (let j = Math.max(0, i - margin); j <= Math.min(last, i + margin - 1); j++) walk[j] = true;
  }
  const steps = [];
  for (let at = 0; at < last;) {
    let end = at + 1;
    const skipping = !walk[end];
    while (end < last && !walk[end + 1] === skipping) end++;
    const kind = skipping && end - at >= minSkip ? "skip" : "walk";
    const previous = steps[steps.length - 1];
    if (kind === "walk" && previous && "walk" in previous) previous.walk = end;
    else steps.push({ [kind]: end });
    at = end;
  }
  return steps;
}

module.exports = { planTravel, searchTravel, goalSealed, SEALED_TILES, stepsFrom, toLegs, indexTransports, unmetRequirements, skipPlan, key, BLOCKED };
