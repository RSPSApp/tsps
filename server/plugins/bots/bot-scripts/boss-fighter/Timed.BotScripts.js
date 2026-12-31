"use strict";

// The way over a floor on which things come up and go again: a search over tiles and ticks, that waits, goes round or runs
// through before it comes. Pure functions over the cues a player noticed (Cues.BotScripts).

const STEPS = [-1, 0, 1].flatMap((dx) => [-1, 0, 1].map((dy) => [dx, dy])).filter(([dx, dy]) => dx || dy);
/** How far ahead it looks, and how long a tile has to stay as it is for a player to work there. */
const AHEAD_TICKS = 24;
const STAY_TICKS = 3;

const keyOf = (x, y) => `${x},${y}`;

/** What the player knows of the floor: whether a tile hurts on a tick. What lands on a tick can come before that tick's step, so the tick before counts too. */
function dangers(memory, now) {
  const known = memory.falling.filter((shower) => shower.noticedAt <= now);
  return (key, tick) => memory.pools.has(key) || known.some((shower) => tick >= shower.landsAt - 1 && tick <= shower.until && shower.tiles.has(key));
}

/** Whether a tile stays harmless for the next few ticks. */
function safeFor(memory, { x, y }, now, ticks = STAY_TICKS) {
  const hurts = dangers(memory, now);
  for (let tick = now + 1; tick <= now + ticks; tick++) if (hurts(keyOf(x, y), tick)) return false;
  return true;
}

/** The tiles a tick of running gets to from one: two steps, not cutting a corner. */
function reachedFrom(x, y, open) {
  const reached = new Map([[keyOf(x, y), [x, y]]]);
  const ring = [[x, y]];
  for (let step = 0; step < 2; step++) {
    for (const [ax, ay] of ring.splice(0)) for (const [dx, dy] of STEPS) {
      const [bx, by] = [ax + dx, ay + dy];
      const key = keyOf(bx, by);
      if (reached.has(key) || !open(bx, by) || (dx && dy && (!open(ax, by) || !open(bx, ay)))) continue;
      reached.set(key, [bx, by]);
      ring.push([bx, by]);
    }
  }
  return [...reached.values()];
}

/**
 * Where to be after the coming tick to get to one of the `goals` (keys) soonest without being hurt on the way; with none that can be
 * reached, to somewhere that stays harmless. The player's own tile means wait; null that every way hurts.
 */
function step(memory, { me, goals, now, open }) {
  const hurts = dangers(memory, now);
  const stays = (key, tick) => {
    for (let t = tick; t < tick + STAY_TICKS; t++) if (hurts(key, t)) return false;
    return true;
  };
  let edge = new Map([[keyOf(me.x, me.y), { x: me.x, y: me.y, first: null }]]);
  let refuge = null;
  for (let ahead = 1; ahead <= AHEAD_TICKS && edge.size; ahead++) {
    const next = new Map();
    const tick = now + ahead;
    for (const at of edge.values()) for (const [x, y] of reachedFrom(at.x, at.y, open)) {
      const key = keyOf(x, y);
      if (next.has(key) || hurts(key, tick)) continue;
      const first = at.first ?? { x, y };
      if (goals.has(key) && stays(key, tick)) return first;
      if (!refuge && stays(key, tick)) refuge = first;
      next.set(key, { x, y, first });
    }
    edge = next;
  }
  return refuge ?? null;
}

module.exports = { step, safeFor };
