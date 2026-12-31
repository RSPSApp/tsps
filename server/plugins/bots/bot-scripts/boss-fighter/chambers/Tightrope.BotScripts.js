"use strict";

// The tightrope: the guards across the chasm shot from this side of it, and one of the team over it and back with the stone for the barrier.

const { gap, keepUp, rank } = require("../raid/Stage.BotScripts");
const { click, held, nearest, room: makeRoom } = require("./Errand.BotScripts");
const { engage, living } = require("./Room.BotScripts");

/** How long the one who goes has for it before another does. */
const TURN_TICKS = 60;

/** Back over the rope for whoever is still across it as the barrier goes. True while it is at it. */
function leave(stage) {
  const { room, me, locs } = stage;
  const at = room.posts[room.version][0];
  const [near, far] = locs.filter(({ id }) => id === room.rope).sort((a, b) => gap(a, at) - gap(b, at));
  if (!far || gap(me, far) >= gap(me, near)) return false;
  click(stage, far);
  return true;
}

function turn(stage) {
  const { room, me, players, locs, known, tick } = stage;
  const target = living(stage, room.npcs).sort((a, b) => a.index - b.index)[0] ?? null;
  keepUp(stage, { protect: target ? "ranged" : null, boost: !!target, style: "ranged", target: target?.id });
  if (target) known.met = true;
  const stone = held(stage, room.stone.item);
  // Nobody there who shows from beside the rope: the way over is clear.
  const at = room.posts[room.version][0];
  if (gap(me, at) <= 3 && !target) known.met = true;
  if (target || (!known.met && !stone)) {
    engage(stage, { target, style: "ranged" });
    return;
  }
  // One goes; whoever was behind them doesn't follow as soon as they are out of sight.
  if (rank({ me, players }) > 0) known.behind = tick;
  if (!stone && tick - (known.behind ?? -Infinity) < TURN_TICKS) return;
  const lies = nearest(stage, [room.stone.loc]);
  const ropes = locs.filter(({ id }) => id === room.rope);
  if (!stone && (!lies || ropes.length < 2)) {
    engage(stage, { target: null });
    return;
  }
  const [far, near] = ropes.sort((a, b) => gap(a, lies ?? at) - gap(b, lies ?? at));
  const over = !!far && gap(me, far) < gap(me, near);
  if (stone) click(stage, over ? far : nearest(stage, [room.barrier]) ?? null);
  else if (makeRoom(stage)) click(stage, over ? lies : near);
}

module.exports = { leave, turn };
