"use strict";

// The Maiden of Sugadinti: beside her under Protect from Magic, off the blood she throws, and off her for the Matomenos that come to heal her.

const { act, from, inside, keepUp, key, landing } = require("./Stage.BotScripts");

const BLOOD_COST = 25;
const TRAIL_COST = 14;
/** A blood spawn leaves its trail under it. */
const SPAWN_COST = 6;

function costs({ blood, trail, spawns }, { tick, graphics, locs, npcs }) {
  const splats = graphics.filter(({ id }) => id === blood.graphic).map((one) => ({ ...one, at: landing(one) }));
  const trails = new Set(locs.filter(({ id }) => id === trail).map(({ x, y }) => key(x, y)));
  const makers = npcs.filter(({ id }) => id === spawns);
  return (ahead, x, y) => {
    const now = tick + ahead + 1;
    let cost = trails.has(key(x, y)) ? TRAIL_COST : 0;
    for (const splat of splats) if (splat.x === x && splat.y === y && now >= splat.at - 1 && now <= splat.at + blood.lasts) cost += BLOOD_COST;
    for (const maker of makers) if (Math.abs(maker.x - x) <= 1 && Math.abs(maker.y - y) <= 1) cost += SPAWN_COST;
    return cost;
  };
}

function turn(stage) {
  const { room, npcs, me } = stage;
  const maiden = npcs.find(({ id }) => room.forms.includes(id));
  // The one that gets to her first, of those the player's bow can stop.
  const crabs = npcs.filter((npc) => npc.id === room.crabs && npc.hitpoints > 0 && inside(room.floor, npc));
  const crab = crabs.sort((a, b) => from(me, a) - from(me, b))[0];
  const target = crab ?? maiden ?? null;
  const style = crab ? "ranged" : "melee";
  keepUp(stage, { protect: "magic", style: "melee" });
  act(stage, { target, style, floor: room.floor, cost: costs(room, stage), far: target ? undefined : (x, y) => from({ x, y }, room.body) });
}

module.exports = { turn, costs };
