"use strict";

// Getting past guards who walk fixed rounds: the way to a tile on which none of them ever sees it, planned tick by tick from where each
// guard is on its round. Pure: the walk map, the rounds and the guards' eyes are passed in.

const keyOf = (x, y) => `${x},${y}`;

/** Every tile of a round, one a tick, from its corners in walking order. */
function lapOf(corners) {
  const tiles = [];
  corners.forEach(([fromX, fromY], index) => {
    const [toX, toY] = corners[(index + 1) % corners.length];
    for (let x = fromX, y = fromY; x !== toX || y !== toY; x += Math.sign(toX - x), y += Math.sign(toY - y)) tiles.push([x, y]);
  });
  return tiles;
}

/** What a guard sees at each tick of its round: its own tile and `sight` tiles ahead of its last step, as far as `clear(from, to)` lets it. */
function eyesOf(lap, sight, clear) {
  return lap.map(([x, y], index) => {
    const [beforeX, beforeY] = lap[(index + lap.length - 1) % lap.length];
    const [dx, dy] = [x - beforeX, y - beforeY];
    const seen = [keyOf(x, y)];
    for (let ahead = 1; ahead <= sight; ahead++) {
      const to = { x: x + dx * ahead, y: y + dy * ahead };
      if (clear(to, { x, y })) seen.push(keyOf(to.x, to.y));
    }
    return seen;
  });
}

/**
 * Where on its round a guard is that stands on `now` and came from `before` (null when only seen once): -1 when that cannot be told. On a
 * round that takes the same step twice (a figure of eight) it is told by `last`, its place the tick before.
 */
function phaseOf(lap, now, before, last = -1) {
  const on = (tile, [x, y]) => tile && tile.x === x && tile.y === y;
  const found = lap.flatMap((tile, index) => (on(now, tile) && on(before, lap[(index + lap.length - 1) % lap.length]) ? [index] : []));
  if (found.length < 2) return found[0] ?? -1;
  return last >= 0 && found.includes((last + 1) % lap.length) ? (last + 1) % lap.length : -1;
}

/**
 * The tiles to stand on, tick after tick from `from` (now) to one of `goals`, unseen by every guard; null when there is no such way within
 * `horizon` ticks. `walk` is queries.walkMap's; `guards` are `{ eyes, phase }`. A guard is reckoned with where it is and where it was the tick
 * before, whichever of them moves first; `run` takes two steps a tick, and the last tile stays unseen for `linger` ticks more.
 */
function unseenWay({ from, goals, walk, guards, run = true, horizon = 200, linger = 3 }) {
  const names = Object.keys(walk);
  const index = new Map(names.map((name, i) => [name, i]));
  const start = index.get(keyOf(from.x, from.y));
  if (start === undefined) return null;
  const near = names.map((name) => walk[name].map(({ x, y }) => index.get(keyOf(x, y))).filter((i) => i !== undefined));
  const moves = near.map((steps, i) => [...new Set([i, ...steps, ...(run ? steps.flatMap((step) => near[step]) : [])])]);
  const seenAt = [];
  const watched = (tick) => {
    if (seenAt[tick]) return seenAt[tick];
    const seen = new Uint8Array(names.length);
    for (const { eyes, phase } of guards) {
      for (const at of [phase + tick - 1, phase + tick]) for (const name of eyes[(at + eyes.length) % eyes.length]) if (index.has(name)) seen[index.get(name)] = 1;
    }
    return (seenAt[tick] = seen);
  };
  const wanted = new Set(goals.map(({ x, y }) => index.get(keyOf(x, y))));
  const cameFrom = [new Int32Array(names.length).fill(-1)];
  cameFrom[0][start] = start;
  let open = [start];
  for (let tick = 0; tick <= horizon; tick++) {
    const end = open.find((i) => wanted.has(i) && Array.from({ length: linger }, (_, more) => watched(tick + more + 1)[i]).every((seen) => !seen));
    if (end !== undefined) {
      const way = [];
      for (let at = end, back = tick; back >= 0; at = cameFrom[back][at], back--) way.unshift(at);
      return way.map((i) => { const [x, y] = names[i].split(",").map(Number); return { x, y }; });
    }
    const reached = new Int32Array(names.length).fill(-1);
    const next = [];
    const seen = watched(tick + 1);
    for (const at of open) {
      for (const to of moves[at]) {
        if (seen[to] || reached[to] >= 0) continue;
        reached[to] = at;
        next.push(to);
      }
    }
    if (!next.length) return null;
    cameFrom.push(reached);
    open = next;
  }
  return null;
}

module.exports = { eyesOf, lapOf, phaseOf, unseenWay };
