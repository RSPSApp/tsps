"use strict";

// The lizardman shamans: shot one after the other, prayed against their arrows, away from what they spit, from their spawn and from where one comes down.

const { gap, keepUp } = require("../raid/Stage.BotScripts");
const { apart, engage, living, thrown, under } = require("./Room.BotScripts");

const SPAWN_COST = 14;
/** A shaman strikes hardest at whoever is beside it. */
const NEAR_TILES = 2;
const NEAR_COST = 3;

function turn(stage) {
  const { room, known, me, npcs } = stage;
  const all = living(stage, room.npcs);
  const target = all.sort((a, b) => a.hitpoints - b.hitpoints || a.index - b.index)[0] ?? null;
  keepUp(stage, { protect: "ranged", style: "ranged", target: target?.id });
  // One in the air comes down where whoever it was after stood as it leapt: everyone takes that for themselves.
  known.leaps ??= new Map();
  for (const one of all) if (one.animation === room.jump.animation && known.leaps.get(one.index)?.tick !== one.animationTick) known.leaps.set(one.index, { tick: one.animationTick, x: me.x, y: me.y });
  const leaps = [...known.leaps.values()].map(({ tick: at, x, y }) => ({ x, y, radius: room.jump.radius, at: at + room.jump.lands }));
  const drops = under([...thrown(stage, room.acid), ...leaps]);
  const loose = apart(stage, room.acid.radius, NEAR_COST);
  const spawn = npcs.filter(({ id }) => id === room.spawn.npc);
  engage(stage, {
    target, style: "ranged",
    harm: (on, x, y) => drops(on, x, y) + loose(x, y) + spawn.reduce((sum, one) => (gap(one, { x, y }) <= room.spawn.radius ? sum + SPAWN_COST : sum), 0)
      + all.reduce((sum, one) => (gap({ x: one.x + 1, y: one.y + 1 }, { x, y }) <= NEAR_TILES ? sum + NEAR_COST : sum), 0),
  });
}

module.exports = { turn };
