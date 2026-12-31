"use strict";

// Where to stand against several monsters at once, as a player who knows how they walk works it out: from each tile near by it looks some
// ticks ahead, who comes up, who gets a clear line, whose turn falls together with whose, and takes the tile where the least of it gets
// past one prayer while there is still something to shoot at. All of it from what is on screen and the map.

const LOOK_AHEAD_TICKS = 14;
/** How far it goes for the tiles round something to stand behind, and how near to that those are. */
const COVER_WITHIN_TILES = 14;
const BY_COVER_TILES = 2;
/** How far it goes for any other better tile, and how many tiles it runs in a tick. */
const WITHIN_TILES = 5;
const STRIDE = 2;
const ALL_BUT_BESIDE_TILES = 3;
/** What a hit takes on average of the hardest it could, with its misses. */
const HIT_SHARE = 0.3;
/** How often a prayer picked blind is the wrong one. */
const GUESS_SHARE = 0.5;
/** How likely one that is ready and has the player under it is to have shuffled off by the next tick, and to strike from right beside. */
const SHUFFLE_SHARE = 1;
/** How much worse a blow is that the player might not live through. */
const DEADLY = 3;
/** What a shot of the player's takes off, what it is worth in hitpoints of its own, and by how much another tile has to be better. */
const SHOT_DAMAGE = 12;
const SHOT_WORTH = 7;
/** What is left of that against one that another heals as fast as it is shot. */
const HEALED_SHARE = 0.1;
const STAY_BONUS = 4;
const STEP_COST = 0.3;
const SHOOTS_FROM = 15;

const key = (x, y) => x * 16384 + y;
/** A tile within its 256 by 256: two of them still fit a number exactly. */
const short = (x, y) => (x & 255) * 256 + (y & 255);
const near = (value, from, size) => Math.min(Math.max(value, from), from + size - 1);
const gap = (body, x, y) => Math.max(Math.abs(x - near(x, body.x, body.size)), Math.abs(y - near(y, body.y, body.size)));
const atCorner = (body, x, y) => near(x, body.x, body.size) !== x && near(y, body.y, body.size) !== y;

/** The map as asked for once: which tiles are blocked and between which there is a clear line. A support that falls makes it a new one. */
function mapOf({ blocked, clear }) {
  const tiles = new Map();
  const lines = new Map();
  const remember = (store, id, ask) => {
    let known = store.get(id);
    if (known === undefined) store.set(id, known = ask());
    return known;
  };
  return {
    blocked: (x, y) => remember(tiles, key(x, y), () => blocked({ x, y })),
    clear: (x, y, toX, toY) => remember(lines, short(x, y) * 65536 + short(toX, toY), () => clear({ x, y }, { x: toX, y: toY })),
  };
}

const SIDES = [[0, 1], [1, 0], [0, -1], [-1, 0]];

/** Every tile it can run to within reach, with the tiles on the way there. */
function ways(map, me, within = WITHIN_TILES) {
  const found = new Map([[key(me.x, me.y), { x: me.x, y: me.y, steps: 0, from: null }]]);
  const open = [found.get(key(me.x, me.y))];
  for (let at = open.shift(); at; at = open.shift()) {
    if (at.steps >= within) continue;
    for (const [dx, dy] of [[-1, 0], [1, 0], [0, -1], [0, 1], [-1, -1], [1, -1], [-1, 1], [1, 1]]) {
      const x = at.x + dx, y = at.y + dy;
      if (found.has(key(x, y)) || map.blocked(x, y) || (dx && dy && (map.blocked(x, at.y) || map.blocked(at.x, y)))) continue;
      const tile = { x, y, steps: at.steps + 1, from: at };
      found.set(key(x, y), tile);
      open.push(tile);
    }
  }
  return [...found.values()];
}

/** Whether a body fits on a tile: free of the map and of the other bodies. */
function fits(map, bodies, body, x, y) {
  for (let dx = 0; dx < body.size; dx++) for (let dy = 0; dy < body.size; dy++) if (map.blocked(x + dx, y + dy)) return false;
  return bodies.every((other) => other === body || body.ghost || other.ghost || other.appears > 0 || x >= other.x + other.size || other.x >= x + body.size || y >= other.y + other.size || other.y >= y + body.size);
}

