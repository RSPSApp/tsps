"use strict";

// The Path of Het: a way for the beam from the caster's statue to the one with the shield, off the mirrors that stand and up to three that can
// be carried, through the walls that break; every raider its share of that work, and then all of them at the seal with a pickaxe.

const { act, gap, inside, keepUp, key, landing } = require("../raid/Stage.BotScripts");

const TURNS = Object.freeze({ N: [0, 1], E: [1, 0], S: [0, -1], W: [-1, 0] });
/** Each way a mirror stands, by the way a beam travels into it and the way it leaves. */
const MIRRORS = Object.freeze([{ S: "E", W: "N" }, { N: "E", W: "S" }, { N: "W", E: "S" }, { S: "W", E: "N" }]);
/** What each piece of a way takes beside a tile of beam. */
const PLACE_COST = 100;
const TURN_COST = 60;
const BREAK_COST = 30;
const CLEAN_COST = 20;
const TILE_COST = 1;
/** A way over its own mirrors is thrown out, and the tile it did it on is left out of the next: so often. */
const TRIES = 12;
const SWING_TICKS = 4;
const CLICK_TICKS = 3;
/** No nearer for so long, a wall is in between. */
const HELD_UP_TICKS = 4;
const ORB_COST = 25;
const BEAM_COST = 12;

/** What stands on the floor, by tile. */
function layout({ room: { mirrors, walls }, locs, npcs, queries, read, me }) {
  const things = new Map();
  for (const { id, x, y, orientation: rotation } of locs) {
    const kind = id === mirrors.loose ? "loose" : id === mirrors.fixed ? "fixed" : id === mirrors.dirty ? "dirty" : walls.breakable.includes(id) ? "breakable" : walls.solid.includes(id) ? "solid" : walls.rising.includes(id) ? "rising" : null;
    if (kind) things.set(key(x, y), { kind, id, x, y, rotation });
  }
  return { things, blocked: (x, y) => !things.has(key(x, y)) && queries.tileBlocked(read.self(), { x, y, z: me.z }) && !npcs.some((one) => one.x === x && one.y === y && one.size === 1) };
}

/** The cheapest way of the beam to the shield, or null: `{ mirrors, breaks, cleans, tiles }`. */
function solve({ room: { beam, shield, stops, floor, carries } }, { things, blocked }, barred) {
  const start = { x: beam.x, y: beam.y, way: beam.way, used: 0, cost: 0, from: null, does: null };
  const done = new Set();
  const open = [start];
  while (open.length) {
    let best = 0;
    for (let i = 1; i < open.length; i++) if (open[i].cost < open[best].cost) best = i;
    const at = open.splice(best, 1)[0];
    const id = `${at.x},${at.y},${at.way},${at.used}`;
    if (done.has(id)) continue;
    done.add(id);
    const [dx, dy] = TURNS[at.way];
    const [x, y] = [at.x + dx, at.y + dy];
    if (inside(shield, { x, y })) return trace(at);
    if (!inside(floor, { x, y })) continue;
    if (stops.some((box) => inside(box, { x, y })) && !inside(stops[0], { x, y })) continue;
    if (inside(stops[0], { x, y }) && at.from) if (at.way !== beam.way || at.used) continue;
    const thing = things.get(key(x, y));
    const on = (way, cost, does = null, used = at.used) => open.push({ x, y, way, used, cost: at.cost + cost, from: at, does });
    if (thing?.kind === "fixed" || thing?.kind === "dirty") {
      const way = MIRRORS[thing.rotation & 3][at.way];
      if (way) on(way, TILE_COST + (thing.kind === "dirty" ? CLEAN_COST : 0), thing.kind === "dirty" ? { clean: thing } : null);
      continue;
    }
    if (thing?.kind === "solid" || (!thing && blocked(x, y))) continue;
    if (thing?.kind === "breakable") {
      on(at.way, TILE_COST + BREAK_COST, { breaks: thing });
      continue;
    }
    on(at.way, TILE_COST + (thing ? TURN_COST : 0), thing ? { take: thing } : null);
    if (at.used >= carries || barred.has(key(x, y)) || inside(stops[0], { x, y })) continue;
    for (const [rotation, turns] of MIRRORS.entries()) if (turns[at.way]) on(turns[at.way], TILE_COST + (thing ? TURN_COST : PLACE_COST), { mirror: { x, y, rotation } }, at.used + 1);
  }
  return null;
}

