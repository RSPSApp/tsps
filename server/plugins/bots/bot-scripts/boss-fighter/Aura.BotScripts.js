"use strict";

// Staying by something that walks round and round and shelters whoever is near it (`aura`: its NPC, how far that reaches and the
// rectangle its middle walks): where to be so that it comes by and stays longest. Pure functions over plain data, like the cues.

const Cues = require("./Cues.BotScripts");

/** How far ahead it is followed, how many tiles a tick of running covers and how far off a tile may be. */
const AHEAD_TICKS = 16;
const RUN_TILES = 2;
const WITHIN_TILES = 20;
/** Staying where that is over sooner than this is waiting to be left behind. */
const LEAVE_TICKS = 1;
/** What a tick without shelter is worth in ticks with it, and going where something lands. */
const OPEN_COST = 3;
const HURT_COST = 20;

/** Where its middle is on each of the coming ticks, now first: along the rectangle, west to east on its north side. */
function pathOf({ round: { minX, maxX, minY, maxY } }, npc) {
  let [x, y] = [npc.x + (npc.size - 1) / 2, npc.y + (npc.size - 1) / 2];
  const path = [{ x, y }];
  while (path.length <= AHEAD_TICKS) {
    if (y >= maxY && x < maxX) x += 1;
    else if (x >= maxX && y > minY) y -= 1;
    else if (y <= minY && x > minX) x -= 1;
    else y += 1;
    path.push({ x, y });
  }
  return path;
}

/** Over which of the coming ticks a tile is sheltered without a break, from `from` on: how long until it begins and how long it lasts. */
function shelterAt(path, reach, tile, from = 1) {
  const near = (tick) => Math.max(Math.abs(tile.x - path[tick].x), Math.abs(tile.y - path[tick].y)) <= reach;
  let begins = from;
  while (begins < path.length && !near(begins)) begins++;
  let ends = begins;
  while (ends < path.length && near(ends)) ends++;
  return { begins, lasts: ends - begins };
}

/** Where to step so as to be sheltered soonest and longest; null to stay. */
function step(aura, npc, memory, { me, tick, blocked }) {
  const path = pathOf(aura, npc);
  const hurts = (tile) => Cues.landsOnIn(memory, tile, tick) !== null;
  const here = shelterAt(path, aura.reach, me);
  if (here.begins === 1 && here.lasts > LEAVE_TICKS && !hurts(me)) return null;
  let best = null;
  for (const [key, steps] of Cues.walkable(me, blocked, WITHIN_TILES)) {
    const [x, y] = key.split(",").map(Number);
    const tile = { x, y, z: me.z };
    const { begins, lasts } = shelterAt(path, aura.reach, tile, Math.max(1, Math.ceil(steps / RUN_TILES)));
    const score = lasts - begins * OPEN_COST - steps / 10 - (hurts(tile) ? HURT_COST : 0);
    if (!best || score > best.score) best = { tile, score };
  }
  return best && (best.tile.x !== me.x || best.tile.y !== me.y) ? best.tile : null;
}

module.exports = { pathOf, shelterAt, step };