/** Whether it can strike a player on the tile from where it stands. */
function strikes(map, body, x, y) {
  const tiles = gap(body, x, y);
  if (tiles === 0) return false;
  if (tiles === 1 && (body.uses === "melee" || body.close) && !atCorner(body, x, y)) return true;
  // One whose shots are told ahead is prayed against as they come.
  if (body.told) return false;
  if (body.uses === "melee" || tiles > body.range) return false;
  // The game looks from the player's tile, whoever it is that strikes.
  return map.clear(x, y, near(x, body.x, body.size), near(y, body.y, body.size));
}

/** Where a body of its size wants to stand beside a player on the tile: the side it is on, as the game has every monster walk. */
function beside(body, x, y) {
  const { size } = body;
  const sum = body.x - x + body.y - y;
  const apart = body.x - x - (body.y - y);
  const clamp = (value) => Math.max(-(size - 1), Math.min(0, value));
  if (apart < 0 && sum < 1 - size) return { x: x - size, y: y + (sum >= -size ? Math.min(sum + size, 0) : apart > -size ? -(size + apart) : 0) };
  if (sum >= 1 - size && apart <= 0) return { x: x + (apart >= -1 ? Math.min(apart + 1, 0) : sum < 1 ? clamp(sum - 1) : 0), y: y + 1 };
  if (apart > 0 && sum > 1 - size) return { x: x + 1, y: y + (apart <= 1 ? 1 - apart : sum < 1 ? clamp(sum - 1) : 0) };
  return { x: x + (sum > -size ? Math.min(sum + size, 0) : apart < size ? clamp(apart - size) : 0), y: y - size };
}

/** One tick of its walk to the player: slanted, else along x, else along y; what stands in the way it does not walk round. */
function step(map, bodies, body, x, y) {
  const to = gap(body, x, y) === 0 ? { x: body.x - 1, y: body.y } : beside(body, x, y);
  const dx = Math.sign(to.x - body.x);
  const dy = Math.sign(to.y - body.y);
  for (const [sx, sy] of [[dx, dy], [dx, 0], [0, dy]]) {
    if ((!sx && !sy) || !fits(map, bodies, body, body.x + sx, body.y + sy)) continue;
    body.x += sx;
    body.y += sy;
    return;
  }
}

/** One tick of the walk of one that runs to a side of the player of its own (`side`), round and through whatever is there. */
function toSide(map, body, x, y) {
  const own = { x: x + body.side[0], y: y + body.side[1] };
  const free = [own, ...SIDES.map(([dx, dy]) => ({ x: x + dx, y: y + dy }))].find((tile) => !map.blocked(tile.x, tile.y));
  if (!free) return;
  for (let n = 0; n < body.runs; n++) {
    body.x += Math.sign(free.x - body.x);
    body.y += Math.sign(free.y - body.y);
  }
}

/** One tick of a body's walk; whether it moved. */
function walks(map, bodies, body, x, y, reached) {
  const { x: fromX, y: fromY } = body;
  // One whose blows are told by its wind-up shoots from afar all the same, and comes no nearer to do so.
  if (body.told && strikes(map, { ...body, told: false }, x, y)) return false;
  if (body.side) toSide(map, body, x, y);
  else if (!reached) step(map, bodies, body, x, y);
  return body.x !== fromX || body.y !== fromY;
}

/**
 * Whether a body strikes this tick, its count taken one further. One that aims first (`aims` ticks) must have the player before it as it begins; from then on
 * its shot comes, wherever the player goes.
 */
function strikesNow(body, sees) {
  if (body.aims && !body.aimed) {
    if (body.waits > body.aims) body.waits -= 1;
    else if (sees()) {
      body.aimed = true;
      body.waits = body.aims - 1;
    }
    return false;
  }
  if (body.waits > 0) {
    body.waits -= 1;
    return false;
  }
  if (!body.aims) return sees();
  body.aimed = false;
  return true;
}

