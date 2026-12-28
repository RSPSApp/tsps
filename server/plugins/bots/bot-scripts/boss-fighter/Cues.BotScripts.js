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

/** Adds what the client shows now to the memory and forgets what has landed. */
function remember(memory, boss, { tick, myIndex, projectiles, graphics }, skill, random = Math.random) {
  const firstSight = (key) => {
    if (memory.seen.has(key)) return false;
    memory.seen.set(key, tick);
    return true;
  };
  for (const projectile of projectiles) {
    const attack = boss.projectiles[projectile.id];
    if (!attack || !aimedAt(projectile, myIndex) || !firstSight(`p${projectile.id}@${projectile.tick}`)) continue;
    memory.attacks.push({ style: attack.style, landsAt: projectile.tick + attack.landsAfter, noticedAt: noticedAt(tick, skill, random) });
  }
  // Graphics of one tick fall together: the player sees the whole shower or misses it.
  const showers = new Map();
  for (const graphic of graphics) {
    const fall = boss.fallingGraphics[graphic.id];
    if (!fall || !firstSight(`g${graphic.id}@${graphic.tick}:${graphic.x},${graphic.y}`)) continue;
    if (!showers.has(graphic.tick)) {
      showers.set(graphic.tick, { landsAt: graphic.tick + fall.landsAfter, noticedAt: noticedAt(tick, skill, random), tiles: new Set() });
    }
    showers.get(graphic.tick).tiles.add(`${graphic.x},${graphic.y}`);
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

module.exports = { newMemory, remember, incomingStyle, landsOnIn, dodgeTile, inReach, distanceTo, LAST_MOMENT_TICKS };
