"use strict";

// Vasa Nistirio: shot as he walks, off his boulders and out from under him; the crystal he drinks from broken before he has his fill; and as he
// takes everyone up, those set down beside him stay together and whoever is by the walls keeps away with a prayer.

const { from, gap, keepUp } = require("../raid/Stage.BotScripts");
const { engage, living, seek, thrown, under } = require("./Room.BotScripts");

const UNDER_COST = 15;
const BLAST_COST = 40;

function turn(stage) {
  const { room, me, npcs, tick } = stage;
  const { special } = room;
  const him = npcs.find(({ id }) => [room.rocks, room.walks, room.siphons].includes(id));
  if (!him) {
    seek(stage);
    return;
  }
  const middle = { x: him.x + 2, y: him.y + 2 };
  const crystal = living(stage, [room.crystal])[0];
  const drinks = him.id === room.siphons;
  const since = him.animation === special.animation ? tick - him.animationTick : Infinity;
  const bursts = since <= special.lands;
  const target = drinks ? crystal ?? null : him.id === room.walks && !bursts ? him : null;
  const style = drinks ? "melee" : "ranged";
  const over = gap(me, middle) <= 2;
  keepUp(stage, { protect: bursts ? "magic" : over ? "melee" : "ranged", style, target: target?.id, full: bursts && since < special.sets ? me.maxHitpoints * 0.5 : 0 });
  const drops = under(thrown(stage, room.boulder), 12);
  // Set down beside him, everyone there shares it; from the walls nobody should walk into it.
  const near = bursts && since >= special.sets && gap(me, middle) <= special.shares;
  const blast = him.animationTick + special.lands;
  engage(stage, {
    target, style, far: him.id === room.rocks ? (x, y) => Math.max(0, gap({ x, y }, middle) - 6) : undefined,
    harm: (on, x, y) => drops(on, x, y) + (from({ x, y }, him) === 0 && him.id !== room.rocks ? UNDER_COST : 0) + (bursts && !near && Math.abs(on - blast) <= 1 && gap({ x, y }, middle) <= special.shares ? BLAST_COST : 0),
  });
}

module.exports = { turn };
