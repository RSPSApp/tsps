"use strict";

// Ocellus. First he goes from corner to corner: everybody on each crack in the floor, and nobody near him as he bursts. Then he waits
// behind the portals: the Blade is struck from the two rows nothing is fired down, and the portal in the floor leads out before the quarter is
// struck. Then hand to hand from quarter to quarter, over the stones as each falls, and on the last with the weapon he does not throw back.

const { act, from, gap, inside, key, keepUp, pace, rank, weakening } = require("../raid/Stage.BotScripts");

const MISS_COST = 14;
const NEAR_COST = 12;
const POST_COST = 0.5;
/** Out of his burst's reach, and near enough to the cracks to be on one two ticks after another. */
const POST_TILES = 4;
/** How far round his corner the team spreads, in radians. */
const ARC = Math.PI / 4;
/** How far along a crack to wait for it in the middle. */
const SIDE_TILES = 2;
/** Longer than from one side's cracks to the next's. */
const ROUND_TICKS = 12;
const FIRED_COST = 25;
const BURST_COST = 25;
const SLASH_COST = 30;
const VOID_COST = 8;
const SLAM_COST = 60;
const ORB_COST = 2;
/** A crack of the second kind is drawn so many client cycles later. */
const SECOND_CYCLES = 60;
const CLICK_TICKS = 2;
/** He looks at the prayers of a tick before what was clicked for it has been done. */
const CLICK_LAG = 2;

const nameOf = ({ x: midX, y: midY }, { x, y }) => `${y > midY ? "N" : "S"}${x > midX ? "E" : "W"}`;
/** A quarter of the floor, off the arms between them. */
const quarter = ({ centre, floor }, name) => ({
  minX: name[1] === "E" ? centre.x + 2 : floor.minX, maxX: name[1] === "E" ? floor.maxX : centre.x - 2,
  minY: name[0] === "N" ? centre.y + 2 : floor.minY, maxY: name[0] === "N" ? floor.maxY : centre.y - 2,
});

/** The tick he last said one of these. */
function said(known, him, says) {
  known.said ??= new Map();
  if (him.chat) known.said.set(him.chat, him.chatTick);
  return Math.max(-Infinity, ...[says].flat().map((text) => known.said.get(text) ?? -Infinity));
}

/** What is on its way to the player, by the style it asks for. */
const incoming = ({ room, projectiles, me, tick }) => projectiles.filter(({ id, target, tick: at, speed }) => room.shots[id] && target?.player && target.index === me.index && at + Math.ceil(speed / 30) >= tick)
  .map(({ id }) => room.shots[id]).at(-1);

/** The cracks so far: each its tiles and when what is in it runs back. */
function cracks({ room: { crack }, known, graphics }, him) {
  const all = known.cracks ??= new Map();
  const middle = him.x === crack.middle.x && him.y === crack.middle.y;
  for (const { id, x, y, tick, delay = 0 } of graphics) {
    if (!crack.graphics.includes(id)) continue;
    const second = delay >= SECOND_CYCLES;
    const name = `${tick}${middle && second ? "b" : ""}`;
    if (!all.has(name)) all.set(name, { flows: tick + (!middle ? crack.flows : second ? crack.middle.second : crack.middle.first), opens: middle && !second, tiles: new Map() });
    all.get(name).tiles.set(key(x, y), { x, y });
  }
  return [...all.values()];
}

/** The side of him in the middle where the cracks are, or once both of it have run back the next one clockwise; the first until any has shown. */
function sideOf({ room: { crack: { middle } }, tick }, all) {
  const latest = all.findLast(({ opens }) => opens);
  if (!latest || tick - latest.flows > ROUND_TICKS) return middle.sides[0];
  const now = middle.sides.findIndex(({ x, y }) => latest.tiles.has(key(x, y)));
  return middle.sides[(now + (tick >= latest.flows + middle.second - middle.first ? 1 : 0)) % middle.sides.length];
}