/** The way back from its end, with what it asks for. */
function trace(end) {
  const way = { mirrors: [], breaks: [], cleans: [], takes: [], tiles: [] };
  for (let at = end; at.from; at = at.from) {
    way.tiles.push({ x: at.x, y: at.y });
    if (at.does?.mirror) way.mirrors.push(at.does.mirror);
    if (at.does?.breaks) way.breaks.push(at.does.breaks);
    if (at.does?.clean) way.cleans.push(at.does.clean);
    if (at.does?.take) way.takes.push(at.does.take);
  }
  return way;
}

/** A way that does not run into its own mirrors. */
function wayOf(stage, floor) {
  const barred = new Set();
  for (let i = 0; i < TRIES; i++) {
    const way = solve(stage, floor, barred);
    if (!way) return null;
    const crossed = way.mirrors.find(({ x, y }) => way.tiles.filter((tile) => tile.x === x && tile.y === y).length > 1);
    if (!crossed) return way;
    barred.add(key(crossed.x, crossed.y));
  }
  return null;
}

/** What is still to be done of it: each `{ at, option?, place? }`, a turn with which of the mirrors it is (`nth`). */
function jobs({ things }, way) {
  const at = ({ x, y }) => things.get(key(x, y));
  const targets = new Map(way.mirrors.map((one) => [key(one.x, one.y), one]));
  const spare = [...things.values()].filter(({ kind, x, y }) => kind === "loose" && !targets.has(key(x, y)));
  const turns = [];
  const places = [];
  for (const [nth, one] of way.mirrors.entries()) {
    const thing = at(one);
    if (thing?.kind !== "loose") places.push(one);
    else if (thing.rotation !== one.rotation) turns.push({ nth, at: thing, option: ((one.rotation - thing.rotation) & 3) === 3 ? "Rotate-anticlockwise" : "Rotate-clockwise" });
  }
  const chores = [
    ...way.breaks.filter((one) => at(one)?.kind === "breakable").map((one) => ({ at: one, option: "Break" })),
    ...way.cleans.filter((one) => at(one)?.kind === "dirty").map((one) => ({ at: one, option: "Clean" })),
  ];
  return { turns, places, chores, spare, takes: way.takes.filter((one) => at(one)?.kind === "loose") };
}

/** Clicks one of its options, as often as that makes sense. */
function click({ write, locs, known, tick }, { x, y }, option, every = CLICK_TICKS) {
  const id = `${option}:${x},${y}`;
  if (known.click?.id === id && tick - known.click.tick < every) return;
  const loc = locs.find((one) => one.x === x && one.y === y && one.options?.includes(option)) ?? locs.find((one) => one.x === x && one.y === y);
  if (!loc) return;
  known.click = { id, tick };
  write.interactLoc(x, y, loc.id, loc.options?.includes(option) ? option : loc.options?.[0]);
}

/** Out of the way of orbs and of the beam, toward `goal`; `lights`: what a tile the beam goes over costs. */
function wait(stage, goal, near = 0, lights = BEAM_COST) {
  const { npcs, graphics, room, tick, known } = stage;
  const seen = known.orbs ??= new Map();
  const orbs = npcs.filter(({ id }) => id === room.orb).map((one) => {
    const was = seen.get(one.index) ?? one;
    const step = was.x === one.x && was.y === one.y ? was.step ?? [0, 0] : [one.x - was.x, one.y - was.y];
    seen.set(one.index, { x: one.x, y: one.y, step });
    return { x: one.x, y: one.y, step };
  });
  const lit = new Set(graphics.filter((one) => room.beam.graphics.includes(one.id) && tick - landing(one) <= room.beam.every + 1).map(({ x, y }) => key(x, y)));
  act(stage, {
    floor: room.floor, far: (x, y) => Math.max(0, gap({ x, y }, goal) - near),
    cost: (ahead, x, y) => (lit.has(key(x, y)) ? lights : 0) + orbs.filter((orb) => [ahead, ahead + 1].some((n) => orb.x + orb.step[0] * n === x && orb.y + orb.step[1] * n === y)).length * ORB_COST,
  });
}

