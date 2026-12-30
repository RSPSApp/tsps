"use strict";

// What the rooms of the Chambers of Xeric share: the part of a room a player moves in this tick, what comes down where and when, and going
// for something across the room by the game's own way there before minding every tile.

const { act, from, gap, inside, key, CYCLES_PER_TICK } = require("../raid/Stage.BotScripts");

/** A room is more than a player crosses in the ticks it looks ahead. */
const FLOOR_TILES = 9;
/** Further than this beyond its reach the way there may go round something. */
const APPROACH_TILES = 5;
const LAND_COST = 40;
const POST_TILES = 4;
const SEEK_TICKS = 4;

const around = ({ me, room: { box } }, tiles = FLOOR_TILES) => ({ minX: Math.max(box.minX, me.x - tiles), maxX: Math.min(box.maxX, me.x + tiles), minY: Math.max(box.minY, me.y - tiles), maxY: Math.min(box.maxY, me.y + tiles) });

/** The living NPCs of these ids in the room. */
const living = ({ npcs, room: { box } }, ids) => npcs.filter(({ id, hitpoints, x, y }) => ids.includes(id) && hitpoints !== 0 && inside(box, { x, y }));

/** Where these projectiles come down on the floor: `{ x, y, at, radius }`. */
const thrown = ({ projectiles }, { projectile, radius }) => projectiles.filter(({ id, to }) => id === projectile && to)
  .map(({ to, tick, speed }) => ({ x: to.x, y: to.y, radius, at: tick + Math.ceil(speed / CYCLES_PER_TICK) }));

/** What a tile costs with `drops` coming down around it, for `act`. */
const under = (drops, harm = LAND_COST) => (on, x, y) => drops.reduce((sum, drop) => (gap(drop, { x, y }) <= drop.radius && Math.abs(on - drop.at) <= 1 ? sum + harm : sum), 0);

/** What it costs to stand so near those of the team who were first to stand somewhere: what is meant for one hits them all. */
const apart = ({ me, players }, tiles, harm) => {
  const others = players.filter(({ index }) => index < me.index);
  return (x, y) => others.reduce((sum, other) => (gap(other, { x, y }) <= tiles ? sum + harm : sum), 0);
};

/** With nobody in view: walks from one to the next of the places where they may be (`posts`, by version). */
function seek({ room, known, me, write, visit, fight, tick }) {
  const posts = room.posts?.[room.version] ?? [];
  known.sought ??= new Set();
  for (const post of posts) if (gap(me, post) <= POST_TILES) known.sought.add(post);
  if (known.sought.size >= posts.length) known.sought.clear();
  const next = posts.filter((post) => !known.sought.has(post)).sort((a, b) => gap(me, a) - gap(me, b))[0];
  if (next && fight.clickDue(visit, "seek", tick, SEEK_TICKS)) write.walk(next.x, next.y, true);
}

/** The tiles of the floor a shot at `target` is clear from, by its nearest tile. */
function clearings({ me, reach, read, queries }, target, floor) {
  const size = target.size ?? 1;
  const nearest = (at, low) => Math.min(low + size - 1, Math.max(low, at));
  const found = new Set();
  const tiles = [];
  for (let x = floor.minX; x <= floor.maxX; x++) for (let y = floor.minY; y <= floor.maxY; y++) {
    const away = from({ x, y }, target);
    if (away < 1 || away > reach || queries.tileBlocked(read.self(), { x, y, z: me.z })) continue;
    if (!queries.projectileClear(read.self(), { x, y, z: me.z }, { x: nearest(x, target.x), y: nearest(y, target.y), z: me.z })) continue;
    found.add(key(x, y));
    tiles.push({ x, y });
  }
  return { found, tiles };
}

/** How many steps every tile of the floor is from the nearest of `tiles`, round whatever is in the way. */
function strides({ me, read, queries }, tiles, floor) {
  const steps = new Map(tiles.map(({ x, y }) => [key(x, y), 0]));
  const edge = [...tiles];
  for (let next = 0; next < edge.length; next++) {
    const { x, y } = edge[next];
    for (let dx = -1; dx <= 1; dx++) for (let dy = -1; dy <= 1; dy++) {
      const at = { x: x + dx, y: y + dy };
      if (steps.has(key(at.x, at.y)) || !inside(floor, at) || queries.tileBlocked(read.self(), { ...at, z: me.z })) continue;
      steps.set(key(at.x, at.y), steps.get(key(x, y)) + 1);
      edge.push(at);
    }
  }
  return steps;
}

/** Goes for `target`: by the shortest way while it is far, then tile by tile. `harm(on, x, y)`: what the tile costs on that tick. */
function engage(stage, { target, harm = () => 0, floor = around(stage), ...how }) {
  const { me, own, reach, room, tick } = stage;
  const cost = (ahead, x, y) => harm(tick + ahead + 1, x, y);
  const safe = !cost(0, me.x, me.y);
  if (!target && !how.far && room.posts && safe) {
    seek(stage);
    return;
  }
  let far = target && from(me, target) > reach + APPROACH_TILES;
  if (target && !far && own !== "melee" && how.style !== "melee") {
    const { found, tiles } = clearings(stage, target, floor);
    const steps = tiles.length ? strides(stage, tiles, floor) : new Map();
    if (steps.has(key(me.x, me.y))) Object.assign(how, { hits: (x, y) => found.has(key(x, y)), far: (x, y) => steps.get(key(x, y)) ?? Infinity });
    else far = true;
  }
  act(stage, { target, floor, cost, ...how, chase: how.chase || (!!far && safe) });
}

module.exports = { apart, around, engage, living, seek, strides, thrown, under };
