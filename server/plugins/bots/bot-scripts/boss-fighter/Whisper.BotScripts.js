"use strict";

// The Whisperer's specials (`specials`), each announced in the chat: leeches to tread out in the Shadow Realm (`realm`) without touching the
// dark ones, screeches to stand behind columns for, which wear out and show only over there how much they stand, and souls to silence a set at
// a time. The planning is pure functions over plain data, like the cues; `play` makes this tick's click.

const Cues = require("./Cues.BotScripts");

/** Tiles a tick of running covers. */
const RUN_TILES = 2;
/** Between two clicks on the fragment, and between two clicks on the same soul. */
const SWITCH_TICKS = 2;
const SHOT_TICKS = 3;
/** Swaps tried on an order of leeches before it is good enough. */
const ORDER_ROUNDS = 4;

const apart = (a, b) => Math.max(Math.abs(a.x - b.x), Math.abs(a.y - b.y));

/** The special that is on: the last one announced, unless it is over. Noticed after the player's reaction delay. */
function current(visit, specials, lines, tick, skill, random) {
  const kindOf = (line) => Object.keys(specials).find((kind) => line.text.includes(specials[kind].says));
  const line = lines.findLast(kindOf);
  if (line && visit.special?.at !== line.tick) {
    const [min, max] = skill.reactionTicks;
    visit.special = { kind: kindOf(line), at: line.tick, noticedAt: line.tick + min + Math.floor(random() * (max - min + 1)), standing: new Map() };
  }
  const { special } = visit;
  return special && tick >= special.noticedAt && tick - special.at <= specials[special.kind].over ? special : null;
}

/** An order to tread on them all in, short enough: always the nearest next, then turned round wherever that is shorter. */
function treadOrder(me, tiles) {
  const left = [...tiles];
  const order = [];
  for (let at = me; left.length;) {
    left.sort((a, b) => apart(at, a) - apart(at, b) || Math.abs(at.x - a.x) + Math.abs(at.y - a.y) - Math.abs(at.x - b.x) - Math.abs(at.y - b.y));
    at = left.shift();
    order.push(at);
  }
  // A tick covers two tiles, but stops on each leech.
  const ticks = (a, b) => (b ? Math.ceil(apart(a, b) / RUN_TILES) : 0);
  const length = (route) => route.reduce((sum, tile, at) => sum + ticks(at ? route[at - 1] : me, tile), 0);
  let best = order;
  for (let round = 0; round < ORDER_ROUNDS; round++) {
    const before = length(best);
    for (let from = 0; from < best.length - 1; from++) for (let to = from + 1; to < best.length; to++) {
      const turned = [...best.slice(0, from), ...best.slice(from, to + 1).reverse(), ...best.slice(to + 1)];
      if (length(turned) < length(best)) best = turned;
    }
    if (length(best) === before) break;
  }
  return best;
}

/** Where to click on the way to a tile so that the run treads on nothing that hurts: two tiles on only when every way there is clean. */
function carefulStep(memory, { me, to, blocked }) {
  const next = Cues.cleanStep(memory, { me, to, blocked });
  if (apart(me, next) < RUN_TILES) return next;
  const between = [];
  for (let dx = -1; dx <= 1; dx++) for (let dy = -1; dy <= 1; dy++) {
    const tile = { x: me.x + dx, y: me.y + dy, z: me.z };
    if ((dx || dy) && apart(tile, next) === 1) between.push(tile);
  }
  const clean = between.filter((tile) => !memory.pools.has(`${tile.x},${tile.y}`));
  if (clean.length === between.length && apart(me, next) === RUN_TILES) return next;
  const straight = (tile) => Math.abs(tile.x - next.x) + Math.abs(tile.y - next.y);
  return clean.filter((tile) => !blocked(tile)).sort((a, b) => straight(a) - straight(b))[0] ?? next;
}

/**
 * Which column to stand behind for each screech, by index: the ones that last longest are kept for the last, the others chosen near them.
 * `standing` is what each has left before the first screech; one never seen over there counts as good for one.
 */
function columnPlan(columns, standing, blasts, wear, me) {
  const plan = [];
  let near = null;
  for (let blast = blasts; blast >= 1; blast--) {
    const lasts = (column) => (standing.get(column.index) ?? wear) >= blast * wear;
    const from = near ?? me;
    // Not one that a later screech would need more: the weakest that still stands then.
    const [pick] = columns.filter((column) => !plan.includes(column) && lasts(column))
      .sort((a, b) => (standing.get(a.index) ?? wear) - (standing.get(b.index) ?? wear) || apart(from, a) - apart(from, b));
    plan.unshift(pick ?? null);
    near = pick ?? near;
  }
  return plan;
}

