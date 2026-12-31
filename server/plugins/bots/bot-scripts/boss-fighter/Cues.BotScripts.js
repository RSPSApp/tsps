"use strict";

// What a boss fighter has seen coming: the projectiles thrown at it, the graphics that mark a tile about to
// be hit and the boss winding up. Each cue is noticed after the player's reaction delay, or missed. Pure functions over plain data (the
// boss's facts in `sdk.data.server.bossFight` say what each id means), so every rule can be tested without a game.

const randomBetween = ([min, max], random) => min + Math.floor(random() * (max - min + 1));

function newMemory() {
  return { seen: new Map(), attacks: [], falling: [], pools: new Set(), moving: null, immune: null, last: null, cage: null, orbs: [], shelter: null, marked: false, begun: null, turns: [], styles: [], stood: new Map(), unprayed: null, beats: new Map(), standing: new Set(), auraSeen: new Map() };
}

/** For how many ticks a player remembers where it stood. */
const STOOD_TICKS = 10;

/** Of a boss with two styles, the one it changes to. */
const OTHER_STYLE = { ranged: "magic", magic: "ranged" };

/** One roll per cue: the tick it is noticed on, or Infinity for one the player misses. */
function noticedAt(tick, skill, random) {
  const delay = randomBetween(skill.reactionTicks, random);
  return random() * 100 < skill.mistakePercent ? Infinity : tick + delay;
}

/** What is awaited, not only seen: it may be missed, but it is not noticed late. */
const awaited = (skill) => ({ ...skill, reactionTicks: [0, 0] });
/** Whether the wind-up that tells of an attack was seen a moment ago. */
const foretold = (memory, { foretold: sign }, tick) => !!sign && tick - (memory.wound?.get(sign.animation) ?? -Infinity) <= sign.within;

const aimedAt = ({ target }, myIndex) => target?.index === undefined || (target.index === myIndex && target.player !== false);

/** The ticks a projectile flies: the table's, else as long as the client draws it (30 client cycles a tick). */
const flightTicks = (projectile, cue) => cue.landsAfter ?? Math.max(1, Math.ceil(projectile.speed / 30));

/** How long an orb's mark counts: so long as is known (`landsAfter`), or as the ball thrown at it that tick flies (`projectile`). */
function orbFlight(orb, mark, projectiles) {
  const ball = projectiles.find((each) => each.id === orb.projectile && each.tick === mark.tick && each.to.x === mark.x && each.to.y === mark.y);
  return ball ? flightTicks(ball, {}) : orb.landsAfter ?? 0;
}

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

