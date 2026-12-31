"use strict";

// Xarpus: on the exhumed while they would heal it, each player on one; then its spit, off the tile it was aimed at and off every pool it
// leaves; and once it stares, a blow only from where it will not be looking as that lands.

const Cues = require("../Cues.BotScripts");
const { CYCLES_PER_TICK, act, from, gap, inside, keepUp, key, shareOut } = require("../raid/Stage.BotScripts");

const POOL_COST = 14;
const SPIT_COST = 6;
const UNDER_COST = 10;
const STARE_COST = 1;
/** A pool beside it is a tile less to strike from for the rest of the fight. */
const DIRTY_COST = 12;
/** From the click to where the blow has landed at the latest. */
const BLOW_TICKS = 2;
const SPIT_TICKS = 6;

/** Which of its four quarters a tile is in, as it looks at them: `{ right, up }` of its middle. */
function quarter({ x: cx, y: cy }, { x, y }) {
  if (x >= cx && y < cy) return "SE";
  if (x < cx && y <= cy) return "SW";
  return x < cx ? "NW" : "NE";
}

/** Whether a blow struck now from this quarter lands while it looks elsewhere, wherever it turns to next. */
function safeBlow({ staring, turned, first, every, from: started }, mine, tick) {
  const turns = staring ? turned + every : started + first;
  return tick + BLOW_TICKS < turns && staring !== mine;
}

function turn(stage) {
  const { room, known, npcs, me, players, locs, projectiles, tick, sdk } = stage;
  const body = npcs.find(({ id }) => [room.waiting, room.feeding, room.fighting].includes(id));
  keepUp(stage, { protect: null, style: "melee", target: body?.id, boost: body?.id === room.fighting });
  if (!body) return;
  const pools = new Set(locs.filter(({ id }) => id === room.pool).map(({ x, y }) => key(x, y)));
  const spits = projectiles.filter(({ id, tick: at, to }) => id === room.spit && to && tick - at <= SPIT_TICKS).map(({ to }) => to);
  if (body.animation === room.spits.animation) known.spatAt = body.animationTick;
  // It aims at whoever's turn it is, and as that lands it splashes on to where the next are.
  const lands = new Set(projectiles.filter(({ id }) => id === room.spit).map(({ tick: at, speed }) => at + Math.ceil(speed / CYCLES_PER_TICK)));
  const aims = (now) => lands.has(now) || (known.spatAt !== undefined && now > known.spatAt && (now - known.spatAt + room.spits.aims) % room.spits.every === 0);
  const cost = (ahead, x, y) => {
    let sum = pools.has(key(x, y)) ? POOL_COST : 0;
    if (body.id === room.fighting && from({ x, y }, body) === 0) sum += UNDER_COST;
    if (body.id === room.fighting && known.stareFrom === undefined && from({ x, y }, body) === 1 && aims(tick + ahead + 1)) sum += DIRTY_COST;
    for (const to of spits) {
      if (to.x === x && to.y === y) sum += POOL_COST;
      else if (gap(to, { x, y }) <= 1) sum += SPIT_COST;
    }
    return sum;
  };
  if (body.id !== room.fighting) {
    const risen = locs.filter(({ id }) => id === room.exhumed);
    const spot = shareOut(me, players.filter((player) => inside(room.floor, player)), risen);
    act(stage, { style: "melee", floor: room.floor, cost, far: spot ? (x, y) => gap(spot, { x, y }) * 3 : (x, y) => gap(room.centre, { x, y }) / 2 });
    return;
  }
  const line = Cues.told(sdk, 40).findLast(({ text }) => text.includes(room.stare.says));
  if (line && line.tick > (known.stareFrom ?? -Infinity)) Object.assign(known, { stareFrom: line.tick, staring: null, faced: body.facing && key(body.facing.x, body.facing.y) });
  if (known.stareFrom !== undefined && body.facing && key(body.facing.x, body.facing.y) !== known.faced) {
    Object.assign(known, { faced: key(body.facing.x, body.facing.y), staring: quarter(room.centre, body.facing), turned: tick });
  }
  const stares = known.stareFrom === undefined ? null : { staring: known.staring, turned: known.turned, first: room.stare.first, every: room.stare.every, from: known.stareFrom };
  act(stage, {
    target: body, style: "melee", floor: room.floor,
    cost: (ahead, x, y) => cost(ahead, x, y) + (stares?.staring && quarter(room.centre, { x, y }) === stares.staring ? STARE_COST : 0),
    hits: stares ? (x, y) => safeBlow(stares, quarter(room.centre, { x, y }), tick) : undefined,
  });
}

module.exports = { turn, quarter, safeBlow };