/** Where the player waits, out of his burst's reach: where the cracks of a side come from, or before the corner he is in, beside each other. */
function post(stage, him, all) {
  const { me, players, room: { centre, crack: { middle } } } = stage;
  if (him.x === middle.x && him.y === middle.y) {
    const { x, y, dx, dy } = sideOf(stage, all);
    return { x: x + dx * SIDE_TILES, y: y + dy * SIDE_TILES };
  }
  const [x, y] = [him.x + 1, him.y + 1];
  const share = (rank({ me, players }) + 0.5) / (players.length + 1) - 0.5;
  const turn = Math.atan2(centre.y - y, centre.x - x) + share * ARC;
  return { x: Math.round(x + Math.cos(turn) * POST_TILES), y: Math.round(y + Math.sin(turn) * POST_TILES) };
}

function walking(stage, him) {
  const { room, known, tick } = stage;
  const spent = said(known, him, room.spends.says) + room.spends.lands >= tick;
  keepUp(stage, { protect: incoming(stage) ?? "ranged", style: "ranged", target: him.id, above: 30, full: spent ? room.spends.takes : 0 });
  const all = cracks(stage, him);
  const own = post(stage, him, all);
  // The whole team stands on every crack as what is in it runs back; close to him is safe until the last of them has.
  const due = all.filter(({ flows }) => flows > tick);
  const last = Math.max(tick, ...due.map(({ flows }) => flows));
  act(stage, {
    ...pace(stage), target: him.hitpoints > 1 ? him : null, style: "ranged", fast: true, floor: room.floor,
    cost: (ahead, x, y) => {
      const now = tick + ahead + 1;
      let sum = (now > last && from({ x, y }, him) <= room.explodes ? NEAR_COST : 0) + gap(own, { x, y }) * POST_COST;
      for (const { flows, tiles } of due) if (flows === now && !tiles.has(key(x, y))) sum += MISS_COST;
      return sum;
    },
  });
}

/** The quarter the portals are lit for, or the one most of the team is in. */
function quarterOf({ room: { centre }, me, players }, lit) {
  if (lit.length) {
    const upright = lit.find(({ x }) => x === centre.x);
    const level = lit.find(({ y }) => y === centre.y);
    if (upright && level) return nameOf(centre, { x: level.x, y: upright.y });
  }
  const count = new Map();
  for (const who of [me, ...players]) count.set(nameOf(centre, who), (count.get(nameOf(centre, who)) ?? 0) + 1);
  return [...count].sort((a, b) => b[1] - a[1] || (a[0] < b[0] ? -1 : 1))[0][0];
}

function waiting(stage) {
  const { room, known, npcs, locs, graphics, me, tick, write } = stage;
  const { portals, centre, bursts } = room;
  const blade = npcs.find(({ id }) => id === room.blade);
  keepUp(stage, { protect: null, style: "ranged", target: blade?.id, above: 45 });
  const lit = locs.filter(({ id }) => id === portals.lit);
  known.lit ??= new Map();
  for (const wall of lit) known.lit.set(key(wall.x, wall.y), { x: wall.x, y: wall.y, tick });
  const fired = [...known.lit.values()].filter((wall) => tick - wall.tick <= portals.lingers);
  const out = graphics.filter(({ id, tick: at }) => portals.out.includes(id) && tick - at <= 1).at(-1);
  if (out && nameOf(centre, out) === nameOf(centre, me)) {
    write.walk(out.x, out.y, true);
    return;
  }
  const name = quarterOf(stage, lit);
  const pools = new Map(graphics.filter(({ id }) => id === bursts.graphic).map((one) => [key(one.x, one.y), one.tick + bursts.lands]));
  const box = quarter(room, name);
  const wide = { minX: Math.min(box.minX, me.x), maxX: Math.max(box.maxX, me.x), minY: Math.min(box.minY, me.y), maxY: Math.max(box.maxY, me.y) };
  act(stage, {
    ...pace(stage), target: blade ?? null, style: "ranged", fast: true, floor: wide,
    cost: (ahead, x, y) => {
      const now = tick + ahead + 1;
      let sum = inside(box, { x, y }) ? 0 : VOID_COST;
      if (fired.some((wall) => (wall.x === centre.x ? y >= wall.y && y < wall.y + portals.width : x >= wall.x && x < wall.x + portals.width))) sum += FIRED_COST;
      if (pools.get(key(x, y)) === now) sum += BURST_COST;
      return sum;
    },
  });
}

