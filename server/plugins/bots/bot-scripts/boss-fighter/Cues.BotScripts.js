"use strict";

// What a boss fighter has seen coming: the projectiles thrown at it, the graphics that mark a tile about to
// be hit and the boss winding up. Each cue is noticed after the player's reaction delay, or missed. Pure functions over plain data (the
// boss's facts in `sdk.data.server.bossFight` say what each id means), so every rule can be tested without a game.

const randomBetween = ([min, max], random) => min + Math.floor(random() * (max - min + 1));

function newMemory() {
  return { seen: new Map(), attacks: [], falling: [], pools: new Set(), moving: null, immune: null };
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

/** The tiles a boss's body covers, its south-west corner on `corner`. */
function bodyTiles(corner, size) {
  const tiles = [];
  for (let dx = 0; dx < size; dx++) for (let dy = 0; dy < size; dy++) tiles.push(`${corner.x + dx},${corner.y + dy}`);
  return tiles;
}

/** Which way a boss turns to someone: -1, 0 or 1 on each axis, from the middle of its body. */
function facing(corner, size, target) {
  const middle = (size - 1) / 2;
  return { x: target.x - corner.x - middle, y: target.y - corner.y - middle };
}

/** What a wind-up hits, by the shape the boss's facts give it, aimed at where the player stands when it starts. */
const SHAPES = {
  /** As many tiles as it is wide on the side it faces, just before it; as many from the corner either way when it faces one. */
  front({ corner, size, target }) {
    const aim = facing(corner, size, target);
    const dx = Math.sign(aim.x);
    const dy = Math.sign(aim.y) || (dx ? 0 : 1);
    // The ring's tile it turns to: past the middle of a side, or past a corner.
    const past = { x: dx < 0 ? corner.x - 1 : corner.x + size, y: dy < 0 ? corner.y - 1 : corner.y + size };
    const tiles = new Set();
    for (let along = 0; along < size; along++) {
      if (dx && dy) {
        tiles.add(`${past.x - dx * along},${past.y}`);
        tiles.add(`${past.x},${past.y - dy * along}`);
      } else {
        tiles.add(dx ? `${past.x},${corner.y + along}` : `${corner.x + along},${past.y}`);
      }
    }
    return tiles;
  },
  /** Everything it runs over: its body moved `length` tiles along the axis it mostly faces. */
  dash({ corner, size, target, length }) {
    const aim = facing(corner, size, target);
    const alongX = Math.abs(aim.x) > Math.abs(aim.y);
    const step = alongX ? { x: Math.sign(aim.x), y: 0 } : { x: 0, y: Math.sign(aim.y) || 1 };
    const tiles = new Set();
    for (let moved = 0; moved <= length; moved++) {
      for (const tile of bodyTiles({ x: corner.x + step.x * moved, y: corner.y + step.y * moved }, size)) tiles.add(tile);
    }
    return tiles;
  },
};

/** Adds what the client shows now to the memory and forgets what has landed. `me` and `bodies` (the boss) are for its wind-ups, `pools` the objects that hurt whoever stands on them. */
function remember(memory, boss, { tick, myIndex, projectiles, graphics, me = null, bodies = [], pools = [] }, skill, random = Math.random) {
  memory.pools = new Set(pools.map(({ x, y }) => `${x},${y}`));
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
    if (attack?.immuneFor && aimedAt(projectile, myIndex) && firstSight(`i${projectile.id}@${projectile.tick}`)) {
      memory.immune = { from: tick + randomBetween(skill.reactionTicks, random), until: projectile.tick + attack.immuneFor };
    }
    if (!attack?.style || !aimedAt(projectile, myIndex) || !firstSight(`p${projectile.id}@${projectile.tick}`)) continue;
    memory.attacks.push({ style: attack.style, landsAt: projectile.tick + flightTicks(projectile, attack), noticedAt: noticedAt(tick, skill, random) });
  }
  for (const graphic of graphics) {
    const fall = boss.fallingGraphics[graphic.id];
    if (!fall || !firstSight(`g${graphic.id}@${graphic.tick}:${graphic.x},${graphic.y}`)) continue;
    falls(graphic.tick, fall.landsAfter, tilesAround(graphic, fall.area ?? 0));
  }
  for (const body of bodies) {
    const windUp = boss.animations?.[body.animation];
    if (!windUp || tick - body.animationTick > windUp.landsAfter || !firstSight(`a${body.index}:${body.animation}@${body.animationTick}`)) continue;
    if (windUp.keepMoving) {
      // Nobody misses a volley: at worst it is noticed late.
      memory.moving = { from: tick + randomBetween(skill.reactionTicks, random), until: body.animationTick + windUp.keepMoving };
    } else if (windUp.style) {
      memory.attacks.push({ style: windUp.style, landsAt: body.animationTick + windUp.landsAfter, noticedAt: noticedAt(tick, skill, random) });
    } else {
      falls(body.animationTick, windUp.landsAfter, SHAPES[windUp.shape]({ corner: body, size: boss.size, target: me, length: windUp.length }));
    }
  }
  memory.falling.push(...showers.values());
  memory.attacks = memory.attacks.filter((attack) => attack.landsAt >= tick);
  memory.falling = memory.falling.filter((shower) => shower.landsAt >= tick);
  for (const [key, at] of memory.seen) if (tick - at > 30) memory.seen.delete(key);
}

