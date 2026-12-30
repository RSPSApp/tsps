"use strict";

// The Whisperer's specials (`specials`), each announced in the chat: leeches to tread out in the Shadow Realm (`realm`) without touching the
// dark ones, screeches to stand behind columns for, which wear out and show only over there how much they stand, and souls to silence a set at
// a time. The planning is pure functions over plain data, like the cues; `play` makes this tick's click.

/** Tiles a tick of running covers. */
const RUN_TILES = 2;
/** Between two clicks on the fragment, and between two clicks on the same soul. */
const SWITCH_TICKS = 2;
const SHOT_TICKS = 3;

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

/** What one tick's run can do: where it ends, and the tiles it may cross on the way (the server picks which of two). */
const STRIDES = [];
for (let dx = -RUN_TILES; dx <= RUN_TILES; dx++) for (let dy = -RUN_TILES; dy <= RUN_TILES; dy++) {
  if (!dx && !dy) continue;
  const over = [];
  if (Math.max(Math.abs(dx), Math.abs(dy)) === RUN_TILES) for (const x of new Set([Math.floor(dx / 2), Math.ceil(dx / 2)])) for (const y of new Set([Math.floor(dy / 2), Math.ceil(dy / 2)])) over.push([x, y]);
  STRIDES.push({ dx, dy, over });
}
const keyOf = ({ x, y }) => `${x},${y}`;
/** How far from the leeches a way round the dark ones may lead. */
const DETOUR_TILES = 4;

/** The runs of one tick that tread on nothing that hurts, from a tile. */
function cleanStrides(from, { dark, blocked, z }) {
  const clean = (x, y) => !dark.has(`${x},${y}`) && !blocked({ x, y, z });
  return STRIDES.filter(({ dx, dy, over }) => clean(from.x + dx, from.y + dy) && over.every(([x, y]) => clean(from.x + x, from.y + y)))
    .map(({ dx, dy, over }) => ({ x: from.x + dx, y: from.y + dy, z, over: over.length === 1 ? `${from.x + over[0][0]},${from.y + over[0][1]}` : null }));
}

/** Ticks of clean running from a tile to every other near the leeches. */
function ticksFrom(from, tiles, ground) {
  const xs = [from, ...tiles].map(({ x }) => x), ys = [from, ...tiles].map(({ y }) => y);
  const [minX, maxX, minY, maxY] = [Math.min(...xs) - DETOUR_TILES, Math.max(...xs) + DETOUR_TILES, Math.min(...ys) - DETOUR_TILES, Math.max(...ys) + DETOUR_TILES];
  const ticks = new Map([[keyOf(from), 0]]);
  for (let edge = [from]; edge.length;) {
    const next = [];
    for (const at of edge) for (const to of cleanStrides(at, ground)) {
      if (to.x < minX || to.x > maxX || to.y < minY || to.y > maxY || ticks.has(keyOf(to))) continue;
      ticks.set(keyOf(to), ticks.get(keyOf(at)) + 1);
      next.push(to);
    }
    edge = next;
  }
  return ticks;
}

/**
 * An order to tread on them all in, short enough: always the nearest next, then a stretch turned round or one leech moved wherever that is
 * shorter. Counted in ticks of clean running, stopping on each.
 */
function treadOrder(me, tiles, ground) {
  const from = new Map([me, ...tiles].map((tile) => [tile, ticksFrom(tile, tiles, ground)]));
  const ticks = (a, b) => from.get(a).get(keyOf(b)) ?? 99;
  const length = (route) => route.reduce((sum, tile, at) => sum + ticks(at ? route[at - 1] : me, tile), 0);
  const left = [...tiles];
  let best = [];
  for (let at = me; left.length;) {
    left.sort((a, b) => ticks(at, a) - ticks(at, b) || Math.abs(at.x - a.x) + Math.abs(at.y - a.y) - Math.abs(at.x - b.x) - Math.abs(at.y - b.y));
    at = left.shift();
    best.push(at);
  }
  for (let before = Infinity; length(best) < before;) {
    before = length(best);
    for (let a = 0; a < best.length; a++) for (let b = 0; b < best.length; b++) {
      const without = best.filter((_, at) => at !== a);
      const moved = [...without.slice(0, b), best[a], ...without.slice(b)];
      const turned = a < b ? [...best.slice(0, a), ...best.slice(a, b + 1).reverse(), ...best.slice(b + 1)] : best;
      for (const route of [moved, turned]) if (length(route) < length(best)) best = route;
    }
  }
  return best;
}

