"use strict";

// The skeletal mystics: shot from afar one after the other, prayed against their fire.

const { gap, keepUp } = require("../raid/Stage.BotScripts");
const { engage, living } = require("./Room.BotScripts");

const NEAR_COST = 6;

function turn(stage) {
  const all = living(stage, stage.room.npcs);
  const target = all.sort((a, b) => a.hitpoints - b.hitpoints || a.index - b.index)[0] ?? null;
  keepUp(stage, { protect: "magic", style: "ranged", target: target?.id });
  engage(stage, { target, style: "ranged", harm: (_, x, y) => all.reduce((sum, one) => (gap({ x: one.x + 0.5, y: one.y + 0.5 }, { x, y }) <= 2 ? sum + NEAR_COST : sum), 0) });
}

module.exports = { turn };
