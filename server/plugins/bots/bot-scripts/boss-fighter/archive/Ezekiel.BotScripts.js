"use strict";

// Ezekiel: cut down from behind his back, where his cleave does not reach, while the one he is after stands before him; off the lanes his
// swords fly down and the star he stamps; and at the end, in the pen before him, on the one tile each of his strikes spares.

const { act, from, inside, key, keepUp, landing, pace, weakening } = require("../raid/Stage.BotScripts");

const LANE_COST = 45;
const STAR_COST = 25;
const STRIKE_COST = 40;
/** In his cleave's reach any tick may be the one. */
const CLEAVE_COST = 6;
const UNDER_COST = 5;
/** The middle of the floor, where every lane goes through him. */
const MIDDLE_COST = 0.4;

/** The lanes and when each is flown: three from one side go one after another, the others together. */
function lanes({ room: { sword, floor }, known, npcs, tick }) {
  const seen = known.swords ??= new Map();
  for (const { id, index, x, y } of npcs) if (id === sword.npc && !seen.has(index)) seen.set(index, { x, y, tick });
  for (const [index, { tick: at }] of seen) if (tick - at > sword.flies + sword.width) seen.delete(index);
  const all = [...seen.values()].map((one) => ({ ...one, down: one.y >= floor.maxY || one.y <= floor.minY }));
  const row = all.filter(({ y }) => y >= floor.maxY).sort((a, b) => a.x - b.x);
  return all.map((one) => ({ ...one, flies: one.tick + sword.flies + (all.length === row.length ? row.findIndex(({ x }) => x === one.x) : 0) }));
}

/** The rows of the pen he spares, strike by strike: `[{ at, y }]`, by the sword that stays dark. */
function spared({ pen }, swords) {
  const lit = swords.flatMap(({ graphics }) => graphics.filter(({ id }) => pen.rows[id] !== undefined));
  const last = Math.max(...lit.map(({ tick }) => tick));
  const strikes = [...new Set(lit.filter(({ tick }) => tick === last).map(({ slot }) => slot))].sort();
  return strikes.map((slot) => {
    const rows = lit.filter((one) => one.tick === last && one.slot === slot).map(({ id }) => pen.rows[id]);
    return { at: last + pen.lands + slot, y: Object.values(pen.rows).find((row) => !rows.includes(row)) };
  });
}

/** Whether a tile beside him is out of his cleave: the side of him away from the one he is after. */
function behind(him, toward, x, y) {
  const far = him.size - 1;
  const across = (value, low) => value >= low && value <= low + far;
  if (toward.y > him.y + far) return y < him.y && across(x, him.x);
  if (toward.y < him.y) return y > him.y + far && across(x, him.x);
  return across(y, him.y) && (toward.x > him.x + far ? x < him.x : x > him.x + far);
}

/** In the pen: at him between his strikes, and on the tile each of them spares as it lands. */
function finale(stage, him, swords) {
  const { room: { pen }, tick } = stage;
  const strikes = spared(stage.room, swords);
  act(stage, {
    ...pace(stage), target: him, style: "melee", fast: true, floor: pen,
    cost: (ahead, x, y) => {
      const strike = strikes.find(({ at }) => at === tick + ahead + 1);
      return strike && (x !== pen.maxX || y !== strike.y) ? STRIKE_COST : 0;
    },
  });
}

function turn(stage) {
  const { room, npcs, players, graphics, me, tick } = stage;
  const him = npcs.find(({ id }) => id === room.npc);
  const swords = npcs.filter(({ id }) => id === room.pen.npc);
  const mine = him?.interactingPlayer && him.interactingIndex === me.index;
  const front = him?.interactingPlayer && players.find(({ index }) => index === him.interactingIndex);
  // He throws at everybody only when the one he is after is out of his reach.
  const cuts = him && !swords.length && from(me, him) <= 1 && (mine || (front && from(front, him) <= 1));
  keepUp(stage, { protect: cuts ? "melee" : "magic", style: "melee", target: him?.id });
  if (!him) return;
  if (inside(room.pen, me) && swords.length) {
    finale(stage, him, swords);
    return;
  }
  const flown = lanes(stage);
  const star = new Map(graphics.filter(({ id }) => id === room.star.graphic).map((one) => [key(one.x, one.y), landing(one)]));
  const { width } = room.sword;
  const weakens = weakening(stage, him, room.weakens);
  act(stage, {
    ...pace(stage), target: him, style: "melee", fast: !weakens, special: weakens ? room.weakens.weapon : null, floor: room.floor,
    cost: (ahead, x, y) => {
      const now = tick + ahead + 1;
      let sum = !mine && front && from({ x, y }, him) === 1 && !behind(him, front, x, y) ? CLEAVE_COST : 0;
      // Under him nobody is before him, and all round him are cut.
      if (mine && from({ x, y }, him) === 0) sum += UNDER_COST;
      if (mine) sum += Math.max(Math.abs(x - (room.floor.minX + room.floor.maxX) / 2), Math.abs(y - (room.floor.minY + room.floor.maxY) / 2)) * MIDDLE_COST;
      const at = star.get(key(x, y));
      if (at !== undefined && now >= at && now <= at + 1) sum += STAR_COST;
      for (const lane of flown) {
        const within = lane.down ? x >= lane.x && x < lane.x + width : y >= lane.y && y < lane.y + width;
        if (within && now >= lane.flies && now <= lane.flies + 1) sum += LANE_COST;
      }
      return sum;
    },
  });
}

module.exports = { turn, behind, lanes, spared };
