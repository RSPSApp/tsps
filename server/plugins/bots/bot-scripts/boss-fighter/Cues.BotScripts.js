"use strict";

// What a boss fighter has seen coming: the projectiles thrown at it and the graphics that mark a tile about to
// be hit. Each cue is noticed after the player's reaction delay, or missed. Pure functions over plain data (the
// boss's facts in `sdk.data.server.bossFight` say what each id means), so every rule can be tested without a game.

const randomBetween = ([min, max], random) => min + Math.floor(random() * (max - min + 1));

function newMemory() {
  return { seen: new Map(), attacks: [], falling: [] };
}

/** One roll per cue: the tick it is noticed on, or Infinity for one the player misses. */
function noticedAt(tick, skill, random) {
  const delay = randomBetween(skill.reactionTicks, random);
  return random() * 100 < skill.mistakePercent ? Infinity : tick + delay;
}

const aimedAt = (projectile, myIndex) => projectile.target?.index === undefined || projectile.target.index === myIndex;

/** The ticks a projectile flies: the table's, else as long as the client draws it (30 client cycles a tick). */
const flightTicks = (projectile, cue) => cue.landsAfter ?? Math.max(1, Math.ceil(projectile.speed / 30));

/** The tiles within `radius` of one, as the memory's keys. */
function tilesAround({ x, y }, radius) {
  const tiles = new Set();
  for (let dx = -radius; dx <= radius; dx++) for (let dy = -radius; dy <= radius; dy++) tiles.add(`${x + dx},${y + dy}`);
  return tiles;
}

/** Adds what the client shows now to the memory and forgets what has landed. */
function remember(memory, boss, { tick, myIndex, projectiles, graphics }, skill, random = Math.random) {
  const firstSight = (key) => {
    if (memory.seen.has(key)) return false;
    memory.seen.set(key, tick);
    return true;
  };
  // What falls in one tick falls together: the player sees the whole shower or misses it.
  const showers = new Map();
  const falls = (seenTick, landsAfter, tiles) => {
    const key = `${seenTick}+${landsAfter}`;
    if (!showers.has(key)) showers.set(key, { landsAt: seenTick + landsAfter, noticedAt: noticedAt(tick, skill, random), tiles: new Set() });
    for (const tile of tiles) showers.get(key).tiles.add(tile);
  };
  for (const projectile of projectiles) {
    const attack = boss.projectiles[projectile.id];
    // Thrown at a tile (`area`: how far it bursts): step out of it. Thrown at a player: protect from it.
    if (attack && projectile.target?.index === undefined && attack.area !== undefined) {
      if (firstSight(`p${projectile.id}@${projectile.tick}:${projectile.to.x},${projectile.to.y}`)) {
        falls(projectile.tick, flightTicks(projectile, attack), tilesAround(projectile.to, attack.area));
      }
      continue;
    }
    if (!attack?.style || !aimedAt(projectile, myIndex) || !firstSight(`p${projectile.id}@${projectile.tick}`)) continue;
    memory.attacks.push({ style: attack.style, landsAt: projectile.tick + flightTicks(projectile, attack), noticedAt: noticedAt(tick, skill, random) });
  }
  for (const graphic of graphics) {
    const fall = boss.fallingGraphics[graphic.id];
    if (!fall || !firstSight(`g${graphic.id}@${graphic.tick}:${graphic.x},${graphic.y}`)) continue;
    falls(graphic.tick, fall.landsAfter, tilesAround(graphic, fall.area ?? 0));
  }
  memory.falling.push(...showers.values());
  memory.attacks = memory.attacks.filter((attack) => attack.landsAt >= tick);
  memory.falling = memory.falling.filter((shower) => shower.landsAt >= tick);
  for (const [key, at] of memory.seen) if (tick - at > 30) memory.seen.delete(key);
}

/** The style to protect against now: the next noticed attack to land, else what the boss does between them. */
function incomingStyle(memory, boss, tick) {
  const next = memory.attacks
    .filter((attack) => attack.noticedAt <= tick && attack.landsAt >= tick)
    .sort((a, b) => a.landsAt - b.landsAt)[0];
  return next?.style ?? boss.restingStyle;
}

/** The ticks until something the player noticed lands on a tile, or null when the tile is safe. */
function landsOnIn(memory, tile, tick) {
  const landings = memory.falling
    .filter((shower) => shower.noticedAt <= tick && shower.tiles.has(`${tile.x},${tile.y}`))
    .map((shower) => shower.landsAt - tick);
  return landings.length ? Math.min(...landings) : null;
}

/** Whether something the player noticed is still to land within `radius` tiles: no moment to walk up to the boss. */
function landsNear(memory, tile, tick, radius) {
  return memory.falling.some((shower) => shower.noticedAt <= tick && shower.landsAt >= tick
    && [...shower.tiles].some((key) => {
      const [x, y] = key.split(",").map(Number);
      return Math.max(Math.abs(x - tile.x), Math.abs(y - tile.y)) <= radius;
    }));
}

/** Tiles between a tile and a body of `size` with its south-west corner on `corner` (0: under it). */
function distanceTo(tile, corner, size) {
  const dx = Math.max(corner.x - tile.x, 0, tile.x - (corner.x + size - 1));
  const dy = Math.max(corner.y - tile.y, 0, tile.y - (corner.y + size - 1));
  return { dx, dy, tiles: Math.max(dx, dy) };
}

/** Whether a weapon of this reach hits the body from the tile (a one-tile reach not over a corner). */
function inReach(tile, corner, size, reach) {
  const { dx, dy, tiles } = distanceTo(tile, corner, size);
  return tiles >= 1 && tiles <= reach && (reach > 1 || dx + dy === 1);
}

const MAX_STEP = 3;
/** Out of reach of the boss, a dodge can wait until this many ticks before the landing. */
const LAST_MOMENT_TICKS = 3;

/**
 * The tile to step to, or null to stay: the nearest open tile nothing noticed falls on, within reach of the boss
 * when there is one. With none in reach the player fights on and leaves at the last moment.
 */
function dodgeTile(memory, boss, { tick, me, corner, reach, blocked }) {
  const landsIn = landsOnIn(memory, me, tick);
  if (landsIn === null) return null;
  let best = null;
  for (let dx = -MAX_STEP; dx <= MAX_STEP; dx++) {
    for (let dy = -MAX_STEP; dy <= MAX_STEP; dy++) {
      const tile = { x: me.x + dx, y: me.y + dy, z: me.z };
      if (tile.x < boss.floor.minX || tile.x > boss.floor.maxX || tile.y < boss.floor.minY || tile.y > boss.floor.maxY) continue;
      if (landsOnIn(memory, tile, tick) !== null || blocked(tile)) continue;
      if (corner && distanceTo(tile, corner, boss.size).tiles === 0) continue;
      const reaches = !!corner && inReach(tile, corner, boss.size, reach);
      const score = Math.max(Math.abs(dx), Math.abs(dy)) + (Math.abs(dx) + Math.abs(dy)) / 10 + (corner && !reaches ? 10 : 0);
      if (!best || score < best.score) best = { tile, score, reaches };
    }
  }
  if (!best || (corner && !best.reaches && landsIn > LAST_MOMENT_TICKS)) return null;
  return best.tile;
}

module.exports = { newMemory, remember, incomingStyle, landsOnIn, landsNear, dodgeTile, inReach, distanceTo, LAST_MOMENT_TICKS };
