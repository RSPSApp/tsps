"use strict";

// Xarpus: on the exhumed while they would heal it, each player on one; then its spit, off the tile it was aimed at and off every pool it
// leaves; and once it stares, a blow only from where it will not be looking as that lands.

const { act, from, gap, inside, keepUp, key, shareOut } = require("./Stage.BotScripts");

const POOL_COST = 14;
const SPIT_COST = 6;
const UNDER_COST = 10;
const STARE_COST = 1;
/** From the click to the blow, with a bow from across the room. */
const FLIGHT_TICKS = 3;
const SPIT_TICKS = 6;

/** Which of its four quarters a tile is in, as it looks at them: `{ right, up }` of its middle. */
function quarter({ x: cx, y: cy }, { x, y }) {
  if (x >= cx && y < cy) return "SE";
  if (x < cx && y <= cy) return "SW";
  return x < cx ? "NW" : "NE";
}

/** Whether a blow struck now from this quarter lands while it looks elsewhere: it never looks at the same one twice in a row. */
function safeBlow({ staring, turned, first, every, from: started }, mine, tick, flight = FLIGHT_TICKS) {
  if (!staring) return tick + flight < started + first;
  const next = turned + every;
  if (tick + flight < next) return staring !== mine;
  return staring === mine && tick + flight < next + every;
}

function turn(stage) {
  const { room, known, npcs, me, players, locs, projectiles, tick, read } = stage;
  const body = npcs.find(({ id }) => [room.waiting, room.feeding, room.fighting].includes(id));
  keepUp(stage, { protect: null, style: "ranged", target: body?.id });
  if (!body) return;
  const pools = new Set(locs.filter(({ id }) => id === room.pool).map(({ x, y }) => key(x, y)));
  const spits = projectiles.filter(({ id, tick: at, to }) => id === room.spit && to && tick - at <= SPIT_TICKS).map(({ to }) => to);
  const cost = (ahead, x, y) => {
    let sum = pools.has(key(x, y)) ? POOL_COST : 0;
    if (body.id === room.fighting && from({ x, y }, body) === 0) sum += UNDER_COST;
    for (const to of spits) {
      if (to.x === x && to.y === y) sum += POOL_COST;
      else if (gap(to, { x, y }) <= 1) sum += SPIT_COST;
    }
    return sum;
  };
  if (body.id !== room.fighting) {
    const risen = locs.filter(({ id }) => id === room.exhumed);
    const spot = shareOut(me, players.filter((player) => inside(room.floor, player)), risen);
    act(stage, { style: "ranged", floor: room.floor, cost, far: spot ? (x, y) => gap(spot, { x, y }) * 3 : (x, y) => gap(room.centre, { x, y }) / 2 });
    return;
  }
  const line = read.getChat({ limit: 40 }).findLast(({ text }) => text.includes(room.stare.says));
  if (line && line.tick > (known.stareFrom ?? -Infinity)) Object.assign(known, { stareFrom: line.tick, staring: null, faced: body.facing && key(body.facing.x, body.facing.y) });
  if (known.stareFrom !== undefined && body.facing && key(body.facing.x, body.facing.y) !== known.faced) {
    Object.assign(known, { faced: key(body.facing.x, body.facing.y), staring: quarter(room.centre, body.facing), turned: tick });
  }
  const stares = known.stareFrom === undefined ? null : { staring: known.staring, turned: known.turned, first: room.stare.first, every: room.stare.every, from: known.stareFrom };
  act(stage, {
    target: body, style: "ranged", floor: room.floor,
    cost: (ahead, x, y) => cost(ahead, x, y) + (stares?.staring && quarter(room.centre, { x, y }) === stares.staring ? STARE_COST : 0),
    hits: stares ? (x, y) => safeBlow(stares, quarter(room.centre, { x, y }), tick) : undefined,
  });
}

module.exports = { turn, quarter, safeBlow };