/** This tick's run towards the first of the order, or over it when it lies on the way to the second; null when no clean way leads there. */
function treadStep(me, [first, second], tiles, ground) {
  const toFirst = ticksFrom(first, [me, ...tiles], ground);
  const toSecond = second && ticksFrom(second, [me, ...tiles], ground);
  const strides = cleanStrides(me, ground);
  const onIt = strides.filter((to) => keyOf(to) === keyOf(first) || to.over === keyOf(first));
  const ticks = onIt.length ? (to) => toSecond?.get(keyOf(to)) ?? 0 : (to) => toFirst.get(keyOf(to)) ?? 99;
  const [best] = (onIt.length ? onIt : strides).sort((a, b) => ticks(a) - ticks(b));
  return best && ticks(best) < 99 ? { x: best.x, y: best.y, z: me.z } : null;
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

/**
 * Which soul to silence: the one it is on, else of the set that needs the fewest more; null until one has said whose it is. `silenced` are those
 * it has done, by index. Null too, with `elsewhere`, while the rest of a begun set is out of sight.
 */
function soulToSilence(souls, sets, told, current, silenced = new Set()) {
  const setOf = (index) => sets.find((set) => set.says === told.get(index));
  const done = (set) => [...silenced].filter((index) => setOf(index) === set).length;
  // By what a set is, not by what is in sight: from one end the far ones are not.
  const left = (set) => set.size - done(set);
  const known = souls.filter((soul) => setOf(soul.index));
  if (!known.length) return { soul: null, elsewhere: false };
  const begun = sets.filter((set) => done(set) > 0 && left(set) > 0).sort((a, b) => left(a) - left(b))[0];
  const [soul] = known.sort((a, b) => (b.index === current) - (a.index === current) || left(setOf(a.index)) - left(setOf(b.index)) || a.distance - b.distance);
  const elsewhere = !!begun && soul.index !== current && left(setOf(soul.index)) > left(begun);
  return { soul: elsewhere ? null : soul, elsewhere };
}

/** This tick's click for the special that is on; false when there is none to make and the fight goes on as ever. */
function play({ sdk, boss, visit, special, me, tick, around, blocked, clickDue, idle }) {
  const { read, write } = sdk.client;
  const { realm, specials } = boss;
  const facts = specials[special.kind];
  const age = tick - special.at;
  const over = !!boss.inRealm;
  const stone = read.getInventory().find((item) => item.id === realm.item);
  const cross = () => {
    if (stone && clickDue(visit, "realm", tick, SWITCH_TICKS)) write.useItem(stone.slot, realm.option);
    return true;
  };
  if (special.kind === "leeches") {
    if (!over) return stone ? cross() : false;
    const leeches = read.getNearbyLocs({ radius: 25 });
    const light = leeches.filter((loc) => loc.id === facts.light);
    if (!light.length) return false;
    const there = new Set(light.map(keyOf));
    const tiles = light.map(({ x, y }) => ({ x, y, z: me.z }));
    // She holds still meanwhile: under her is as good as anywhere, and some lie there.
    const ground = { dark: new Set(leeches.filter((loc) => loc.id === facts.dark).map(keyOf)), blocked, z: me.z };
    special.order = special.order?.filter((tile) => there.has(keyOf(tile))) ?? [];
    if (!special.order.length) special.order = treadOrder(me, tiles, ground);
    const next = treadStep(me, special.order, tiles, ground) ?? special.order[0];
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
  special.silenced ??= new Set();
  for (const npc of around) if (special.told.has(npc.index) && npc.hitpoints <= 0) special.silenced.add(npc.index);
  const { soul, elsewhere } = soulToSilence(souls, facts.sets, special.told, special.soul, special.silenced);
  if (elsewhere) write.walk(boss.centre.x, boss.centre.y, true);
  if (!soul) return souls.length > 0;
  special.soul = soul.index;
  if (me.targetIndex !== soul.index || clickDue(visit, `soul ${soul.index}`, tick, SHOT_TICKS)) write.interactNpc(soul.index, "Attack");
  return true;
}

module.exports = { current, treadOrder, treadStep, columnPlan, leeOf, soulToSilence, play };