/** Over the stones to the next quarter: onto the first from wherever it stands, and a step on with every click after that. */
function cross({ room, known, locs, me, tick, write, fight, visit }) {
  const { path } = room.crossings.find(({ from: here }) => here === known.leaving);
  const step = path.findIndex(({ x, y }) => x === me.x && y === me.y);
  if (step >= 1 && step < path.length - 1) {
    write.walk(path.at(-1).x, path.at(-1).y, true);
    return;
  }
  const stone = locs.find(({ x, y, name }) => name === room.stone.name && x === path[1].x && y === path[1].y);
  if (stone && fight.clickDue(visit, "stone", tick, CLICK_TICKS)) write.interactLoc(stone.x, stone.y, stone.id, room.stone.option);
}

/** The tiles his cut covers: `deep` rows before him, on the side of whom he looks at. */
function cut(him, at, deep) {
  const dx = at.x - (him.x + 1);
  const dy = at.y - (him.y + 1);
  const across = Math.abs(dx) >= Math.abs(dy);
  const tiles = new Set();
  for (let row = 1; row <= deep; row++) for (let wide = 0; wide < him.size; wide++) {
    if (across) tiles.add(key(dx >= 0 ? him.x + him.size - 1 + row : him.x - row, him.y + wide));
    else tiles.add(key(him.x + wide, dy > 0 ? him.y + him.size - 1 + row : him.y - row));
  }
  return tiles;
}

/** The tiles of the wave he sends out at someone, three wide. */
function wave(him, at, steps) {
  const [x, y] = [him.x + 1, him.y + 1];
  const length = Math.hypot(at.x - x, at.y - y) || 1;
  const [vx, vy] = [(at.x - x) / length, (at.y - y) / length];
  const tiles = new Set();
  for (let step = 1; step <= steps; step++) for (const side of [-1, 0, 1]) tiles.add(key(Math.round(x + vx * (1 + step) - vy * side), Math.round(y + vy * (1 + step) + vx * side)));
  return tiles;
}

/** His swings as they show, each the tiles it covers and when it lands. */
function swings({ room, known, me, players, tick }, him) {
  known.swings = (known.swings ?? []).filter(({ lands }) => lands >= tick);
  for (const [kind, tiles] of [["slash", cut], ["wave", wave]]) {
    const { animation, lands, deep, steps } = room[kind];
    if (him.animation !== animation || known.swung === him.animationTick) continue;
    const at = him.interactingPlayer && [me, ...players].find(({ index }) => index === him.interactingIndex);
    if (at) known.swings.push({ lands: him.animationTick + lands, tiles: tiles(him, at, deep ?? steps) });
    known.swung = him.animationTick;
  }
  return known.swings;
}

/** Whether every prayer has to go down now, to be found down between two turns of the cog, of which there is one more in each quarter. */
function disrupts({ room: { cog }, known, tick }, him) {
  if (him.animation === cog.animation) known.cogAt = him.animationTick;
  const next = tick + CLICK_LAG - known.cogAt;
  return next > 1 && next < cog.every * known.quarters.size && next % cog.every === 1;
}

