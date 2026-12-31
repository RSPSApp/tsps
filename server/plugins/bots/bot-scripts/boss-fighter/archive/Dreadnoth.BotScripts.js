"use strict";

// Dreadnoth the Jellied: shot on the retreat, off what it leaves on the floor, its jellies first and with what bursts among them
// all; prayed against as it shakes the floor and again as what it threw up comes down; and out from under it once it jumps.

const { act, from, gap, key, keepUp, pace } = require("../raid/Stage.BotScripts");

const BURN_COST = 12;
const RISING_COST = 6;
const TOUCH_COST = 25;
/** It crawls after them: the more room they leave it, the later they are cornered. */
const ROOM_TILES = 4;
const CLOSE_COST = 2;
const JELLY_COST = 3;
const UNDER_COST = 50;
const SHOWN_TICKS = 2;
/** So many together are worth the slower weapon that bursts among them. */
const CLUSTER = 3;

function turn(stage) {
  const { room, known, npcs, locs, graphics, me, tick } = stage;
  const body = npcs.find(({ id, hitpoints }) => id === room.npc && hitpoints > 0);
  if (body?.chat === room.jump.says) known.jumps = true;
  const since = body?.animation === room.volley.animation ? tick - body.animationTick : Infinity;
  const falls = since >= room.volley.slams && since <= room.volley.lands;
  const jellies = npcs.filter(({ id, hitpoints }) => id === room.jelly && hitpoints > 0);
  const among = new Map(jellies.map((jelly) => [jelly, jellies.filter((other) => gap(jelly, other) <= 1).length]));
  jellies.sort((a, b) => among.get(b) - among.get(a) || from(me, a) - from(me, b));
  keepUp(stage, { protect: known.jumps && body || falls ? "ranged" : "melee", style: "ranged", target: body?.id });
  const burning = new Set(locs.filter(({ id }) => id === room.burning).map(({ x, y }) => key(x, y)));
  const rising = new Set(graphics.filter(({ id, tick: at }) => id === room.rising && tick - at <= SHOWN_TICKS).map(({ x, y }) => key(x, y)));
  const shadows = graphics.filter(({ id, tick: at }) => id === room.jump.graphic && tick - at <= room.jump.lands + 1);
  act(stage, {
    ...pace(stage),
    target: jellies[0] ?? body ?? null, style: "ranged", fast: !(among.get(jellies[0]) >= CLUSTER), floor: room.floor,
    cost: (ahead, x, y) => {
      const now = tick + ahead + 1;
      let sum = burning.has(key(x, y)) ? BURN_COST : 0;
      if (rising.has(key(x, y))) sum += RISING_COST;
      if (body && !known.jumps) {
        const left = from({ x, y }, body) - Math.ceil((ahead + 1) / room.crawls);
        if (left <= 1) sum += TOUCH_COST;
        else if (left < ROOM_TILES) sum += (ROOM_TILES - left) * CLOSE_COST;
      }
      for (const jelly of jellies) if (gap(jelly, { x, y }) <= 1) sum += JELLY_COST;
      for (const shadow of shadows) if (gap(shadow, { x, y }) <= room.jump.radius && now >= shadow.tick + room.jump.lands - 1 && now <= shadow.tick + room.jump.lands + 1) sum += UNDER_COST;
      return sum;
    },
  });
}

module.exports = { turn };
