"use strict";

// The muttadiles: the small one while the large one lies in the water, then the large one, both shot from out of their bite.

const { from, keepUp } = require("../raid/Stage.BotScripts");
const { engage, living } = require("./Room.BotScripts");

/** They bite and stamp whoever is so near. */
const NEAR_TILES = 2;
const NEAR_COST = 14;

function turn(stage) {
  const { room, projectiles, tick } = stage;
  const target = living(stage, [room.small])[0] ?? living(stage, [room.large])[0] ?? null;
  const magic = projectiles.some(({ id, tick: at }) => id === room.magic && tick - at <= 12);
  keepUp(stage, { protect: magic ? "magic" : "ranged", style: "ranged", target: target?.id });
  engage(stage, { target, style: "ranged", harm: (_, x, y) => (target && from({ x, y }, target) <= NEAR_TILES ? NEAR_COST : 0) });
}

module.exports = { turn };