/** The style to protect against now: the next noticed attack to land, else what the boss does between them (`afar`: to one out of its reach). */
function incomingStyle(memory, boss, tick, afar = false) {
  const next = memory.attacks
    .filter((attack) => attack.noticedAt <= tick && attack.landsAt >= tick)
    .sort((a, b) => a.landsAt - b.landsAt)[0];
  return next?.style ?? ((afar && boss.fromAfar) || boss.restingStyle);
}

/** The ticks until something the player noticed lands on a tile (0: it already hurts there), or null when the tile is safe. */
function landsOnIn(memory, tile, tick) {
  if (memory.pools.has(`${tile.x},${tile.y}`)) return 0;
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

/** Whether a volley aimed at where the player stands is on: standing still for a tick is being hit. */
const mustKeepMoving = (memory, tick) => !!memory.moving && tick >= memory.moving.from && tick < memory.moving.until;

/** Whether the boss is known to take no damage now: a blow at it would only delay the next one that counts. */
const isImmune = (memory, tick) => !!memory.immune && tick >= memory.immune.from && tick < memory.immune.until;

const NEIGHBOURS = [-1, 0, 1].flatMap((dx) => [-1, 0, 1].map((dy) => ({ dx, dy }))).filter(({ dx, dy }) => dx || dy);

/** Tiles of one leg of a walk that must not stop, and how near its end the next leg is clicked: a click takes a tick or two to count. */
const STRIDE_TILES = 4;
const STRIDE_AHEAD = 2;

/**
 * Where to walk while standing still hurts: the end of a straight leg clear of pools and landings, with the most ways on
 * from it. The leg under way is kept until its end is near.
 */
function strideTile(memory, boss, { tick, me, corner, blocked }) {
  const open = (x, y) => {
    const tile = { x, y, z: me.z };
    return x >= boss.floor.minX && x <= boss.floor.maxX && y >= boss.floor.minY && y <= boss.floor.maxY
      && landsOnIn(memory, tile, tick) === null && !(corner && distanceTo(tile, corner, boss.size).tiles === 0) && !blocked(tile);
  };
  const leg = memory.moving.leg;
  if (leg && open(leg.x, leg.y) && Math.max(Math.abs(leg.x - me.x), Math.abs(leg.y - me.y)) > STRIDE_AHEAD) return leg;
  let best = null;
  for (const { dx, dy } of NEIGHBOURS) {
    let length = 0;
    while (length < STRIDE_TILES && open(me.x + dx * (length + 1), me.y + dy * (length + 1))) length++;
    if (!length) continue;
    const [x, y] = [me.x + dx * length, me.y + dy * length];
    const ways = NEIGHBOURS.filter((next) => open(x + next.dx, y + next.dy)).length;
    // Turning straight back would stand still for a tick.
    const back = memory.moving.way && dx === -memory.moving.way.dx && dy === -memory.moving.way.dy;
    const score = length * 10 + ways - (back ? 25 : 0);
    if (!best || score > best.score) best = { tile: { x, y, z: me.z }, way: { dx, dy }, score };
  }
  if (!best) return null;
  memory.moving.leg = best.tile;
  memory.moving.way = best.way;
  return best.tile;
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

module.exports = { newMemory, remember, incomingStyle, landsOnIn, landsNear, dodgeTile, mustKeepMoving, isImmune, strideTile, inReach, distanceTo, LAST_MOMENT_TICKS };
