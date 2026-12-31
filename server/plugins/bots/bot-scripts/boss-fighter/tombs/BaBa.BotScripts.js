"use strict";

// Ba-Ba: struck from outside the rings of her slam, with something or somebody beside the player as her rock comes down; her baboons shot as
// they come; and through a hole shot in each row of boulders back to her, for a blow with melee ends them.

const { act, from, gap, inside, keepUp, shareOut } = require("../raid/Stage.BotScripts");

const SLAM_COST = 20;
const FALL_COST = 25;
const ROCK_COST = 30;
const BOULDER_COST = 60;
const UNDER_COST = 8;
/** To be under cover before the rock is down. */
const EARLY_COST = 1.5;

/** Beside a body, not at one of its corners: its cover. */
function beside({ x, y }, body, size) {
  const across = x >= body.x && x < body.x + size;
  const along = y >= body.y && y < body.y + size;
  return (across && (y === body.y - 1 || y === body.y + size)) || (along && (x === body.x - 1 || x === body.x + size));
}

/** The row of boulders that comes next, and the way through it: the hole there is, or the cracked one to make it. */
function wall({ room: { boulders }, npcs, me }) {
  const all = npcs.filter(({ id }) => id === boulders.cracked || id === boulders.whole);
  const rows = [...new Set(all.map(({ x }) => x))].sort((a, b) => a - b).filter((x) => x + boulders.size > me.x);
  const standing = all.filter(({ hitpoints }) => hitpoints > 0);
  const front = rows.map((x) => standing.filter((one) => one.x === x)).find((row) => row.length);
  if (!front) return { standing };
  const hole = boulders.lanes.find((y) => !front.some((one) => one.y === y));
  const cracked = (row) => row.find(({ id }) => id === boulders.cracked);
  const next = hole === undefined ? front : rows.map((x) => standing.filter((one) => one.x === x)).find((row) => row.length === boulders.lanes.length);
  return { standing, prey: next && cracked(next), lane: hole ?? cracked(front)?.y };
}

function turn(stage) {
  const { room, npcs, locs, graphics, me, tick, players } = stage;
  const { slam, rock, boulders, fall } = room;
  const body = npcs.find(({ id }) => room.forms.includes(id));
  const digs = body?.id === boulders.form || npcs.some(({ id }) => id === boulders.whole);
  const { standing, prey, lane } = wall(stage);
  const baboon = digs ? null : shareOut(me, players, npcs.filter(({ id, hitpoints }) => id === room.baboon && hitpoints > 0));
  const target = prey ?? baboon ?? (body?.hitpoints > 0 ? body : null);
  const style = prey || baboon ? "ranged" : "melee";
  keepUp(stage, { protect: "melee", style, target: target?.id });
  const thrown = body?.animation === rock.animation ? body.animationTick + rock.lands : -Infinity;
  const rubble = npcs.filter(({ id }) => id === rock.rubble);
  const coffins = locs.filter(({ id }) => id === rock.coffin);
  const slams = graphics.filter(({ id, delay = 0 }) => slam[id] && delay === 0).map((one) => ({ ...one, ...slam[one.id] }));
  const falls = graphics.filter(({ id }) => id === fall.graphic);
  act(stage, {
    target, style, fast: !!baboon, floor: room.floor,
    far: digs && lane !== undefined ? (x, y) => Math.abs(y - (lane + 1)) * 2 : undefined,
    cost: (ahead, x, y) => {
      const on = tick + ahead + 1;
      let sum = body && !digs && inside({ minX: body.x, maxX: body.x + body.size - 1, minY: body.y, maxY: body.y + body.size - 1 }, { x, y }) ? UNDER_COST : 0;
      for (const one of slams) if (gap(one, { x, y }) <= one.reach && Math.abs(on - one.tick - one.lands) <= 1) sum += SLAM_COST;
      for (const one of falls) if (one.x === x && one.y === y && Math.abs(on - one.tick - fall.lands) <= 1) sum += FALL_COST;
      if (on <= thrown + 1 && !rubble.some((one) => beside({ x, y }, one, rock.size)) && !(rubble.length === 0 && coffins.some((one) => beside({ x, y }, one, 2)))) sum += on >= thrown - 1 ? ROCK_COST : EARLY_COST;
      for (const one of standing) if (one !== prey || one.x - me.x < boulders.size) if (y >= one.y && y < one.y + boulders.size && x >= one.x - ahead - 1 && x < one.x - ahead + boulders.size) sum += BOULDER_COST;
      return sum;
    },
  });
}

module.exports = { beside, turn, wall };
