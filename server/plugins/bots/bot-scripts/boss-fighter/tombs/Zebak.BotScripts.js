"use strict";

// Zebak: shot from out of his bite, prayed against by what he spat last that is still to land; round his acid, through the hole in each
// row of waves, and behind a boulder when he screams.

const { act, inside, key, keepUp } = require("../raid/Stage.BotScripts");
const { style: styleOf } = require("./Volleys.BotScripts");

const ACID_COST = 9;
const WAVE_COST = 40;
const SCREAM_COST = 40;
/** To be near a boulder before he screams. */
const OPEN_COST = 1;

function turn(stage) {
  const { room, npcs, locs, me, tick } = stage;
  const { acid, wave, scream } = room;
  const body = npcs.find(({ id, hitpoints }) => room.forms.includes(id) && hitpoints > 0);
  keepUp(stage, { protect: styleOf(stage), style: "ranged", target: body?.id });
  const pools = new Set(locs.filter(({ id }) => acid.includes(id)).map(({ x, y }) => key(x, y)));
  const seen = stage.known.rows ??= new Map();
  const rows = npcs.filter(({ id }) => wave.includes(id)).map((one) => {
    const from = seen.get(one.index) ?? one.y;
    seen.set(one.index, from);
    return { x: one.x, y: one.y, step: from < room.middle ? 1 : -1 };
  });
  const rocks = npcs.filter(({ id }) => id === scream.rock);
  const shelters = rocks.map(({ x, y }) => ({ minX: x + 1, maxX: x + scream.shelter, minY: y, maxY: y }));
  const since = body?.animation === scream.animation ? body.animationTick : null;
  act(stage, {
    target: body, style: "ranged", floor: room.stand,
    cost: (ahead, x, y) => {
      const on = tick + ahead + 1;
      let sum = pools.has(key(x, y)) ? ACID_COST : 0;
      for (const row of rows) if (row.x === x && Math.abs(row.y + row.step * ahead - y) <= 1) sum += WAVE_COST;
      if (rocks.length && !shelters.some((box) => inside(box, { x, y }))) sum += since !== null && scream.strikes.some((at) => Math.abs(since + at - on) <= 1) ? SCREAM_COST : OPEN_COST;
      return sum;
    },
  });
}

module.exports = { turn };
