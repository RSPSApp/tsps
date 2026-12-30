"use strict";

// Where the Hallowed Sepulchre's traps hurt on which tick, and the way past them: a search over the next ticks for the steps that get
// nearest to the way on without being caught. Every trap keeps its own time from the floor's start (`sdk.data`'s floors); only which
// lanes a crossbow shoots down is seen, not known.

/** How far ahead it looks, and how many of the best places it keeps for each of those ticks. */
const AHEAD = 14;
const KEEP = 60;
/** What being caught costs, in ticks of running: the way back from the last safe spot and the fall itself; being stunned; and a strange tile that pushes back. */
const CAUGHT = 25;
const STUNNED = 5;
const PUSHED = { back: 6, on: 2 };
/** A strange tile only takes who stays on it: running over one is nearly free. */
const PASSING = 0.05;
/** How often a bolt catches one it was not yet shot at: on the tick it is shot always, on its next one less, later hardly ever, as it shows. */
const DODGE_FAILS = [1, 0.25, 0.05];
const TILES_A_TICK = 2;
const BLOCK = 3;

const key = (x, y, z) => `${x},${y},${z}`;
const mod = (value, by) => ((value % by) + by) % by;

/** The floor's traps by the tiles they reach: for each tile, what tells how likely one caught there on a tick is. */
function trapMap(floor, facts) {
  const at = new Map();
  const add = (x, y, z, trap) => { const id = key(x, y, z); if (!at.has(id)) at.set(id, []); at.get(id).push(trap); };
  const [from, until] = facts.burns;
  for (const { tiles, period, readies } of floor.fires) {
    for (const [x, y, z] of tiles) {
      const on = (tick, first, last) => readies.some((ready) => { const turn = mod(tick - ready, period); return turn >= first && turn <= last; });
      add(x, y, z, { stands: (tick) => (on(tick, from, from) ? 1 : 0), enters: (tick) => (on(tick, from, until) ? 1 : 0) });
    }
  }
  for (const statue of floor.bolts) {
    const chance = statue.fired / statue.lanes.length;
    for (const lane of statue.lanes) {
      const [x, y, z] = lane.at;
      for (let far = 1; far <= statue.distance; far++) {
        // On its first tick it is `first` tiles out, then `step` more each tick, over every tile on the way.
        const passes = far <= statue.first ? [0] : [];
        for (let leg = 1, start = statue.first; start < statue.distance; leg++, start += statue.step) if (far >= start && far <= start + statue.step) passes.push(leg);
        const likely = (tick, seen) => passes.reduce((most, leg) => {
          const born = tick - leg;
          if (mod(born - facts.leaves - statue.ready, statue.period) !== 0) return most;
          // One already in the air shows, if it is near enough; one that is not will in time to step aside, except right at the bow.
          const known = seen(lane, Math.min(statue.distance, statue.first + statue.step * (seen.now - born)), born);
          return Math.max(most, known ?? chance * (DODGE_FAILS[leg] ?? DODGE_FAILS.at(-1)));
        }, 0);
        add(x + lane.way[0] * far, y + lane.way[1] * far, z, { stands: likely, enters: likely });
      }
    }
  }
  for (const { at: [x, y, z], way: [dx, dy], path, period, ready } of floor.swords) {
    const reaches = new Map();
    path.forEach((off, turn) => {
      const before = turn === 0 ? BLOCK : path[turn - 1];
      for (let out = Math.min(before, off); out <= Math.max(before, off); out++) {
        for (let i = 0; i < BLOCK; i++) {
          for (let j = 0; j < BLOCK; j++) {
            const id = key(x + dx * out + i, y + dy * out + j, z);
            if (!reaches.has(id)) reaches.set(id, { stands: new Set(), enters: new Set() });
            reaches.get(id).stands.add(turn);
            if (out === off) reaches.get(id).enters.add(turn);
          }
        }
      }
    });
    const turnOf = (tick) => mod(tick - ready, period) - facts.leaves;
    for (const [id, { stands, enters }] of reaches) {
      const [tx, ty, tz] = id.split(",").map(Number);
      add(tx, ty, tz, { stands: (tick) => (stands.has(turnOf(tick)) ? 1 : 0), enters: (tick) => (enters.has(turnOf(tick)) ? 1 : 0) });
    }
  }
  const stuns = new Map();
  for (const { tiles, period, start } of floor.lightning) for (const tile of tiles) stuns.set(key(...tile), (tick) => mod(tick - start, period) === facts.strikes);
  const pads = new Map(floor.pads.map(({ at: tile, forward }) => [key(...tile), forward ? PUSHED.on : PUSHED.back]));
  return { at, stuns, pads };
}