/** With a mirror to where it goes: past the orbs step by step, or with a click on the tile itself once a wall holds that up, which leads around it. */
function carry(stage, place) {
  const { me, write, known, tick } = stage;
  const id = key(place.x, place.y);
  const left = gap(me, place);
  if (known.carry?.id !== id) known.carry = { id, left, tick, around: false };
  const { carry: way } = known;
  if (left < way.left) Object.assign(way, { left, tick });
  way.around ||= tick - way.tick >= HELD_UP_TICKS;
  if (!way.around) wait(stage, place, 0, 0);
  else if (way.walked === undefined || tick - way.walked >= CLICK_TICKS) {
    way.walked = tick;
    write.walk(place.x, place.y);
  }
}

/** The player's own work on the way; false with none left. */
function work(stage, floor, way) {
  const { room, me, read, write, known, tick } = stage;
  const { raiders, slot } = room;
  const mine = Math.max(0, raiders.indexOf(slot));
  const { turns, places, chores, spare, takes } = jobs(floor, way);
  const held = read.getInventory().find(({ id }) => id === room.mirrors.item);
  const nearest = (list) => [...list].sort((a, b) => gap(a.at ?? a, me) - gap(b.at ?? b, me))[0];
  // Whoever has one in hand puts it down first; the first few of the team are the ones who fetch.
  const place = held ? places[mine % Math.max(1, places.length)] ?? nearest(places) : null;
  if (place) {
    if (me.x !== place.x || me.y !== place.y) carry(stage, place);
    else if (known.placed === undefined || tick - known.placed > CLICK_TICKS) {
      known.placed = tick;
      write.useItem(held.slot, "Place");
    }
    return true;
  }
  // One raider turns a mirror: two at it at once turn it past where it should stand, and back again.
  const fetches = places.length > 0 && mine < places.length && spare.length > 0;
  const chore = fetches ? null : nearest(turns.filter(({ nth }) => nth % raiders.length === mine)) ?? chores.filter((_, i) => i % raiders.length === mine)[0] ?? nearest(chores) ?? (takes.length ? { at: nearest(takes), option: "Pick-up" } : null);
  if (fetches && !held) click(stage, [...spare].sort((a, b) => gap(a, me) - gap(b, me) || a.x - b.x)[Math.min(mine, spare.length - 1)], "Pick-up");
  else if (chore) click(stage, chore.at, chore.option);
  else return false;
  return true;
}

function turn(stage) {
  const { room, npcs, known, write, tick, me } = stage;
  keepUp(stage, { protect: null, boost: false });
  const weak = npcs.find(({ id }) => id === room.seal.weak);
  if (weak) {
    known.way = undefined;
    if (known.swings === undefined || tick - known.swings > SWING_TICKS * 2) {
      known.swings = tick;
      write.interactNpc(weak.index, "Destroy");
    }
    return;
  }
  known.swings = undefined;
  const floor = layout(stage);
  const kinds = [...floor.things.values()].map(({ kind }) => kind);
  if (!kinds.length || kinds.includes("rising")) {
    known.way = undefined;
    wait(stage, room.seal.side, 1);
    return;
  }
  if (known.way === undefined) known.way = wayOf(stage, floor);
  if (!known.way || !work(stage, floor, known.way)) wait(stage, me.y > room.beam.y ? room.seal.north : room.seal.side, 1);
}

module.exports = { MIRRORS, solve, turn, wayOf, work };