/** The nearest open tile of the water's lee, as wide as the column and right behind it. */
function leeOf(column, size, me, blocked) {
  const tiles = [];
  for (let dx = 0; dx < size; dx++) for (let dy = 0; dy < size; dy++) tiles.push({ x: column.x + dx, y: column.y + size + dy, z: me.z });
  return tiles.filter((tile) => !blocked(tile)).sort((a, b) => apart(me, a) - apart(me, b))[0] ?? null;
}

/** Which soul to silence: of a set that is begun, else of the smallest; null until one has said whose it is. */
function soulToSilence(souls, sets, told, current) {
  const setOf = (soul) => sets.find((set) => set.says === told.get(soul.index));
  const left = (set) => souls.filter((soul) => setOf(soul) === set).length;
  const known = souls.filter((soul) => setOf(soul));
  return known.sort((a, b) => (b.index === current) - (a.index === current) || left(setOf(a)) - left(setOf(b)) || a.distance - b.distance)[0] ?? null;
}

/** This tick's click for the special that is on; false when there is none to make and the fight goes on as ever. */
function play({ sdk, boss, visit, special, me, tick, around, blocked, clickDue, idle }) {
  const { read, write } = sdk.client;
  const { realm, specials } = boss;
  const facts = specials[special.kind];
  const age = tick - special.at;
  const over = read.getVarbit(realm.varbit) === 1;
  const stone = read.getInventory().find((item) => item.id === realm.item);
  const cross = () => {
    if (stone && clickDue(visit, "realm", tick, SWITCH_TICKS)) write.useItem(stone.slot, realm.option);
    return true;
  };
  if (special.kind === "leeches") {
    if (!over) return stone ? cross() : false;
    const light = read.getNearbyLocs({ radius: 25 }).filter((loc) => loc.id === facts.light);
    if (!light.length) return false;
    const keyOf = ({ x, y }) => `${x},${y}`;
    const there = new Set(light.map(keyOf));
    special.order = special.order?.filter((tile) => there.has(keyOf(tile))) ?? [];
    if (!special.order.length) special.order = treadOrder(me, light.map(({ x, y }) => ({ x, y, z: me.z })));
    const next = carefulStep(visit.memory, { me, to: special.order[0], blocked });
    write.walk(next.x, next.y, true);
    return true;
  }
  if (special.kind === "screech") {
    const columns = around.filter((npc) => facts.columns.includes(npc.id) || facts.columns.includes(npc.shownId));
    if (!columns.length) return false;
    const barOf = (column) => column.bars.find((bar) => bar.id === facts.bar);
    if (over && !special.standing.size && columns.every(barOf)) {
      for (const column of columns) special.standing.set(column.index, Math.round((barOf(column).percent / 100) * facts.hitpoints));
    }
    // Over there to see what stands, and back: her realm wears at the mind.
    if (stone && age <= facts.until && over === special.standing.size > 0) return cross();
    special.plan ??= special.standing.size || age > facts.until ? columnPlan(columns, special.standing, facts.blasts.length, facts.wear, me).map((column) => column?.index) : null;
    const blast = facts.blasts.findIndex((at) => age <= at);
    if (!special.plan || blast < 0) return false;
    const column = columns.find((npc) => npc.index === special.plan[blast]) ?? columns.sort((a, b) => a.distance - b.distance)[0];
    const lee = leeOf(column, facts.size, me, blocked);
    const sheltered = me.x >= column.x && me.x < column.x + facts.size && me.y >= column.y + facts.size && me.y < column.y + facts.size * 2;
    if (!lee || sheltered) return idle();
    write.walk(lee.x, lee.y, true);
    return true;
  }
  const souls = around.filter((npc) => (facts.npcs.includes(npc.id) || facts.npcs.includes(npc.shownId)) && npc.hitpoints > 0);
  if (!over) return stone ? cross() : false;
  special.told ??= new Map();
  for (const soul of souls) if (soul.chat) special.told.set(soul.index, soul.chat);
  const soul = soulToSilence(souls, facts.sets, special.told, special.soul);
  if (!soul) return souls.length > 0;
  special.soul = soul.index;
  if (me.targetIndex !== soul.index || clickDue(visit, `soul ${soul.index}`, tick, SHOT_TICKS)) write.interactNpc(soul.index, "Attack");
  return true;
}

module.exports = { current, treadOrder, carefulStep, columnPlan, leeOf, soulToSilence, play };
