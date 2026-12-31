"use strict";

// Kephri: struck from beside her, off the shadows of what falls and off her dung, and away from eggs about to burst; while she sleeps, her
// guards by the first of the team and the swarms that crawl in to heal her by the rest.

const { act, from, gap, key, keepUp, rank, shareOut } = require("../raid/Stage.BotScripts");

const FALL_COST = 20;
const DUNG_COST = 25;
const EGG_COST = 12;
/** So many of the team, but never all of it, see to her guards. */
const GUARDS = 2;

function turn(stage) {
  const { room, npcs, locs, graphics, me, tick, players, known } = stage;
  const { falls, eggs } = room;
  const alive = (ids) => npcs.filter(({ id, hitpoints }) => ids.includes(id) && hitpoints > 0);
  const asleep = npcs.some(({ id }) => id === room.asleep);
  const body = alive(room.forms)[0];
  const guards = alive(room.guards);
  const swarms = asleep ? alive([room.swarm]) : [];
  const near = (list) => [...list].sort((a, b) => from(me, a) - from(me, b) || a.index - b.index)[0];
  let target = body;
  if (asleep || guards.length) {
    const first = rank(stage) < Math.max(1, Math.min(GUARDS, players.length));
    target = first ? guards[0] ?? near(swarms) : shareOut(me, players, swarms) ?? near(swarms) ?? guards[0];
    target ??= near(alive([room.agile])) ?? body;
  }
  const small = target && target !== body;
  const style = small && from(me, target) > 2 ? "ranged" : small && stage.own ? stage.own : "melee";
  const arcane = guards.some(({ id }) => id === room.arcane);
  keepUp(stage, { protect: guards.length && !arcane ? "ranged" : "magic", style, target: target?.id });
  const dung = new Set(locs.filter(({ id }) => id === room.dung).map(({ x, y }) => key(x, y)));
  const born = known.eggs ??= new Map();
  const laid = npcs.filter(({ id }) => eggs.ids.includes(id));
  for (const { index } of laid) if (!born.has(index)) born.set(index, tick);
  const shadows = graphics.filter(({ id }) => falls[id]);
  act(stage, {
    target, style, fast: small, floor: room.floor,
    cost: (ahead, x, y) => {
      const on = tick + ahead + 1;
      let sum = dung.has(key(x, y)) ? DUNG_COST : 0;
      for (const one of shadows) if (one.x === x && one.y === y && Math.abs(on - one.tick - falls[one.id]) <= 1) sum += FALL_COST;
      for (const egg of laid) if (gap(egg, { x, y }) <= 1 && on >= born.get(egg.index) + eggs.fuse - 1) sum += EGG_COST;
      return sum;
    },
  });
}

module.exports = { turn };
