"use strict";

// The jewelled crabs: an orb goes straight on and turns clockwise at each crab in its way, taking its colour. For the next crystal the way
// there is worked out, and each of the team has a crab follow it to one of the turns, stays beside it, and paints the last of them.

const { act, gap, keepUp, key } = require("../raid/Stage.BotScripts");
const { around, seek } = require("./Room.BotScripts");

/** East, south, west, north: the orb turns to the next. */
const WAYS = [{ x: 1, y: 0 }, { x: 0, y: -1 }, { x: -1, y: 0 }, { x: 0, y: 1 }];
const MOST_TURNS = 3;
const FAR_TILES = 60;
const LURE_TILES = 8;
const LURE_STEPS = 24;
const AWAY_TILES = 4;
const STUCK_TICKS = 12;
/** Longer than it takes to lure one across the room. */
const LURE_TICKS = 40;
const ABOUT_TICKS = 6;
const ABOUT_TILES = 4;
/** A scythe's sweep would have the crabs beside it follow, too. */
const single = ({ name }) => !/scythe/i.test(name);
const step = (at, way) => ({ x: at.x + way.x, y: at.y + way.y });

/** Every way for the orb from where it starts to `goal`: the tiles its crabs stand on and those it passes. The fewest crabs first, then the shortest. It turns once on a tile and not where it starts. */
function orbWays({ start, way, goal, others, open }) {
  const found = [];
  const go = (from, dir, turns, passed, left) => {
    let at = from;
    const tiles = [...passed];
    let moved = false;
    while (tiles.length < FAR_TILES) {
      const next = step(at, WAYS[dir]);
      const on = key(next.x, next.y);
      if (on === key(goal.x, goal.y)) {
        if (!left) found.push({ turns, tiles: new Set(tiles) });
        return;
      }
      if (turns.some((turn) => key(turn.x, turn.y) === on) || others.has(on) || !open(next)) return;
      if (left && moved && !tiles.includes(on)) go(at, (dir + 1) % WAYS.length, [...turns, next], tiles, left - 1);
      tiles.push(on);
      at = next;
      moved = true;
    }
  };
  for (let turns = 0; turns <= MOST_TURNS && !found.length; turns++) go(start, way, [], [key(start.x, start.y)], turns);
  return found.sort((a, b) => a.tiles.size - b.tiles.size);
}

/** Where a crab ends up that goes for somebody on `to`: straight for them, corners first, until it is beside them. */
function followed(crab, to, open) {
  let at = { x: crab.x, y: crab.y };
  for (let steps = 0; steps < LURE_STEPS; steps++) {
    const [dx, dy] = [Math.sign(to.x - at.x), Math.sign(to.y - at.y)];
    if (Math.abs(to.x - at.x) + Math.abs(to.y - at.y) <= 1) return at;
    const diagonal = dx && dy && gap(at, to) > 1;
    const next = [diagonal && { x: at.x + dx, y: at.y + dy }, dx && { x: at.x + dx, y: at.y }, dy && { x: at.x, y: at.y + dy }].filter(Boolean).find((tile) => open(tile) && key(tile.x, tile.y) !== key(to.x, to.y));
    if (!next) return at;
    at = next;
  }
  return at;
}

/** The tile to stand on to have the crab come to stand on `spot`, or to draw it to where that can be done; null when there is none near. */
function lureTo(crab, spot, me, { open, free }) {
  const beside = WAYS.map((way) => step(spot, way)).filter((at) => open(at) && free(at));
  const lands = (from, at) => { const end = followed(from, at, open); return end.x === spot.x && end.y === spot.y; };
  const best = beside.filter((at) => lands(crab, at)).sort((a, b) => gap(a, me) - gap(b, me))[0];
  if (best) return best;
  let lead = null;
  for (let dx = -LURE_TILES; dx <= LURE_TILES; dx++) for (let dy = -LURE_TILES; dy <= LURE_TILES; dy++) {
    const at = { x: spot.x + dx, y: spot.y + dy };
    if (!open(at) || (lead && gap(at, me) >= lead.tiles)) continue;
    const end = followed(crab, at, open);
    if (beside.some((next) => lands(end, next))) lead = { ...at, tiles: gap(at, me) };
  }
  return lead;
}

/** The crystal to light next and how: the same for all of the team. */
function planned({ room, known, locs, me, read, queries }) {
  known.ways ??= new Map();
  const lit = new Set(locs.filter(({ id }) => id === room.lit).map(({ x, y }) => key(x, y)));
  const crystals = room.crystals[room.version];
  const index = crystals.findIndex(({ x, y }) => !lit.has(key(x, y)));
  if (index < 0) return null;
  const open = (at) => !queries.tileBlocked(read.self(), { ...at, z: me.z });
  if (!known.ways.has(index)) {
    const others = new Set(crystals.map(({ x, y }) => key(x, y)));
    const all = orbWays({ start: room.starts[room.version], way: room.version, goal: crystals[index], others, open });
    // Whoever holds a crab needs a tile beside it that the orb doesn't pass.
    const held = ({ turns, tiles }) => turns.every((turn) => WAYS.some((way) => { const at = step(turn, way); return open(at) && !tiles.has(key(at.x, at.y)) && !others.has(key(at.x, at.y)) && !turns.some((other) => key(other.x, other.y) === key(at.x, at.y)); }));
    known.ways.set(index, all.find(held) ?? all[0] ?? null);
  }
  const way = known.ways.get(index);
  return way && { ...way, open, crystals, colour: room.colours.find(({ orb }) => orb === room.needs[index]) };
}