function fighting(stage, him) {
  const { room, known, npcs, locs, graphics, players, me, tick } = stage;
  const { centre, bursts, last } = room;
  known.quarters ??= new Set();
  const here = nameOf(centre, him);
  known.quarters.add(here);
  known.final ||= said(known, him, last.says) > 0;
  const falling = said(known, him, room.falls.says);
  if (tick - falling <= room.falls.lands + 4 && !known.final) {
    known.leaving ??= here;
    keepUp(stage, { protect: "melee", style: "melee", target: him.id });
    if (nameOf(centre, me) === known.leaving || !inside(quarter(room, nameOf(centre, me)), me)) {
      cross(stage);
      return;
    }
  } else known.leaving = undefined;
  const charge = him.graphics.filter(({ id, tick: at }) => room.charged.graphics[id] && tick - at < room.charged.lands).at(-1);
  const deflects = last.deflects[him.headIcon];
  const style = deflects === "melee" ? "ranged" : "melee";
  const weakens = style === "melee" && !known.final && weakening(stage, him, room.weakens);
  keepUp(stage, { protect: disrupts(stage, him) ? null : charge ? room.charged.graphics[charge.id] : incoming(stage) ?? "melee", style, target: him.id, above: 45 });
  if (known.leaving) return;
  const slams = said(known, him, room.slam.says) + room.slam.lands;
  const hits = swings(stage, him);
  const mine = nameOf(centre, me);
  const held = me.graphics.some(({ id, tick: at }) => room.vine.holds.includes(id) && tick - at <= 1);
  const adds = npcs.filter(({ id, x, y, hitpoints }) => hitpoints > 0 && nameOf(centre, { x, y }) === mine && (room.flares.includes(id) || (id === room.vine.npc && !held)));
  const tank = him.interactingPlayer && him.interactingIndex === me.index;
  const place = rank({ me, players });
  // A vine holds somebody fast: all of them at once; the flares in two halves.
  const vines = adds.filter(({ id }) => id === room.vine.npc);
  const flares = adds.filter(({ id }) => id !== room.vine.npc).sort((a, b) => a.index - b.index);
  const target = tank || weakens ? him : vines[0] ?? flares[flares.length > 1 ? place % flares.length : 0] ?? him;
  const pools = new Map();
  for (const one of graphics) {
    if (one.id === bursts.graphic) pools.set(key(one.x, one.y), one.tick + (known.final ? bursts.late : bursts.lands));
    else if (one.id === room.debris.graphic) pools.set(key(one.x, one.y), one.tick + room.debris.lands);
  }
  const voids = new Set(locs.filter(({ id }) => room.voids.includes(id)).map(({ x, y }) => key(x, y)));
  const orb = graphics.filter(({ id }) => id === last.orb.grows).at(-1);
  if (orb && known.orb?.tick !== orb.tick) known.orb = { x: orb.x, y: orb.y, tick: orb.tick };
  if (known.orb && ((tick >= known.orb.tick + last.orb.ripe && me.x === known.orb.x && me.y === known.orb.y) || tick > known.orb.tick + last.orb.gone)) known.orb.done = true;
  const wanted = known.orb && !known.orb.done ? known.orb : null;
  act(stage, {
    ...pace(stage), target: here === mine || target !== him ? target : null, style, fast: !weakens, special: weakens ? room.weakens.weapon : null, floor: quarter(room, mine),
    cost: (ahead, x, y) => {
      const now = tick + ahead + 1;
      const id = key(x, y);
      const near = from({ x, y }, him);
      let sum = voids.has(id) ? VOID_COST : 0;
      if (pools.get(id) === now) sum += BURST_COST;
      for (const { lands, tiles } of hits) if (lands === now && tiles.has(id)) sum += SLASH_COST;
      if (now === slams && near > room.slam.within) sum += SLAM_COST;
      if (deflects === "melee" && near <= 1) sum += VOID_COST;
      if (deflects === "ranged" && near > 1) sum += VOID_COST;
      if (wanted && now >= wanted.tick + last.orb.ripe) sum += gap(wanted, { x, y }) * ORB_COST;
      return sum;
    },
  });
}

function turn(stage) {
  const { room, npcs } = stage;
  const him = npcs.find(({ id }) => id === room.walks || id === room.waits || id === room.fights);
  if (!him) return;
  if (him.id === room.walks) walking(stage, him);
  else if (him.id === room.waits) waiting(stage);
  else fighting(stage, him);
}

module.exports = { turn, cut, wave, quarter, sideOf };