/** What a body whose turn it is does, into `landing` (the most each style deals this tick). */
function strikeOf(body, moved, beside, landing) {
  body.waits = body.every - 1;
  // One that runs up misses the turn it is still moving on, and one that has just caught sight of the player only winds up.
  if (body.skips && moved) return;
  if (body.spots) {
    body.spots = false;
    return;
  }
  if (!body.orbs) {
    landing[beside ? body.close : body.uses] += body.hits;
    return;
  }
  landing[body.orbs[0]] += body.hits;
  body.volley = body.orbs.slice(1);
}

/** The parts of one that breaks up in `after` ticks: a slanted row over where it stood. */
const parts = (body, after) => body.splits.into.map((part, index, { length }) => ({ ...part, x: body.x + length - 1 - index, y: body.y + length - 1 - index, appears: after }));

/** What the player on a tile has a clear shot at, the first to shoot first. */
function shotFrom(map, bodies, at, reach) {
  let best = null;
  for (const body of bodies) {
    const tiles = gap(body, at.x, at.y);
    if (body.appears > 0 || body.leave || tiles === 0 || tiles > reach || (best && best.order <= body.order)) continue;
    if (map.clear(at.x, at.y, near(at.x, body.x, body.size), near(at.y, body.y, body.size))) best = body;
  }
  return best;
}

/** What going to a tile and standing there costs over the next ticks: what gets past one prayer, less what the player shoots meanwhile. */
function costOf(map, foes, tile, { reach, waits = 0, every = 4, bad = null, shot = SHOT_DAMAGE, worth = SHOT_WORTH, share = HIT_SHARE, hitpoints = Infinity }, now = false) {
  const weigh = (hits) => hits * share * (hits >= hitpoints ? DEADLY : 1);
  const path = [];
  for (let at = tile; at; at = at.from) path.unshift(at);
  let bodies = foes.map((foe) => ({ ...foe }));
  let cost = tile.steps * STEP_COST;
  let mine = waits;
  // A shot that is ready goes out before it leaves, unless it goes `now`.
  const leaves = !now && mine <= 0 && path.length > 1 && shotFrom(map, bodies, path[0], reach) ? 1 : 0;
  const where = (tick) => path[Math.min(path.length - 1, Math.max(0, tick - leaves) * STRIDE)];
  for (let tick = 1; tick <= LOOK_AHEAD_TICKS; tick++) {
    const at = where(tick);
    const before = where(tick - 1);
    const landing = { melee: 0, ranged: 0, magic: 0 };
    for (const body of bodies) {
      if (body.appears > 0) {
        body.appears -= 1;
        continue;
      }
      if (body.still) continue;
      if (body.volley?.length) landing[body.volley[0]] += body.hits;
      body.volley = body.volley?.slice(1);
      if (body.close && body.waits <= 0 && gap(body, before.x, before.y) === 0) {
        cost += weigh(body.hits) * (body.close === body.uses ? 0 : GUESS_SHARE) * SHUFFLE_SHARE;
        continue;
      }
      const reached = strikes(map, body, before.x, before.y);
      const moved = walks(map, bodies, body, before.x, before.y, reached);
      if (strikesNow(body, () => reached || strikes(map, body, before.x, before.y))) {
        const beside = body.close && gap(body, before.x, before.y) === 1;
        strikeOf(body, moved, beside, landing);
        // Next to one that does both there is no telling which it will be.
        if (beside && body.close !== body.uses) cost += weigh(body.hits) * GUESS_SHARE;
      }
    }
    // One that reads the prayer guesses when it is shown one against a blow.
    if (landing.melee > Math.max(landing.ranged, landing.magic)) for (const body of bodies) if (body.reads && body.waits === body.reads - 1) cost += weigh(body.hits) * GUESS_SHARE;
    if (bad) cost += bad(at.x, at.y, tick);
    // One prayer takes the worst of it.
    cost += weigh(landing.melee + landing.ranged + landing.magic - Math.max(landing.melee, landing.ranged, landing.magic));
    mine -= 1;
    if (mine >= 0 || at !== before) continue;
    const target = shotFrom(map, bodies, at, reach);
    if (!target) continue;
    mine = every - 1;
    cost -= target.healed ? worth * HEALED_SHARE : worth * (target.prize ?? 1);
    target.hitpoints -= shot;
    if (target.hitpoints <= 0) bodies = [...bodies.filter((body) => body !== target), ...(target.splits ? parts(target, target.splits.after) : [])];
  }
  return cost;
}

