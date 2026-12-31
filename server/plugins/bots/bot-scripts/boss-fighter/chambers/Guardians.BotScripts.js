"use strict";

// The stone guardians: nothing but a pickaxe hurts them, from beside them, off the tiles their rocks come down on.

const { keepUp } = require("../raid/Stage.BotScripts");
const { engage, living, thrown, under } = require("./Room.BotScripts");

const PICKAXE = /pickaxe/i;
/** The row between them that both sweep. */
const ROW_COST = 60;

function turn(stage) {
  const { room } = stage;
  const all = living(stage, room.npcs);
  const target = all.sort((a, b) => a.index - b.index)[0] ?? null;
  keepUp(stage, { protect: "melee", style: "melee" });
  const drops = under(thrown(stage, room.rock), 12);
  const row = room.rows[room.version];
  engage(stage, { target, style: "melee", wields: ({ name }) => PICKAXE.test(name), harm: (on, x, y) => drops(on, x, y) + (row.some((at) => at.x === x && at.y === y) ? ROW_COST : 0) });
}

module.exports = { turn };