function turn(stage) {
  const { room, known, npcs, players, me, read, write, tick } = stage;
  if (read.autoRetaliate(read.self())) write.setAutoRetaliate(false);
  keepUp(stage, { protect: "melee", boost: false });
  known.team ??= new Set([me.index]);
  for (const { index } of players) known.team.add(index);
  known.crabs ??= new Set();
  const all = npcs.filter(({ id }) => room.colours.some(({ crab }) => crab === id));
  for (const { index } of all) known.crabs.add(index);
  const plan = planned(stage);
  if (!plan) return;
  const mine = [...known.team].sort((a, b) => a - b).indexOf(me.index);
  const crab = all.find(({ index }) => index === [...known.crabs].sort((a, b) => a - b)[mine]) ?? null;
  const spot = plan.turns[mine] ?? null;
  const taken = new Set([...plan.crystals, ...plan.turns].map(({ x, y }) => key(x, y)));
  const free = ({ x, y }) => !plan.tiles.has(key(x, y)) && !taken.has(key(x, y));
  if (!crab) {
    if (mine < room.posts[room.version].length) seek(stage);
    return;
  }
  // It goes for whoever struck it last.
  if (crab.interactingPlayer !== me.name && crab.interactingIndex !== me.index) {
    act(stage, { target: crab, style: "ranged", chase: true, floor: around(stage, 1) });
    return;
  }
  const there = spot && crab.x === spot.x && crab.y === spot.y && Math.abs(me.x - spot.x) + Math.abs(me.y - spot.y) === 1 && free(me);
  // A crab doesn't get past another: they are walls to it, and one nobody needs is kept well away from where the others have to be.
  const others = new Set(all.filter((one) => one !== crab).map(({ x, y }) => key(x, y)));
  const open = (at) => plan.open(at) && !others.has(key(at.x, at.y));
  const away = (at) => free(at) && plan.turns.every((turn) => gap(turn, at) >= AWAY_TILES);
  const to = there ? me : stuck(known, crab, spot || !away(crab), tick) ? about(known, me, open) : spot ? lureTo(crab, spot, me, { open, free }) : away(me) && away(crab) ? me : lureOff(crab, me, { open, free: away });
  if (to && (to.x !== me.x || to.y !== me.y)) {
    write.walk(to.x, to.y, true);
    return;
  }
  if (!there || mine !== plan.turns.length - 1) return;
  const { style, crab: wanted } = plan.colour;
  if (style && crab.id !== wanted) act(stage, { target: crab, style, wields: single, floor: around(stage, 1), cost: (_, x, y) => (x === me.x && y === me.y ? 0 : 1000) });
  else if (me.targetIndex >= 0) write.walk(me.x, me.y, true);
}

/** Whether the crab, wanted elsewhere, has not moved for a while or, stepping to and fro, not got there for longer: then it is led about for some ticks before it is lured again. */
function stuck(known, crab, wanted, tick) {
  if (!wanted) Object.assign(known, { crab: null, wantedSince: null, aboutUntil: 0 });
  if (!wanted) return false;
  known.wantedSince ??= tick;
  if (known.crab?.x !== crab.x || known.crab?.y !== crab.y) known.crab = { x: crab.x, y: crab.y, since: tick };
  if (tick >= (known.aboutUntil ?? 0) && (tick - known.crab.since >= STUCK_TICKS || tick - known.wantedSince >= LURE_TICKS)) Object.assign(known, { crab: null, wantedSince: tick, about: null, aboutUntil: tick + ABOUT_TICKS });
  return tick < (known.aboutUntil ?? 0);
}

/** Some open tile a few steps from here, the same one until it is reached. */
function about(known, me, open) {
  const side = () => Math.floor(Math.random() * (2 * ABOUT_TILES + 1)) - ABOUT_TILES;
  if (known.about && gap(known.about, me) > 0) return known.about;
  for (let tries = 0; tries < 20; tries++) {
    const at = { x: me.x + side(), y: me.y + side() };
    if (gap(at, me) > 1 && open(at)) return (known.about = at);
  }
  return me;
}

/** The nearest tile to stand on with the crab and the player both out of the orb's way. */
function lureOff(crab, me, { open, free }) {
  let best = null;
  for (let dx = -LURE_TILES; dx <= LURE_TILES; dx++) for (let dy = -LURE_TILES; dy <= LURE_TILES; dy++) {
    const at = { x: me.x + dx, y: me.y + dy };
    if (!open(at) || !free(at) || (best && gap(at, me) >= gap(best, me)) || !free(followed(crab, at, open))) continue;
    best = at;
  }
  return best;
}

/** On the way out the player answers blows again. */
function leave({ read, write }) {
  if (!read.autoRetaliate(read.self())) write.setAutoRetaliate(true);
}

module.exports = { followed, leave, lureTo, orbWays, stuck, turn };