/** What each style deals at most next tick to a player who is on the tile now, and the style to pray against for it (null with nothing coming). */
function nextBlow(map, foes, me) {
  const bodies = foes.map((foe) => ({ range: SHOOTS_FROM, ...foe }));
  // Of two that hit as hard the first here is prayed against: what one who shoots is dressed for the least.
  const landing = { magic: 0, ranged: 0, melee: 0 };
  for (const body of bodies) {
    if (body.appears > 0 || body.still) continue;
    if (body.volley?.length) landing[body.volley[0]] += body.hits;
    const reached = strikes(map, body, me.x, me.y);
    const moved = walks(map, bodies, body, me.x, me.y, reached);
    if (strikesNow(body, () => reached || strikes(map, body, me.x, me.y))) strikeOf(body, moved, body.close && gap(body, me.x, me.y) === 1, landing);
  }
  const [style] = Object.keys(landing).sort((a, b) => landing[b] - landing[a]);
  if (landing[style] > 0) return { landing, style };
  // One that is loaded and all but beside it may find a way there that this did not see: a prayer against it costs next to nothing.
  const [close] = foes.filter((foe) => foe.uses === "melee" && !foe.still && !(foe.appears > 0) && foe.waits <= 0 && gap(foe, me.x, me.y) <= ALL_BUT_BESIDE_TILES)
    .sort((a, b) => b.hits - a.hits);
  return { landing, style: close ? "melee" : null };
}

/**
 * The tile to stand on (`now`: at once, a ready shot or not), or null to stay. `foes`: `{ x, y, size, order, hitpoints, uses, close?, range?, waits, every, hits, still?, healed?, leave?, prize? }`, `prize` how many times
 * as much a shot at it is worth; `reach`: how far the
 * player's weapon does, `waits` and `every`: when its next shot is and the ticks between two; `held`: the tile it is on its way to; `covers`: what there
 * is to stand behind, `{ x, y, size }`; `bad`: what being on a tile so many ticks from now costs; `shot` and `worth`: what a
 * shot takes off, and what it is worth in hitpoints of the player's own; `share`: how much of the hardest a hit takes
 * on average; `within`: how far it looks.
 */
function choose(map, me, foes, { reach, waits = 0, every = 4, held = null, covers = [], bad = null, shot = SHOT_DAMAGE, worth = SHOT_WORTH, share = HIT_SHARE, within = WITHIN_TILES }) {
  const bodies = foes.map((foe) => ({ range: SHOOTS_FROM, ...foe }));
  const how = { reach, waits, every, bad, shot, worth, share, hitpoints: me.hitpoints };
  const here = held ?? me;
  let best = null;
  const byCover = ({ x, y }) => covers.some((cover) => gap(cover, x, y) <= BY_COVER_TILES);
  for (const tile of ways(map, me, covers.length ? COVER_WITHIN_TILES : within)) {
    if (tile.steps > within && !byCover(tile)) continue;
    const cost = costOf(map, bodies, tile, { ...how, reach, waits }) - (tile.x === here.x && tile.y === here.y ? STAY_BONUS : 0);
    if (!best || cost < best.cost) best = { x: tile.x, y: tile.y, cost, tile };
  }
  if (!best || (best.x === me.x && best.y === me.y)) return null;
  // Whether it is worth leaving a shot that is ready for later.
  best.now = bad !== null && waits <= 0 && costOf(map, bodies, best.tile, how, true) + STAY_BONUS < costOf(map, bodies, best.tile, how);
  return best;
}

module.exports = { WITHIN_TILES, choose, nextBlow, gap, parts, costOf, beside, shotFrom, mapOf, ways, strikes, step };