/** Steps from every tile of a plane to the nearest of `goals`, over the walking map (`steps(id)`: the tiles one step away). */
function distances(goals, steps) {
  const far = new Map(goals.map(({ x, y }) => [`${x},${y}`, 0]));
  for (const [id, done] of far) for (const { x, y } of steps(id)) if (!far.has(`${x},${y}`)) far.set(`${x},${y}`, done + 1);
  return far;
}

/** Where a run can bring one in a tick, with the tiles passed on the way. */
function runs(at, steps) {
  const found = new Map([[`${at.x},${at.y}`, []]]);
  let edge = [at];
  for (let leg = 1; leg <= TILES_A_TICK; leg++) {
    const next = [];
    for (const from of edge) {
      for (const to of steps(`${from.x},${from.y}`)) {
        const id = `${to.x},${to.y}`;
        if (found.has(id)) continue;
        found.set(id, [...found.get(`${from.x},${from.y}`), to]);
        next.push(to);
      }
    }
    edge = next;
  }
  return found;
}

/**
 * The tile to run to this tick (its own to stand): the first step of the likeliest way on. `tick` is the floor's tick now, `far` the steps
 * left from every tile, `seen(lane, out, born)` whether a bolt shot on that tick flies so far out on that lane, or null while that cannot be seen.
 */
function nextStep(traps, { me, z, tick, far, steps, seen }) {
  const risk = (kind, x, y, when) => (traps.at.get(key(x, y, z)) ?? []).reduce((most, trap) => Math.max(most, trap[kind](when, seen)), 0);
  let ways = [{ x: me.x, y: me.y, first: null, cost: 0 }];
  for (let ahead = 1; ahead <= AHEAD; ahead++) {
    const when = tick + ahead;
    const next = new Map();
    for (const way of ways) {
      if (far.get(`${way.x},${way.y}`) === 0) {
        // There: the obstacle takes it out of the traps' reach.
        const id = `${way.x},${way.y}`;
        if (!next.has(id) || next.get(id).cost > way.cost) next.set(id, way);
        continue;
      }
      const stunned = traps.stuns.get(key(way.x, way.y, z))?.(when) ? STUNNED : 0;
      for (const [id, passed] of runs(way, steps)) {
        const to = passed.at(-1) ?? way;
        if (!far.has(id)) continue;
        const caught = passed.length ? Math.max(...passed.map((tile) => risk("enters", tile.x, tile.y, when))) : risk("stands", way.x, way.y, when);
        const cost = way.cost + stunned + caught * CAUGHT + (traps.pads.get(key(to.x, to.y, z)) ?? 0) * (passed.length ? PASSING : 1) + 1;
        const known = next.get(id);
        if (!known || known.cost > cost) next.set(id, { x: to.x, y: to.y, first: way.first ?? { x: to.x, y: to.y }, cost });
      }
    }
    const worth = (way) => way.cost + far.get(`${way.x},${way.y}`) / TILES_A_TICK;
    ways = [...next.values()].sort((a, b) => worth(a) - worth(b)).slice(0, KEEP);
  }
  return ways[0]?.first ?? { x: me.x, y: me.y };
}

module.exports = { trapMap, distances, nextStep };