/** Further than any lair's floor goes from the boss in it. */
const HALF_FLOOR_TILES = 15;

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
  /** Where the player stood as it began, and as many tiles round it (`length`). */
  under({ target, length }) {
    return new Set(bodyTiles({ x: target.x - length, y: target.y - length }, 1 + length * 2));
  },
  /** Its own tiles and as many more round them (`length`). */
  around({ corner, size, length }) {
    return new Set(bodyTiles({ x: corner.x - length, y: corner.y - length }, size + length * 2));
  },
  /** Half the floor: the side of the line through its middle that lies between where it faces and the hand (`side`) it swings from. */
  half({ corner, size, target, side }) {
    const aim = facing(corner, size, target);
    const front = Math.abs(aim.x) >= Math.abs(aim.y) ? { x: aim.x >= 0 ? 1 : -1, y: 0 } : { x: 0, y: aim.y >= 0 ? 1 : -1 };
    const hand = side === "right" ? { x: front.y, y: -front.x } : { x: -front.y, y: front.x };
    const [sx, sy] = [front.x + hand.x, front.y + hand.y];
    const middle = (size - 1) / 2;
    const tiles = new Set([`${corner.x + middle},${corner.y + middle}`]);
    for (let dx = -HALF_FLOOR_TILES; dx <= HALF_FLOOR_TILES; dx++) for (let dy = -HALF_FLOOR_TILES; dy <= HALF_FLOOR_TILES; dy++) {
      const along = sx * dx + sy * dy;
      // Of the line itself only the end to the left of where the half points.
      if (along > 0 || (along === 0 && sx * dy - sy * dx > 0)) tiles.add(`${corner.x + middle + dx},${corner.y + middle + dy}`);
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

/** Adds what the client shows now to the memory and forgets what has landed. `me` and `bodies` (the boss) are for its wind-ups, `pools` the objects that hurt whoever stands on them, `bursters` the living helpers that burst by the player, `callers` the row that attacks one after another. */
function remember(memory, boss, { tick, myIndex, projectiles, graphics, me = null, bodies = [], pools = [], bursters = [], callers = [], sweepers = [], markers = [], strikers = [], shelter = null, covers = [], otherSign = false, blocked = () => false }, skill, random = Math.random) {
  memory.pools = new Set(pools.map(({ x, y }) => `${x},${y}`));
  const firstSight = (key) => {
    if (memory.seen.has(key)) return false;
    memory.seen.set(key, tick);
    return true;
  };
  // A boss aims before the player's step of that tick: at where it stood the tick before the wind-up shows.
  if (me) memory.stood.set(tick, { x: me.x, y: me.y, z: me.z });
  memory.stood.delete(tick - STOOD_TICKS);
  // What falls in one tick falls together: the player sees the whole shower or misses it.
  const showers = new Map();
  const falls = (seenTick, landsAfter, tiles, lasts = 0, expected = false) => {
    const key = `${seenTick}+${landsAfter}+${lasts}`;
    if (!showers.has(key)) {
      const landsAt = seenTick + landsAfter;
      const noticed = noticedAt(tick, expected ? { ...skill, reactionTicks: [0, 0] } : skill, random);
      // What stays on the floor is seen by anyone, if only once it lies there.
      showers.set(key, { landsAt, until: landsAt + lasts, noticedAt: lasts ? Math.min(noticed, Math.max(tick, landsAt)) : noticed, tiles: new Set() });
    }
    for (const tile of tiles) showers.get(key).tiles.add(tile);
  };
  for (const body of bodies) (memory.wound ??= new Map()).set(body.animation, body.animationTick);
  for (const projectile of projectiles) {
    const attack = boss.projectiles[projectile.id];
    // It bursts where it lands (`area`: how far): step out of it. Else it follows a player: protect from it.
    if (attack?.area !== undefined) {
      if (firstSight(`p${projectile.id}@${projectile.tick}:${projectile.to.x},${projectile.to.y}`)) {
        falls(projectile.tick, flightTicks(projectile, attack), tilesAround(projectile.to, attack.area));
      }
      continue;
    }
    // It covers so many tiles from the one it is thrown at, its south-west one.
    if (attack?.wide) {
      if (firstSight(`p${projectile.id}@${projectile.tick}:${projectile.to.x},${projectile.to.y}`)) {
        falls(projectile.tick, flightTicks(projectile, attack), bodyTiles(projectile.to, attack.wide));
      }
      continue;
    }
    if (attack?.immuneFor && aimedAt(projectile, myIndex) && firstSight(`i${projectile.id}@${projectile.tick}`)) {
      memory.immune = { from: tick + randomBetween(skill.reactionTicks, random), until: projectile.tick + attack.immuneFor };
    }
    if (!attack?.style || !aimedAt(projectile, myIndex) || !firstSight(`p${projectile.id}@${projectile.tick}+${flightTicks(projectile, attack)}`)) continue;
    memory.attacks.push({ style: attack.style, hits: attack.hits, begunAt: projectile.tick, landsAt: projectile.tick + flightTicks(projectile, attack), noticedAt: noticedAt(tick, foretold(memory, attack, tick) ? awaited(skill) : skill, random) });
  }
  for (const graphic of graphics) {
    const orb = boss.orbs?.[graphic.id];
    if (orb && firstSight(`o${graphic.id}@${graphic.tick}:${graphic.x},${graphic.y}`)) {
      memory.orbs.push({ x: graphic.x, y: graphic.y, noticedAt: noticedAt(tick, skill, random), until: graphic.tick + orbFlight(orb, graphic, projectiles), stays: orb.stays });
    }
    if (boss.waves?.includes(graphic.id)) {
      rollOn(memory, graphic, tick, skill, random);
      continue;
    }
    const fall = boss.fallingGraphics[graphic.id];
    if (!fall || !firstSight(`g${graphic.id}@${graphic.tick}:${graphic.x},${graphic.y}`)) continue;
    // Of a shower that comes down over a while each graphic starts as late as its own delay says.
    const later = fall.delayed === undefined ? 0 : Math.round(((graphic.delay ?? 0) - fall.delayed) / CYCLES_PER_TICK);
    falls(graphic.tick, fall.landsAfter + later, tilesAround(graphic, fall.area ?? 0), fall.lasts, inBeat(memory, `g${graphic.id}`, graphic.tick, fall.beat));
  }
  // Its mark is up for one blast: gone, the next may be on the same tile.
  if (!shelter) memory.marked = false;
  else if (!memory.marked) {
    memory.marked = true;
    // Nobody misses the only safe tile: at worst it is seen late.
    memory.shelter = { x: shelter.x, y: shelter.y, from: tick + randomBetween(skill.reactionTicks, random), until: tick + boss.shelter.lasts };
  }
  shutIn(memory, boss, { tick, graphics, me }, skill, random);
  for (const body of bodies) {
    const windUp = boss.animations?.[body.animation];
    if (!windUp || tick - body.animationTick > windUp.landsAfter || !firstSight(`a${body.index}:${body.animation}@${body.animationTick}`)) continue;
    if (windUp.keepMoving) {
      // Nobody misses a volley: at worst it is noticed late.
      memory.moving = { from: tick + randomBetween(skill.reactionTicks, random), until: body.animationTick + windUp.keepMoving, pauses: windUp.pauses };
    } else if (windUp.unprayed) {
      memory.unprayed = { from: noticedAt(tick, skill, random), until: body.animationTick + windUp.landsAfter };
      if (windUp.switches) memory.turns.push({ noticedAt: noticedAt(tick, skill, random) });
    } else if (windUp.switches) {
      memory.turns.push({ noticedAt: noticedAt(tick, skill, random) });
    } else if (windUp.style) {
      // Nobody misses the one blow the whole fight is about: at worst it is noticed late.
      const noticed = windUp.watched ? tick + randomBetween(skill.reactionTicks, random) : noticedAt(tick, skill, random);
      for (const after of windUp.strikes ?? [windUp.landsAfter]) {
        memory.attacks.push({ style: windUp.style, begunAt: body.animationTick, landsAt: body.animationTick + after, noticedAt: noticed, flick: windUp.flick && skill.flicks });
      }
    } else {
      falls(body.animationTick, windUp.landsAfter, SHAPES[windUp.shape]({ corner: body, size: body.size ?? boss.size, target: memory.stood.get(body.animationTick - 1) ?? me, length: windUp.length, side: windUp.side }), 0, inBeat(memory, `a${body.animation}`, body.animationTick, windUp.beat));
    }
  }
  const { rocks } = boss.cover ?? {};
  for (const rock of rocks ? projectiles.filter(({ id }) => id === rocks.projectile) : []) {
    if (!firstSight(`c${rock.id}@${rock.tick}:${rock.to.x},${rock.to.y}`)) continue;
    // A new rain: the last one is long over.
    if (!memory.rocks || rock.tick - memory.rocks.tick > rocks.apart) memory.rocks = { thrown: [], tick: rock.tick };
    memory.rocks.thrown.push({ x: rock.to.x, y: rock.to.y });
    memory.rocks.tick = rock.tick;
    if (memory.rocks.thrown.length !== rocks.count || !me) continue;
    const until = rock.tick + rocks.blastAfter;
    const behind = behindLast(boss, memory.rocks.thrown, { me, blocked, steps: (until - tick - 1) * 2 });
    // It counted them, so the last is no surprise.
    if (behind) memory.shelter = { ...behind, from: tick, until, off: memory.rocks.thrown.map(({ x, y }) => `${x},${y}`) };
  }
  // A blast over the whole room: behind something that stands in its way.
  const warned = boss.cover && me && bodies.find((body) => {
    const sign = boss.cover.animations[body.animation];
    return sign && tick - body.animationTick < sign.landsAfter;
  });
  // The same sign can open another attack: what comes with that one tells them apart.
  if (otherSign) memory.shelter = null;
  else if (warned && firstSight(`v${warned.index}@${warned.animationTick}`)) {
    const until = warned.animationTick + boss.cover.animations[warned.animation].landsAfter;
    // Unless it already goes behind the last rock thrown.
    const behind = memory.shelter?.until !== until && coverTile(boss, { me, covers, blocked, tiles: (until - tick - COVER_SPARE_TICKS) * 2 });
    if (behind) memory.shelter = { ...behind, from: tick + randomBetween(skill.reactionTicks, random), until };
  }
  // A row that attacks one after another: the prayer that counts is the one up as each attacks, so the next is up the tick before.
  const row = callers.filter((npc) => firstSight(`r${npc.index}`)).sort((a, b) => a.x - b.x);
  row.forEach((npc, place) => {
    memory.attacks.push({ style: boss.row.styles[npc.id], landsAt: tick + boss.row.first + place * boss.row.every, noticedAt: noticedAt(tick, skill, random) });
  });
  // One that comes to burst by the player: out of its blast before it goes off.
  for (const npc of bursters) {
    if (!me || distanceTo(me, npc, npc.size ?? 1).tiles > boss.burster.near || !firstSight(`b${npc.index}`)) continue;
    falls(tick, boss.burster.landsAfter, SHAPES.around({ corner: npc, size: npc.size ?? 1, length: boss.burster.length }));
  }
  // One that throws a blade over the floor: every tile of its lane from when the blade gets there.
  // They come and go so fast that the next one can go by the number of the last: new is one that was not there the tick before.
  // One that stands still where it comes up is known by its place too.
  const nameOf = (npc) => `${npc.index}:${npc.id}${strikers.includes(npc) ? `@${npc.x},${npc.y}` : ""}`;
  const comesUp = (npc) => !memory.standing.has(nameOf(npc));
  for (const npc of sweepers.filter(comesUp)) {
    const sweep = boss.sweeps[npc.id];
    for (const { tiles, after } of lane(boss, npc, sweep)) falls(tick, sweep.landsAfter + after, tiles, 1);
  }
  // One that shows where something is about to come up: all of its tiles, or a cone from its tip towards the middle of the floor.
  for (const npc of markers.filter(comesUp)) {
    const mark = boss.marks[npc.id];
    falls(tick, mark.landsAfter, mark.cone ? coneTiles(boss, npc, mark.cone) : bodyTiles(npc, npc.size ?? 1), mark.lasts, inBeat(memory, `m${npc.id}@${npc.x},${npc.y}`, tick, mark.beat));
  }
  // One that strikes along a line, from the middle of its body through where the player stood as it came up.
  for (const npc of me ? strikers.filter(comesUp) : []) {
    const middle = { x: npc.x + ((npc.size ?? 1) - 1) / 2, y: npc.y + ((npc.size ?? 1) - 1) / 2 };
    const [dx, dy] = [Math.sign(me.x - middle.x), Math.sign(me.y - middle.y)];
    falls(tick, boss.rays.landsAfter, Array.from({ length: boss.rays.length }, (_, step) => `${middle.x + dx * (step + 1)},${middle.y + dy * (step + 1)}`));
  }
  memory.standing = new Set([...sweepers, ...markers, ...strikers].map(nameOf));
  memory.falling.push(...showers.values());
  for (const attack of memory.attacks) {
    if (attack.counted || attack.noticedAt > tick) continue;
    attack.counted = true;
    memory.last = attack.style;
    memory.styles.push(attack.style);
  }
  if (memory.turns.some((turn) => turn.noticedAt <= tick)) {
    // Between the two it can come hand to hand for a while: it is the other of the last one from afar.
    memory.last = OTHER_STYLE[memory.last] ?? OTHER_STYLE[memory.styles.findLast((style) => OTHER_STYLE[style])] ?? memory.last;
  }
  memory.turns = memory.turns.filter((turn) => turn.noticedAt > tick && turn.noticedAt < Infinity);
  memory.attacks = memory.attacks.filter((attack) => attack.landsAt >= tick);
  memory.orbs = memory.orbs.filter((orb) => orb.until >= tick && (orb.stays || !(me && orb.x === me.x && orb.y === me.y)));
  memory.falling = memory.falling.filter((shower) => shower.until >= tick);
  for (const shower of memory.falling) if (shower.landsAt < tick && shower.noticedAt <= tick) for (const tile of shower.tiles) memory.pools.add(tile);
  // What steps after the player is on a tile beside its last one next.
  if (boss.stalkers) for (const graphic of graphics) if (boss.stalkers[graphic.id] && tick - graphic.tick <= 1) for (const tile of tilesAround(graphic, 1)) memory.pools.add(tile);
  for (const [key, at] of memory.seen) if (tick - at > 30) memory.seen.delete(key);
}

/** Where a blade thrown over the middle of the floor (`sweeps`) is on each tick from the throw, `inset` tiles in from whoever throws it. */
function lane({ floor }, npc, { size, inset, steps }) {
  const middle = (size - 1) / 2;
  const dx = Math.sign((floor.minX + floor.maxX) / 2 - npc.x - middle);
  const dy = Math.sign((floor.minY + floor.maxY) / 2 - npc.y - middle);
  let gone = inset;
  return [0, ...steps].map((step, after) => {
    gone += step;
    return { after, tiles: bodyTiles({ x: npc.x + dx * gone, y: npc.y + dy * gone }, size) };
  });
}

/** The tiles of a cone (`from`: its tip, from the south-west tile of what shows it; `length`), a tile wider each way with every one towards the middle of the floor. */
function coneTiles({ floor }, npc, { from: [dx, dy], length }) {
  const tip = { x: npc.x + dx, y: npc.y + dy };
  const way = Math.sign((floor.minX + floor.maxX) / 2 - tip.x);
  const tiles = [];
  for (let depth = 0; depth < length; depth++) for (let aside = -depth; aside <= depth; aside++) tiles.push(`${tip.x + way * depth},${tip.y + aside}`);
  return tiles;
}

/** Whether something that comes in a steady `beat` was here a beat ago: from the second on it is waited for. */
function inBeat(memory, key, at, beat) {
  if (!beat) return false;
  const before = memory.beats.get(key) ?? [];
  const last = before.find((tick) => tick < at);
  if (before[0] !== at) memory.beats.set(key, [at, ...before].slice(0, 2));
  return at - last <= beat;
}

/** A cell that went up round the player (`cage`: the graphic on each of its walls): where it is open, and until when it stands. */
function shutIn(memory, boss, { tick, graphics, me }, skill, random) {
  if (memory.cage && tick > memory.cage.until) memory.cage = null;
  if (!boss.cage || !me) return;
  const walls = graphics.filter((graphic) => graphic.id === boss.cage.graphic && tick - graphic.tick <= boss.cage.closesAfter);
  if (!walls.length || memory.seen.has(`c@${walls[0].tick}`)) return;
  memory.seen.set(`c@${walls[0].tick}`, tick);
  const xs = walls.map(({ x }) => x);
  const ys = walls.map(({ y }) => y);
  const [minX, maxX, minY, maxY] = [Math.min(...xs), Math.max(...xs), Math.min(...ys), Math.max(...ys)];
  const shut = new Set(walls.map(({ x, y }) => `${x},${y}`));
  for (let x = minX; x <= maxX; x++) for (let y = minY; y <= maxY; y++) {
    const out = { x: x === minX ? -1 : x === maxX ? 1 : 0, y: y === minY ? -1 : y === maxY ? 1 : 0 };
    if ((!out.x && !out.y) || shut.has(`${x},${y}`)) continue;
    // Nobody misses being shut in: at worst the way out is seen late.
    memory.cage = { gap: { x, y, z: me.z }, beyond: { x: x + out.x, y: y + out.y, z: me.z }, inside: { minX: minX + 1, maxX: maxX - 1, minY: minY + 1, maxY: maxY - 1 },
      from: tick + randomBetween(skill.reactionTicks, random), until: walls[0].tick + boss.cage.closesAfter };
  }
}

/** The way out of a cell the player is in, once noticed: past its opening, or into it where nothing lies beyond. */
function wayOut(memory, { tick, me, blocked }) {
  const { cage } = memory;
  if (!cage || tick < cage.from || me.x < cage.inside.minX || me.x > cage.inside.maxX || me.y < cage.inside.minY || me.y > cage.inside.maxY) return null;
  return blocked(cage.beyond) ? cage.gap : cage.beyond;
}

/** Whether anything in `covers` stands on the straight line from one tile to another. */
function covered(from, to, covers, sight = false) {
  if (sight) {
    const between = sightTiles(from, to);
    return covers.some((cover) => between.has(`${cover.x},${cover.y}`));
  }
  const steps = Math.max(Math.abs(to.x - from.x), Math.abs(to.y - from.y)) * 4;
  for (let i = 1; i < steps; i++) {
    const [x, y] = [Math.round(from.x + ((to.x - from.x) * i) / steps), Math.round(from.y + ((to.y - from.y) * i) / steps)];
    if (x === to.x && y === to.y) return false;
    if (covers.some((cover) => cover.x === x && cover.y === y)) return true;
  }
  return false;
}

/** The tiles a line of sight passes between two tiles, both left out: along its longer side a tile at a time, and both tiles where it crosses to the next row. */
function sightTiles(from, to) {
  const [dx, dy] = [to.x - from.x, to.y - from.y];
  const level = Math.abs(dx) > Math.abs(dy), steps = Math.max(Math.abs(dx), Math.abs(dy)), tiles = new Set();
  const [ahead, aside] = level ? [dx, dy] : [dy, dx];
  // The game keeps the shorter side in 65536ths of a tile, from the middle of the first.
  const slope = steps && Math.trunc((aside * 65536) / steps);
  let at = (level ? from.y : from.x) * 65536 + 32768 - (aside < 0 ? 1 : 0);
  for (let step = 1; step <= steps; step++, at += slope) {
    const along = (level ? from.x : from.y) + Math.sign(ahead) * step;
    for (const across of [at, at + slope].map((side) => Math.floor(side / 65536))) tiles.add(level ? `${along},${across}` : `${across},${along}`);
  }
  tiles.delete(`${to.x},${to.y}`);
  return tiles;
}

/** Of the tiles known to be out of sight, the nearest open one that far or nearer; or null. */
function nearestSpot(spots, me, tiles, blocked) {
  const away = ({ x, y }) => Math.max(Math.abs(x - me.x), Math.abs(y - me.y)) + (Math.abs(x - me.x) + Math.abs(y - me.y)) / 10;
  const [spot] = spots.filter((tile) => away(tile) < tiles + 1 && !blocked({ ...tile, z: me.z })).sort((a, b) => away(a) - away(b));
  return spot ? { x: spot.x, y: spot.y, z: me.z } : null;
}

/** The nearest open tile within so many with a cover between it and where the blast comes from, or null. */
function coverTile(boss, { me, covers, blocked, tiles }) {
  const { from, spots } = boss.cover;
  if (spots) return nearestSpot(spots, me, tiles, blocked);
  const { minX, maxX, minY, maxY } = boss.floor;
  let best = null;
  for (let x = Math.max(minX, me.x - tiles); x <= Math.min(maxX, me.x + tiles); x++) {
    for (let y = Math.max(minY, me.y - tiles); y <= Math.min(maxY, me.y + tiles); y++) {
      const tile = { x, y, z: me.z };
      const away = Math.max(Math.abs(x - me.x), Math.abs(y - me.y)) + (Math.abs(x - me.x) + Math.abs(y - me.y)) / 10;
      if ((best && away >= best.away) || covers.some((cover) => cover.x === x && cover.y === y) || !covered(from, tile, covers, boss.cover.sight) || blocked(tile)) continue;
      best = { tile, away };
    }
  }
  return best?.tile ?? null;
}

/** The nearest tile the last of the rocks thrown at the player will shelter once it lies there, clear of where the others land; or null. */
function behindLast(boss, thrown, { me, blocked, steps }) {
  const last = thrown.at(-1);
  const taken = (tile) => blocked(tile) || thrown.some(({ x, y }) => x === tile.x && y === tile.y);
  let best = null;
  for (const [key, away] of walkable(me, taken, steps)) {
    const [x, y] = key.split(",").map(Number);
    if ((best && away >= best.away) || taken({ x, y, z: me.z }) || !covered(boss.cover.from, { x, y }, [last], boss.cover.sight)) continue;
    best = { tile: { x, y, z: me.z }, away };
  }
  return best?.tile ?? null;
}

/** The tile a blast spares, from when it is noticed until the blast is over; or null. */
const shelterNow = (memory, tick) => (memory.shelter && tick >= memory.shelter.from && tick <= memory.shelter.until ? memory.shelter : null);

/** The nearest of the orbs to walk into before they reach the boss, or the last mark to be on as something lands there (`stays`); or null. */
const orbToTake = (memory, tick, me) => memory.orbs.filter((orb) => orb.noticedAt <= tick)
  .sort((a, b) => (a.stays && b.stays ? b.until - a.until : 0) || Math.max(Math.abs(a.x - me.x), Math.abs(a.y - me.y)) - Math.max(Math.abs(b.x - me.x), Math.abs(b.y - me.y)))[0] ?? null;

/** Prayed instead of a protection: what `incomingStyle` answers for a boss whose shield a Smite drains. */
const SMITE = "smite";

/**
 * The style to protect against while the boss is after someone else: what it does to the whole room (`roomStyle`), else that of
 * whoever is after this player (`minionStyles`). Null when it is after this player, or the boss has neither.
 */
function bystanderStyle(boss, { main, attackers, myIndex }) {
  if (!boss.minionStyles || (main?.interactingPlayer && main.interactingIndex === myIndex)) return null;
  if (main && boss.roomStyle) return boss.roomStyle;
  return attackers.map((npc) => boss.minionStyles[npc.name]).find(Boolean) ?? null;
}

/** The style to protect against now: the next noticed attack to land (of two at once the one that hits harder), else what the boss does between them (`afar`: to one out of its reach). */
function incomingStyle(memory, boss, tick, afar = false) {
  // It punishes a protection prayer: none, until a click for the tick after it is over.
  if (memory.unprayed && tick >= memory.unprayed.from && tick < memory.unprayed.until) return null;
  // The prayer that counts is the one up as it attacks: what flies is past changing, what comes next is what it last did, or the other.
  // One that keeps to a style until it takes turns: known by the first of the other style since it came up.
  if (boss.nextStyle) return boss.nextStyle;
  if (boss.steady || (boss.takesTurns && !memory.styles.includes(OTHER_STYLE[boss.restingStyle]))) return boss.restingStyle;
  // Hand to hand it does not use what it does from afar.
  if (boss.atOnce && boss.fromAfar && !afar) return boss.restingStyle;
  if (boss.atOnce) return (boss.alternates || boss.takesTurns ? OTHER_STYLE[memory.last] : memory.last) ?? boss.restingStyle;
  const coming = memory.attacks
    // A prayer that counts for most as it goes up is clicked the tick before, and not kept on.
    .filter((attack) => attack.noticedAt <= tick && attack.landsAt >= tick && (!attack.flick || attack.landsAt === tick + 1))
    .sort((a, b) => a.landsAt - b.landsAt || (b.hits ?? 0) - (a.hits ?? 0));
  // What lands now is past changing: a click now is for the next tick. With nothing after it, no reason to change.
  const next = coming.find((attack) => attack.landsAt > tick) ?? coming[0];
  // It attacks at a steady pace: a Smite fits between what landed and the next, and the protection is back before that begins.
  const begun = coming.reduce((latest, attack) => Math.max(latest, attack.begunAt ?? -Infinity), memory.begun ?? -Infinity);
  memory.begun = begun;
  if (boss.smite && !(next?.landsAt > tick) && tick - begun < boss.smite.every - 1) return SMITE;
  return next?.style ?? ((boss.repeats && memory.last) || (afar && boss.fromAfar) || boss.restingStyle);
}

/** Client cycles in a tick: what a graphic's delay is told in. */
const CYCLES_PER_TICK = 30;

/** A wave rolls over the floor: every tile shows at once when it gets there, and the player sees the whole of it or misses it. */
function rollOn(memory, graphic, tick, skill, random) {
  if (memory.wave?.tick !== graphic.tick) memory.wave = { tick: graphic.tick, noticedAt: noticedAt(tick, skill, random), arrives: new Map() };
  memory.wave.arrives.set(`${graphic.x},${graphic.y}`, graphic.tick + Math.floor((graphic.delay ?? 0) / CYCLES_PER_TICK));
}

/** Where to step as a wave is about to reach the player: over it, to the nearest tile it has passed or never gets to; or null. */
function overWave(memory, { tick, me, blocked }) {
  const { wave } = memory;
  if (!wave || wave.noticedAt > tick || wave.arrives.get(`${me.x},${me.y}`) !== tick + 1) return null;
  const open = [...walkable(me, blocked, MAX_STEP)].map(([key, steps]) => {
    const [x, y] = key.split(",").map(Number);
    return { x, y, z: me.z, steps, arrives: wave.arrives.get(key) ?? -Infinity };
  });
  return open.filter((tile) => tile.arrives <= tick && landsOnIn(memory, tile, tick) === null)
    .sort((a, b) => a.steps - b.steps || (a.x !== me.x && a.y !== me.y) - (b.x !== me.x && b.y !== me.y))[0] ?? null;
}

/** The ticks until something the player noticed lands on a tile (0: it already hurts there), or null when the tile is safe. */
function landsOnIn(memory, tile, tick) {
  if (memory.pools.has(`${tile.x},${tile.y}`)) return 0;
  const landings = memory.falling
    .filter((shower) => shower.noticedAt <= tick && shower.tiles.has(`${tile.x},${tile.y}`))
    .map((shower) => Math.max(0, shower.landsAt - tick));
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

/** Ticks of a warning that go by before the player is under way, and has to have arrived. */
const COVER_SPARE_TICKS = 2;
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
/** With nowhere to go that near, a blast is run from this far. */
const FAR_STEP = 6;
/** Out of reach of the boss, a dodge can wait until this many ticks before the landing. */
const LAST_MOMENT_TICKS = 3;

/**
 * The tile to step to, or null to stay: the nearest open tile nothing noticed falls on, within reach of the boss
 * when there is one. With none in reach the player fights on and leaves at the last moment.
 */
function dodgeTile(memory, boss, { tick, me, corner, reach, blocked }) {
  const landsIn = landsOnIn(memory, me, tick);
  if (landsIn === null) return null;
  const tileWithin = (step) => nearestSafe(memory, boss, { tick, me, corner, reach, blocked, step });
  const best = tileWithin(MAX_STEP) ?? tileWithin(FAR_STEP);
  // Nothing but pools around, and they hurt less than what comes down: into one, for as short as it can.
  if (!best && boss.poolsMild && landsIn > 0 && landsIn <= LAST_MOMENT_TICKS) {
    return nearestSafe({ ...memory, pools: new Set() }, boss, { tick, me, corner, reach, blocked, step: MAX_STEP })?.tile ?? null;
  }
  if (!best || (corner && !best.reaches && landsIn > LAST_MOMENT_TICKS)) return null;
  return best.tile;
}

/** How much longer than straight a way to a tile may be: round a corner, not round the water. */
const ROUND_TILES = 2;

/** The open tiles a player can walk to in so many steps, each with how many it takes. */
function walkable(me, blocked, steps) {
  const reached = new Map([[`${me.x},${me.y}`, 0]]);
  let edge = [me];
  for (let step = 0; step < steps && edge.length; step++) {
    const next = [];
    for (const at of edge) for (const { dx, dy } of NEIGHBOURS) {
      const tile = { x: at.x + dx, y: at.y + dy, z: me.z };
      const key = `${tile.x},${tile.y}`;
      if (reached.has(key) || blocked(tile) || (dx && dy && (blocked({ ...tile, x: at.x }) || blocked({ ...tile, y: at.y })))) continue;
      reached.set(key, step + 1);
      next.push(tile);
    }
    edge = next;
  }
  return reached;
}

/** The best tile within so many that nothing noticed falls on, and whether the boss is in reach from it; or null. */
function nearestSafe(memory, boss, { tick, me, corner, reach, blocked, step }) {
  let best = null;
  const near = walkable(me, blocked, step + ROUND_TILES);
  for (let dx = -step; dx <= step; dx++) {
    for (let dy = -step; dy <= step; dy++) {
      const tile = { x: me.x + dx, y: me.y + dy, z: me.z };
      if (tile.x < boss.floor.minX || tile.x > boss.floor.maxX || tile.y < boss.floor.minY || tile.y > boss.floor.maxY) continue;
      if (landsOnIn(memory, tile, tick) !== null || !near.has(`${tile.x},${tile.y}`)) continue;
      if (corner && distanceTo(tile, corner, boss.size).tiles === 0) continue;
      const reaches = !!corner && inReach(tile, corner, boss.size, reach);
      const score = Math.max(Math.abs(dx), Math.abs(dy)) + (Math.abs(dx) + Math.abs(dy)) / 10 + (corner && !reaches ? 10 : 0);
      if (!best || score < best.score) best = { tile, score, reaches };
    }
  }
  return best;
}

/** The nearest open tile within reach of a body on which nothing noticed hurts, or null. */
function attackTile(memory, boss, { tick, me, body, size, reach, blocked }) {
  const { minX, maxX, minY, maxY } = boss.floor;
  let best = null;
  for (let x = Math.max(minX, body.x - reach); x < Math.min(maxX + 1, body.x + size + reach); x++) for (let y = Math.max(minY, body.y - reach); y < Math.min(maxY + 1, body.y + size + reach); y++) {
    const tile = { x, y, z: me.z };
    const [dx, dy] = [Math.abs(x - me.x), Math.abs(y - me.y)];
    const score = Math.max(dx, dy) + (dx + dy) / 10;
    if ((best && score >= best.score) || !inReach(tile, body, size, reach) || landsOnIn(memory, tile, tick) !== null || blocked(tile)) continue;
    best = { tile, score };
  }
  return best?.tile ?? null;
}

/** How far round a walk past what hurts it looks. */
const DETOUR_TILES = 24;

/** The next two tiles (a run's tick) of the shortest walk to a tile that stays off what hurts; the tile itself when it is that near or there is no such walk. */
function cleanStep(memory, { me, to, blocked }) {
  if (!memory.pools.size) return to;
  const key = (x, y) => `${x},${y}`;
  const goal = key(to.x, to.y);
  const cameFrom = new Map([[key(me.x, me.y), null]]);
  let edge = [{ x: me.x, y: me.y }];
  while (edge.length && !cameFrom.has(goal)) {
    const next = [];
    for (const at of edge) for (const { dx, dy } of NEIGHBOURS) {
      const tile = { x: at.x + dx, y: at.y + dy, z: me.z };
      if (Math.max(Math.abs(tile.x - me.x), Math.abs(tile.y - me.y)) > DETOUR_TILES || cameFrom.has(key(tile.x, tile.y))) continue;
      if (key(tile.x, tile.y) !== goal && (memory.pools.has(key(tile.x, tile.y)) || blocked(tile))) continue;
      cameFrom.set(key(tile.x, tile.y), at);
      next.push(tile);
    }
    edge = next;
  }
  if (!cameFrom.has(goal)) return to;
  const path = [];
  for (let at = { x: to.x, y: to.y }; at; at = cameFrom.get(key(at.x, at.y))) path.unshift(at);
  const { x, y } = path[Math.min(2, path.length - 1)];
  return { x, y, z: me.z };
}

/** How far off a body that is led about (`kite`) is kept, and how far the player steps for it. */
const KITE_TILES = 3;
const KITE_STEP = 8;

/** Where to step to make a body that fights hand to hand walk: out of its reach, still in the player's own, rather to the middle of the floor than into a corner; or null. */
function kiteTile(memory, boss, { tick, me, body, size, reach, blocked }) {
  const inside = (x, y) => x >= boss.floor.minX && x <= boss.floor.maxX && y >= boss.floor.minY && y <= boss.floor.maxY;
  const middle = { x: (boss.floor.minX + boss.floor.maxX) / 2, y: (boss.floor.minY + boss.floor.maxY) / 2 };
  let best = null;
  for (let dx = -KITE_STEP; dx <= KITE_STEP; dx++) for (let dy = -KITE_STEP; dy <= KITE_STEP; dy++) {
    const tile = { x: me.x + dx, y: me.y + dy, z: me.z };
    const { tiles } = distanceTo(tile, body, size);
    if (!inside(tile.x, tile.y) || tiles < KITE_TILES || tiles > reach || landsOnIn(memory, tile, tick) !== null || blocked(tile)) continue;
    const off = Math.max(Math.abs(tile.x - middle.x), Math.abs(tile.y - middle.y));
    const score = Math.max(Math.abs(dx), Math.abs(dy)) + (Math.abs(dx) + Math.abs(dy)) / 10 + off / 2;
    if (!best || score < best.score) best = { tile, score };
  }
  return best?.tile ?? null;
}

/** The most ticks of running looked ahead: the floor is small, and it turns before then. */
const RUN_TICKS = 5;
/** Standing still for a shot takes so many ticks more. */
const SHOT_TICKS = 2;
/** Farther off than this as it swings is no safer. */
const SWING_ROOM = 4;

/** One tile of a run over open floor: the straight part comes first, then the diagonal. */
function stride(at, to) {
  const dx = to.x - at.x;
  const dy = to.y - at.y;
  if (Math.abs(dx) >= Math.abs(dy)) at.x += Math.sign(dx);
  if (Math.abs(dy) >= Math.abs(dx)) at.y += Math.sign(dy);
}

/** On which ticks a body swings, by its last animation and how long each keeps it (`swings`): then, and once more as long after; any tick when it is overdue. */
function swingsOn(body, swings, tick) {
  const every = swings?.[body.animation];
  const due = body.animationTick + every;
  if (!every || due < tick) return () => true;
  return (at) => at === due || at === due + every;
}

/** Whether a body that comes a step closer each tick gets to strike the player, who runs to a tile for so many ticks and stands there for a shot. It strikes at where the player stood the tick before. */
function runInto(tile, { tick, me, body, size, ticks, swings }) {
  const strikes = swingsOn(body, swings, tick);
  const at = { x: me.x, y: me.y };
  const chaser = { x: body.x, y: body.y };
  // How far off it is as it swings, and how often the way leads through it (which it steps aside from, one way or the other).
  let room = SWING_ROOM;
  let under = 0;
  for (let t = 1; t <= ticks + SHOT_TICKS; t++) {
    if (distanceTo(at, chaser, size).tiles > 1) {
      chaser.x += Math.sign(at.x - Math.max(chaser.x, Math.min(at.x, chaser.x + size - 1)));
      chaser.y += Math.sign(at.y - Math.max(chaser.y, Math.min(at.y, chaser.y + size - 1)));
    }
    if (strikes(tick + t)) room = Math.min(room, distanceTo(at, chaser, size).tiles);
    for (let step = 0; step < 2; step++) stride(at, tile);
    if (distanceTo(at, chaser, size).tiles === 0) under += 1;
  }
  return { struck: room <= 1, room, under, left: distanceTo(at, chaser, size).tiles };
}

/**
 * Where to run from a body that comes after the player and strikes what it reaches (`kite`: how far ahead to stay): a tile where it does
 * not get to strike on the way or during the shot after it, that leaves the most room, and rather over the middle of the floor
 * than into a corner; or null.
 */
function runTile(memory, boss, { tick, me, body, size, reach, blocked, ticks, kite, swings }) {
  const { minX, maxX, minY, maxY } = boss.floor;
  const middle = { x: (minX + maxX) / 2, y: (minY + maxY) / 2 };
  const steps = RUN_TICKS * 2;
  let best = null;
  for (let dx = -steps; dx <= steps; dx++) for (let dy = -steps; dy <= steps; dy++) {
    const tile = { x: me.x + dx, y: me.y + dy, z: me.z };
    if (tile.x < minX || tile.x > maxX || tile.y < minY || tile.y > maxY || landsOnIn(memory, tile, tick) !== null || blocked(tile)) continue;
    const time = Math.ceil(Math.max(Math.abs(dx), Math.abs(dy)) / 2);
    const { struck, room, under, left } = runInto(tile, { tick, me, body, size, ticks: Math.max(ticks, time), swings });
    if (left > reach) continue;
    const off = Math.max(Math.abs(tile.x - middle.x), Math.abs(tile.y - middle.y));
    const score = Math.min(left, kite) * 2 - (struck ? 50 : 0) + room * 3 - under * 4 - off / 2 - time / 5 - Math.max(0, time - ticks) * 2;
    if (!best || score > best.score) best = { tile, score };
  }
  return best && (best.tile.x !== me.x || best.tile.y !== me.y) ? best.tile : null;
}

/** Where to stand to bring a body that `follows` to within so many tiles over a tile (`lure`): past it, away from where the body is now. */
function lureTile(boss, { lure, body, size }) {
  const middle = { x: body.x + (size - 1) / 2, y: body.y + (size - 1) / 2 };
  const past = (at, from, min, max) => {
    const away = lure.follows + 1;
    const [near, far] = at >= from ? [at + away, at - away] : [at - away, at + away];
    return near >= min && near <= max ? near : far;
  };
  return { x: past(lure.x, middle.x, boss.floor.minX, boss.floor.maxX), y: past(lure.y, middle.y, boss.floor.minY, boss.floor.maxY) };
}

/** The nearest open tile clear of a body the player is under. */
function stepAside(memory, boss, { tick, me, corner, size, blocked }) {
  let best = null;
  for (let dx = -size; dx <= size; dx++) for (let dy = -size; dy <= size; dy++) {
    const tile = { x: me.x + dx, y: me.y + dy, z: me.z };
    if (tile.x < boss.floor.minX || tile.x > boss.floor.maxX || tile.y < boss.floor.minY || tile.y > boss.floor.maxY) continue;
    if (distanceTo(tile, corner, size).tiles === 0 || blocked(tile)) continue;
    const score = Math.max(Math.abs(dx), Math.abs(dy)) + (Math.abs(dx) + Math.abs(dy)) / 10 + (landsOnIn(memory, tile, tick) === null ? 0 : 5);
    if (!best || score < best.score) best = { tile, score };
  }
  return best?.tile ?? null;
}

/** The last lines of the chat that are the game's own, its messages and what an NPC says: a player can type the same, and that tells nothing. */
const told = (sdk, limit) => sdk.client.read.getChat({ types: ["game", "typed"], limit });

module.exports = { told, overWave, bodyTiles, walkable, lureTile, SMITE, KITE_TILES, cleanStep, kiteTile, runTile, runInto, coverTile, covered, sightTiles, attackTile, shelterNow, stepAside, newMemory, remember, incomingStyle, bystanderStyle, landsOnIn, landsNear, dodgeTile, mustKeepMoving, isImmune, strideTile, wayOut, orbToTake, inReach, distanceTo, LAST_MOMENT_TICKS };
