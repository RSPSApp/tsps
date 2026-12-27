"use strict";

// Akkha: struck with a style he is not praying against, in the one quadrant whose shadow is gone; one shadow more each time they come back;
// out of every quadrant but the lit one, in the order they lit up; all on one tile as the marks go off; and with melee at his last stand,
// between the orbs that roll by.

const { act, gap, key, keepUp } = require("../raid/Stage.BotScripts");

const BLAST_COST = 40;
const ORB_COST = 25;
const MARK_COST = 25;
/** To be where the next thing will want the player, before it does. */
const EARLY_COST = 2;
const LURE_COST = 4;
const LINES = 20;

const quadrantOf = ({ x, y }, { base }) => (x >= base.x ? (y >= base.y ? 0 : 1) : y >= base.y ? 3 : 2);

/** Which quadrants have lit up in this memory and when the last did. */
function memory({ room: { lights }, known, locs, tick }) {
  const lit = lights.ids.findIndex((id) => locs.some((loc) => loc.id === id));
  if (lit >= 0 && lit !== known.lit) {
    if (!known.memory || tick - known.memory.last > lights.every * 2) known.memory = { order: [], last: tick };
    known.memory.order.push(lit);
    known.memory.last = tick;
  }
  known.lit = lit;
  return known.memory;
}

/** The orbs that roll: where each is and how it moves, by where it was. */
function rolling({ room, known, npcs }) {
  const before = known.orbs ?? new Map();
  known.orbs = new Map(npcs.filter(({ id }) => id === room.unstable).map(({ index, x, y }) => {
    const was = before.get(index);
    const moved = was && (was.x !== x || was.y !== y);
    return [index, { x, y, dx: moved ? x - was.x : was?.dx ?? 0, dy: moved ? y - was.y : was?.dy ?? 0 }];
  }));
  return [...known.orbs.values()];
}

/** The shadow to strike, or the quadrant that is open once one is gone. */
function shadows({ room, known, npcs }) {
  const living = npcs.filter(({ id, hitpoints }) => id === room.shadow.npc && hitpoints > 0);
  if (!living.length) return {};
  const gone = known.gone ??= new Set();
  const stand = room.shadow.tiles.map((tile) => living.find((one) => one.x === tile.x && one.y === tile.y));
  if (living.length === stand.length) return { shadow: stand.find((_, quadrant) => !gone.has(quadrant)) };
  const open = stand.findIndex((one) => !one);
  gone.add(open);
  return { open };
}

function turn(stage) {
  const { read, room, known, npcs, me, tick, players } = stage;
  const { lights, slam, mark } = room;
  const body = npcs.find(({ id }) => room.forms[id]);
  const last = body?.id === room.last || npcs.some(({ id }) => id === room.fake);
  const prays = room.forms[body?.id] ?? known.prays ?? "melee";
  known.prays = prays;
  const lines = read.getChat({ types: ["game", "typed"], limit: LINES });
  const marked = lines.findLast((line) => line.tick >= known.since && line.text.includes(mark.says))?.tick ?? -Infinity;
  const { shadow = null, open = null } = shadows(stage);
  const lured = open === null || !body || quadrantOf({ x: body.x + 1, y: body.y + 1 }, room) === open;
  const seen = memory(stage);
  const orbs = rolling(stage);
  const trail = new Set(npcs.filter(({ id }) => room.trail.includes(id)).map(({ x, y }) => key(x, y)));
  const slams = npcs.filter(({ id, animation }) => id === room.shadow.npc && animation === slam.animation).map((one) => ({ quadrant: quadrantOf(one, room), at: one.animationTick }));
  const target = shadow ?? (body && body.hitpoints > 0 && lured ? body : null);
  const style = last ? "melee" : prays === "melee" ? "ranged" : "melee";
  keepUp(stage, { protect: last ? "magic" : prays, style, target: target?.id });
  const meet = room.shadow.tiles[open ?? 0];
  act(stage, {
    target, style, floor: room.floor,
    far: target ? undefined : open === null ? () => 0 : (x, y) => gap({ x, y }, meet),
    cost: (ahead, x, y) => {
      const on = tick + ahead + 1;
      const mine = quadrantOf({ x, y }, room);
      let sum = trail.has(key(x, y)) ? ORB_COST : 0;
      for (const orb of orbs) if ([ahead - 1, ahead, ahead + 1].some((n) => orb.x + orb.dx * n === x && orb.y + orb.dy * n === y)) sum += ORB_COST;
      for (const one of slams) if (one.quadrant === mine && on >= one.at + slam.first && on <= one.at + slam.last) sum += BLAST_COST;
      const blast = seen ? seen.order.findIndex((_, i) => on <= seen.last + lights.blast + lights.apart * i + 2) : -1;
      if (blast >= 0 && seen.order[blast] !== mine) sum += on > seen.last + lights.blast + lights.apart * blast ? BLAST_COST : EARLY_COST;
      if (tick - marked <= mark.fuse && blast < 0) {
        const spot = open === null ? room.middle : meet;
        if (x !== spot.x || y !== spot.y) sum += on >= marked + mark.fuse && on <= marked + mark.fuse + 1 ? MARK_COST : EARLY_COST;
      }
      if (open !== null && blast < 0 && mine !== open) sum += LURE_COST;
      return sum;
    },
  });
}

module.exports = { quadrantOf, turn };
