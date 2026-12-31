"use strict";

// Outrunning a beam that a boss sweeps round its middle after the player (`beam`: the animations that sweep it, the graphic on the
// tiles it burns, its middle and how it turns). It takes a step a tick towards the player, the short way round, so whoever keeps
// running round close to the boss stays ahead of it. Pure functions over plain data, like the cues (Cues.BotScripts).

const Cues = require("./Cues.BotScripts");

/** How many ticks ahead a run is thought out, and how many tiles a tick of running covers. */
const AHEAD_TICKS = 7;
const RUN_TILES = 2;
/** So many of the likeliest runs are followed on from each tick. */
const RUNS = 160;
/** What being caught costs, what something falling on the player costs next to that, and how near the beam is too near for comfort. */
const CAUGHT = 100;
const FALLS = 50;
const ROOM_DEGREES = 60;
const NEIGHBOURS = [-1, 0, 1].flatMap((dx) => [-1, 0, 1].map((dy) => [dx, dy])).filter(([dx, dy]) => dx || dy);

/** Degrees clockwise from north, from the middle the beam turns round. */
const bearing = ({ centre }, { x, y }) => (Math.atan2(x - centre.x, y - centre.y) * 180 / Math.PI + 360) % 360;
/** How far one bearing is clockwise of another: -180 up to 180. */
const between = (from, to) => ((to - from + 540) % 360) - 180;
/** Its directions lie `step` degrees apart from `first` on: the one nearest a bearing, of two as near the anticlockwise one. */
const nearest = ({ first, step }, degrees) => (first + step * Math.ceil((degrees - first) / step - 0.5) + 360) % 360;

/** Where it burns next: a step from where it does now towards the player, or on where it is. */
function turned(beam, from, at) {
  const to = between(from, nearest(beam, bearing(beam, at)));
  if (Math.abs(to) < beam.step / 2) return from;
  return (from + (to > 0 ? beam.step : -beam.step) + 360) % 360;
}

/** The direction that burns, from the tiles the client shows burning; null when none do. */
function burning(beam, graphics, tick) {
  let [dx, dy] = [0, 0];
  for (const graphic of graphics) {
    if (graphic.id !== beam.graphic || graphic.tick !== tick) continue;
    dx += graphic.x - beam.centre.x;
    dy += graphic.y - beam.centre.y;
  }
  return dx || dy ? nearest(beam, bearing(beam, { x: beam.centre.x + dx, y: beam.centre.y + dy })) : null;
}

/** Whether the boss is at it: from its wind-up until it does something else. */
const sweeping = ({ windUp, animations }, body) => !!body && (body.animation === windUp || animations.includes(body.animation));

/** Remembers where the beam burns, or will first: just anticlockwise of where the player stood as the boss turned to them. */
function observe(memory, beam, { body, graphics, tick, me }) {
  if (!sweeping(beam, body)) {
    memory.beam = null;
    return;
  }
  const begun = body.animation === beam.windUp ? body.animationTick : memory.beam?.begun ?? tick - beam.startsAfter;
  if (memory.beam?.begun !== begun) {
    const behind = bearing(beam, memory.stood.get(begun - 1) ?? me) - beam.step / 2;
    memory.beam = { begun, next: (beam.first + beam.step * (Math.ceil((behind - beam.first) / beam.step) - 1) + 360) % 360 };
  }
  const now = burning(beam, graphics, tick);
  if (now !== null) memory.beam.next = turned(beam, now, memory.stood.get(tick - 1) ?? me);
}

/**
 * The run that is caught the least over the coming ticks and ends the farthest ahead of the beam: the tile to be on next tick
 * (the player's own: stay), and whether a tick of standing still first (a shot) costs nothing.
 */
function plan(memory, boss, { tick, me, corner, blocked }) {
  const { beam } = boss;
  const { minX, maxX, minY, maxY } = boss.floor;
  const { begun, next } = memory.beam;
  const burns = (at) => at >= begun + beam.startsAfter && at < begun + beam.endsAfter;
  const keyOf = (x, y) => `${x},${y}`;
  const opened = new Map();
  const open = (x, y) => {
    const key = keyOf(x, y);
    if (!opened.has(key)) opened.set(key, x >= minX && x <= maxX && y >= minY && y <= maxY && !(corner && Cues.distanceTo({ x, y }, corner, boss.size).tiles === 0) && !blocked({ x, y, z: me.z }));
    return opened.get(key);
  };
  const reached = new Map();
  /** The tiles a tick of running gets to, its own included. */
  const within = (tile) => {
    const key = keyOf(tile.x, tile.y);
    if (reached.has(key)) return reached.get(key);
    const found = new Map([[key, tile]]);
    let edge = [tile];
    for (let step = 0; step < RUN_TILES; step++) {
      const further = [];
      for (const { x, y } of edge) for (const [dx, dy] of NEIGHBOURS) {
        const to = keyOf(x + dx, y + dy);
        if (found.has(to) || !open(x + dx, y + dy) || (dx && dy && !(open(x + dx, y) && open(x, y + dy)))) continue;
        const at = { x: x + dx, y: y + dy, z: me.z };
        found.set(to, at);
        further.push(at);
      }
      edge = further;
    }
    const tiles = [...found.values()];
    reached.set(key, tiles);
    return tiles;
  };
  /** What it costs to be on a tile `after` ticks from now, the beam then on its way to `direction`. */
  const costOf = (tile, after, direction) => {
    const off = Math.abs(between(direction, bearing(beam, tile)));
    const caught = off <= beam.wide && burns(tick + after + 1) ? CAUGHT : 0;
    return caught + (Cues.landsOnIn(memory, tile, tick) === after ? FALLS : 0) + Math.max(0, ROOM_DEGREES - off) / ROOM_DEGREES;
  };
  const best = (starts) => {
    let runs = starts.map((tile) => {
      const direction = burns(tick + 1) ? turned(beam, next, me) : next;
      return { tile, starts: tile, direction, cost: costOf(tile, 1, direction) };
    });
    for (let after = 2; after <= AHEAD_TICKS; after++) {
      const on = new Map();
      for (const run of runs) {
        const direction = burns(tick + after) ? turned(beam, run.direction, run.tile) : run.direction;
        for (const tile of within(run.tile)) {
          const key = `${tile.x},${tile.y},${direction}`;
          const known = on.get(key);
          if (known && known.cost <= run.cost) continue;
          const cost = run.cost + costOf(tile, after, direction);
          if (!known || cost < known.cost) on.set(key, { tile, starts: run.starts, direction, cost });
        }
      }
      runs = [...on.values()].sort((a, b) => a.cost - b.cost).slice(0, RUNS);
    }
    const ahead = (run) => Math.abs(between(run.direction, bearing(beam, run.tile)));
    return runs.reduce((a, b) => (b.cost - ahead(b) / 180 < a.cost - ahead(a) / 180 ? b : a));
  };
  const run = best(within(me));
  return { tile: run.starts, mayStand: best([me]).cost < run.cost + 1 };
}

module.exports = { bearing, turned, burning, sweeping, observe, plan };
