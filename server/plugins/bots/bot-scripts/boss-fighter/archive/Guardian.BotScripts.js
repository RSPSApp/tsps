"use strict";

// The Archive Guardian: shot out of the air and on the ground, off its mushrooms and out of its vines' reach as they lash; whoever it singles out stands by a
// battery that takes the beam, and without one all of them share it.

const Cues = require("../Cues.BotScripts");
const { act, from, gap, keepUp, key, pace, side } = require("../raid/Stage.BotScripts");

const UNDER_COST = 30;
/** Standing by a mushroom as it bursts or two tiles off, and lighting one by going past. */
const BURST_COST = [16, 16, 4];
const FUSE_COST = 3;
const LASH_COST = 7;
/** Vines rise beside each player, so each keeps to a side of its own. */
const SIDE_COST = 0.6;
const SIDE_TILES = 3;
/** How strongly the battery, or the one who is singled out, draws a player. */
const DRAW = 6;
const LINES = 30;
/** So near a battery is always in view. */
const SEEN_TILES = 12;

/** Whom it is about to beam, by what the chat says: `{ mine, name, lands }`. */
function singled({ sdk, tick, room: { focus } }) {
  const line = Cues.told(sdk, LINES).findLast(({ text }) => text.includes(focus.says));
  if (!line || tick > line.tick + focus.beams) return null;
  const name = line.text.replace(/<[^>]*>|@[^@]*@/g, "").split(focus.says)[1].replace(/!$/, "");
  return { mine: name === focus.me, name, lands: line.tick + focus.beams };
}

/** The mushrooms there are, each with the tick it bursts once someone has been beside it: whoever only passed is gone by then. */
function fuses({ room: { mushroom }, known, locs, players, me, tick }) {
  const lit = known.lit ??= new Map();
  const there = locs.filter(({ id }) => id === mushroom.grows || id === mushroom.ripe);
  for (const id of lit.keys()) if (!there.some(({ x, y }) => key(x, y) === id)) lit.delete(id);
  return there.map(({ id, x, y }) => {
    const at = key(x, y);
    if (id === mushroom.ripe && !lit.has(at) && [me, ...players].some((who) => gap(who, { x, y }) <= 1)) lit.set(at, tick + mushroom.fuse);
    return { x, y, bursts: lit.get(at) ?? null };
  });
}

/** The batteries that still stand: those in view, and those it saw where it cannot see now. */
function batteries({ room: { battery }, known, npcs, me }) {
  const seen = known.batteries ??= new Map();
  const there = npcs.filter(({ id }) => id === battery.npc);
  for (const [at, one] of seen) if (gap(me, one) <= SEEN_TILES && !there.some(({ x, y }) => key(x, y) === at)) seen.delete(at);
  for (const { x, y, size } of there) seen.set(key(x, y), { x, y, size });
  return [...seen.values()];
}

function turn(stage) {
  const { room, known, npcs, players, me, tick } = stage;
  const body = npcs.find(({ id }) => id === room.flying || id === room.grounded);
  const up = body?.id === room.flying;
  const beam = singled(stage);
  keepUp(stage, { protect: beam && beam.lands - tick <= 2 ? "magic" : up ? "ranged" : "melee", style: "ranged", target: body?.id });
  if (!body) return;
  const standing = batteries(stage);
  const mushrooms = fuses(stage);
  const risen = known.vines ??= new Map();
  const vines = npcs.filter(({ id }) => id === room.vine.npc);
  for (const { index } of vines) if (!risen.has(index)) risen.set(index, tick);
  for (const index of risen.keys()) if (!vines.some((vine) => vine.index === index)) risen.delete(index);
  const own = side({ me, players, floor: room.floor }, body, SIDE_TILES);
  const cost = (ahead, x, y) => {
    let sum = up && from({ x, y }, body) === 0 ? UNDER_COST : 0;
    for (const mushroom of mushrooms) {
      const tiles = gap(mushroom, { x, y });
      if (mushroom.bursts === null) sum += tiles <= 1 ? FUSE_COST : 0;
      else if (Math.abs(mushroom.bursts - (tick + ahead + 1)) <= 1) sum += BURST_COST[tiles] ?? 0;
    }
    for (const vine of vines) if (gap(vine, { x, y }) <= 1 && room.vine.lashes.includes(tick + ahead + 1 - risen.get(vine.index))) sum += LASH_COST;
    if (!beam) sum += own(x, y) * SIDE_COST;
    return sum;
  };
  let far;
  if (beam) {
    const battery = standing.sort((a, b) => from(me, a) - from(me, b))[0];
    const them = players.find(({ name }) => name === beam.name);
    if (battery && beam.mine) far = (x, y) => Math.max(0, from({ x, y }, battery) - room.battery.reach + 1) * DRAW;
    else if (!battery && them) far = (x, y) => gap(them, { x, y }) * DRAW;
    else if (!battery) far = (x, y) => gap(me, { x, y }) * DRAW;
  }
  act(stage, { ...pace(stage), target: body, style: "ranged", fast: true, floor: room.floor, cost, far });
}

module.exports = { singled, turn, singled, batteries };
