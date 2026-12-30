"use strict";

// One tick against a boss who fights with fire and shadow (`boss.pact`: Yama). It stands off with magic, prays by the light of his last
// cast, soaks each of his specials on a glyph of its element, and plans its steps between the waves, the streaks and the falling rocks.
// Twice he throws it before the Judge: over the stones between its fire spells, then blow by blow in the style it does not pray against.

const Cues = require("./Cues.BotScripts");
const { plan } = require("./SolHeredit.BotScripts");
const Supplies = require("./Supplies.BotScripts");

const SIGHT = 32;
/** In his domain whoever is there is seen from anywhere: his throne from the way in. */
const FAR_SIGHT = 64;
const CHAT_LINES = 10;
const CYCLES_PER_TICK = 30;
/** A wave shows its whole way at once, and is so long under way. */
const WAVE_TICKS = 40;
const OTHER = Object.freeze({ fire: "shadow", shadow: "fire" });
const OTHER_STYLE = Object.freeze({ magic: "ranged", ranged: "magic" });
/** What each costs: more than its hitpoints, as a wave takes the prayers off and a streak holds it for the next one. */
const WAVE_COST = 70;
const STREAK_COST = 60;
const CRASH_COST = 60;
const FIREBALL_COST = 20;
/** Beside him he swings his axe, which no prayer stops wholly. */
const BESIDE_COST = 20;
/** A glyph stepped on before it is wanted hurts and is gone for a while. */
const WASTE_COST = 12;
const SWING_WORTH = 25;
/** A tile further from the glyph that has to soak what is on its way. */
const SOAK_PULL = 6;
const WAIT_PULL = 0.5;
/** Ticks from a cast to its landing: the prayer for it stays up as long. */
const CAST_TICKS = 3;
/** A void flare has no life to take for as long after it comes. */
const FLARE_TICKS = 3;
/** His specials come further apart than this. */
const SPECIAL_TICKS = 10;
const SPENT_FLARE = 15;
const SPEED = Object.freeze({ magic: 5, melee: 4 });
/** From this near he is challenged on his throne; the middle of his arena is. */
const NEAR_TILES = 13;
/** Round the Judge, where to stand. */
const LEDGE = 6;

const key = (x, y) => `${x},${y}`;
const gap = (a, b) => Math.max(Math.abs(a.x - b.x), Math.abs(a.y - b.y));
const plain = (text) => text.replace(/<[^>]*>/g, "");

/** Notes what he starts and what the player has soaked. */
function watch(pact, known, { tick, body, graphics, chat, glyphs }, skill, random) {
  const delay = () => skill.reactionTicks[0] + Math.floor(random() * (skill.reactionTicks[1] - skill.reactionTicks[0] + 1));
  const cast = (style, at) => {
    known.cast = { style, at };
  };
  for (const light of body?.graphics ?? []) {
    if (light.tick <= (known.litAt ?? -Infinity) || !pact.casts[light.id]) continue;
    known.litAt = light.tick;
    cast(pact.casts[light.id], light.tick);
  }
  // A blow on him in the same tick puts his light out, and his arms still show that he casts: the other of the two, as they take turns.
  if (known.cast && body?.animation === pact.swings && body.animationTick > known.cast.at + CAST_TICKS) cast(OTHER_STYLE[known.cast.style], body.animationTick);
  // Of two that say the same it takes the one that lands sooner.
  const signs = [
    ...(body?.graphics ?? []).flatMap((light) => pact.specials.filter((one) => one.light === light.id).map((one) => ({ ...one, at: light.tick + one.lands }))),
    ...chat.flatMap((line) => pact.specials.filter(({ says }) => plain(says) === plain(line.text)).map((one) => ({ ...one, at: line.tick - one.saidAfter + one.lands }))),
  ].sort((a, b) => b.at - a.at);
  const newest = signs[0] && signs.filter(({ element, at }) => element === signs[0].element && at > signs[0].at - SPECIAL_TICKS).at(-1);
  if (newest && newest.at > (known.landed ?? -Infinity) + SPECIAL_TICKS) {
    known.landed = newest.at;
    known.last = newest.element;
    known.special = { element: newest.element, at: newest.at, from: tick + delay() };
  }
  for (const [element, line] of Object.entries(pact.glyphs.says)) {
    const heard = chat.findLast(({ text }) => plain(text) === plain(line));
    if (heard && heard.serial > (known.heard ?? -1)) {
      known.heard = heard.serial;
      if (known.special?.element === element) known.special = null;
    }
  }
  if (known.special && tick >= known.special.at) known.special = null;
  // Which element there is more of is the one his first special has.
  const major = glyphs.find(({ isMajor }) => isMajor);
  if (major) known.major = major.element;
  known.streaks ??= new Map();
  for (const { id, x, y, tick: at } of graphics) {
    if (id !== pact.streaks.graphic) continue;
    const row = known.streaks.get(y);
    if (!row || at > row.tick + 3) known.streaks.set(y, { tick: at, x, dir: x < known.middle ? 1 : -1 });
    else if (at > row.tick || (at === row.tick && (x - row.x) * row.dir > 0)) Object.assign(row, { tick: at, x });
  }
}

/** The element of his next special: the other one of the last, and of the phase's first the one with more glyphs. */
const nextElement = (known) => (known.last ? OTHER[known.last] : known.major ?? null);

/** What to protect from. While he stands on his throne's floor for good (`last`) each cast is the other style of the one before. */
function prayerFor(pact, known, { tick, last }) {
  const { cast } = known;
  if (last) {
    if (!cast) return known.major ? pact.styles[known.major] : "magic";
    return tick - cast.at <= CAST_TICKS ? cast.style : OTHER_STYLE[cast.style];
  }
  return pact.styles[known.last ?? OTHER[known.major] ?? "fire"];
}

/** The tiles three rocks in a line will close in on: `(x, y) => boolean`. */
function crashed({ reach, steps }, rocks) {
  const centre = rocks.find((rock) => !rock.delay) ?? rocks[0];
  const side = rocks.find((rock) => rock !== centre);
  if (!side) return () => false;
  const [ux, uy] = [Math.sign(side.x - centre.x), Math.sign(side.y - centre.y)];
  return (x, y) => {
    const [dx, dy] = [x - centre.x, y - centre.y];
    if (ux && uy) return Math.abs(dx) + Math.abs(dy) <= steps && dx * ux * dy * uy >= 0;
    const [along, across] = [Math.abs(dx * ux + dy * uy), Math.abs(dx * uy - dy * ux)];
    return along <= reach && across <= along;
  };
}

/** What being on a tile so many ticks from now costs. What lands does so as the next tick begins, before the player has moved. */
function costs(pact, known, { tick, body, graphics, glyphs, wanted }) {
  const waves = new Set();
  const rocks = new Map();
  for (const { id, x, y, tick: at, delay = 0 } of graphics) {
    if (pact.waves.includes(id)) waves.add(`${key(x, y)}@${at + Math.floor(delay / CYCLES_PER_TICK)}`);
    else if (id === pact.crash.rock && at + pact.crash.lands >= tick) rocks.set(at, [...(rocks.get(at) ?? []), { x, y, delay }]);
  }
  const crashes = [...rocks].map(([at, three]) => ({ at: at + pact.crash.lands, hits: crashed(pact.crash, three) }));
  const lit = new Set(glyphs.filter((glyph) => glyph !== wanted).map(({ x, y }) => key(x, y)));
  return (ahead, x, y) => {
    const now = tick + ahead + 1;
    let cost = 0;
    if (waves.has(`${key(x, y)}@${now}`)) cost += WAVE_COST;
    for (const { at, hits } of crashes) if (now === at && hits(x, y)) cost += CRASH_COST;
    const row = known.streaks?.get(y);
    if (row && now - row.tick <= 24) {
      const [far, near] = [row.x + row.dir * pact.streaks.tilesPerTick * (now - row.tick), row.x + row.dir * (pact.streaks.tilesPerTick * (now - row.tick) - 1)];
      if (x === far || x === near) cost += STREAK_COST;
    }
    if (body && Cues.distanceTo({ x, y }, body, body.size).tiles <= 1) cost += BESIDE_COST;
    if (lit.has(key(x, y))) cost += WASTE_COST;
    return cost;
  };
}

/** The stone to jump to: as far up as one goes without landing where a fire spell is or comes next. */
function nextStone({ stone }, me, stones, surges) {
  const burns = new Set(surges.flatMap(({ x, y }) => [key(x, y), key(x, y - 1)]));
  return stones.filter((to) => gap(to, me) >= 1 && gap(to, me) <= stone.reach && !burns.has(key(to.x, to.y)))
    .sort((a, b) => b.y - a.y || Math.abs(a.x - me.x) - Math.abs(b.x - me.x))
    .find((to) => to.y > me.y || burns.has(key(me.x, me.y))) ?? null;
}

/** Over the stones to the Judge and against it. */
function judged(ctx, boss, skill, fight, { me, tick, judge, npcs, locs, graphics, by, hurt }) {
  const { sdk, state: { visit } } = ctx;
  const { read, write, queries } = sdk.client;
  const { judge: court } = boss.pact;
  const wields = court.answers[judge.headIcon] ?? "magic";
  const { style: own } = queries.attackReach(read.self());
  if (hurt) Supplies.eat(sdk);
  fight.pray(sdk, ctx.state, { style: null, fighting: true }, own, skill);
  if (me.y < court.platform + by.y) {
    const surges = npcs.filter((npc) => npc.id === court.surge);
    const to = nextStone(court, me, locs.filter((loc) => loc.id === court.stone.id), surges);
    if (to) write.interactLoc(to.x, to.y, to.id, court.stone.option);
    return;
  }
  if (wields !== own) Supplies.dressFor(sdk, wields);
  const { style, distance: reach = 1 } = queries.attackReach(read.self());
  const falls = new Map(graphics.filter(({ id }) => id === court.fireball.graphic).map((entry) => [key(entry.x, entry.y), entry.tick + court.fireball.lands]));
  const hits = (x, y) => style === wields && Cues.inReach({ x, y }, judge, judge.size, reach);
  const step = plan({ arena: { minX: judge.x - LEDGE, maxX: judge.x + judge.size - 1 + LEDGE, minY: court.platform + by.y, maxY: judge.y + judge.size - 1 + LEDGE } }, judge, me, {
    waits: queries.attackDelay(read.self()), every: SPEED[wields], worth: SWING_WORTH,
    cost: (ahead, x, y) => {
      const at = falls.get(key(x, y));
      return at !== undefined && [at, at - 1].includes(tick + ahead) ? FIREBALL_COST : 0;
    },
    blocked: (x, y) => queries.tileBlocked(read.self(), { x, y, z: me.z }),
    hits,
    // It ends beside the Judge either way: every other blow is one by hand.
    far: (x, y) => Math.max(0, Cues.distanceTo({ x, y }, judge, judge.size).tiles - 1),
  });
  act(sdk, fight, visit, me, tick, step, judge, hits);
}

/** Makes the planned move: the walk, or the blow at `target`, which is clicked ahead of its turn once it is within reach. */
function act(sdk, fight, visit, me, tick, step, target, hits) {
  if (!step) return;
  if (!step.attack && (step.x !== me.x || step.y !== me.y)) sdk.client.write.walk(step.x, step.y, true);
  else if (target && hits(me.x, me.y) && fight.attackDue(sdk, visit, me, target, tick)) sdk.client.write.interactNpc(target.index, "Attack");
}

/** Plays one tick in his domain. `fight` is Fight.BotScripts, whose way of praying, looting and leaving this shares. */
function turn(ctx, onMap, skill, fight, random = Math.random) {
  const { sdk, state, params, log } = ctx;
  const boss = fight.placed(sdk, onMap);
  const { pact } = boss;
  const { read, write, queries } = sdk.client;
  const { visit } = state;
  const tick = read.tick();
  const me = read.getPlayer();
  if (me.hitpoints <= 0) return;
  const by = { x: boss.centre.x - onMap.centre.x, y: boss.centre.y - onMap.centre.y };
  const npcs = read.getNearbyNpcs({ radius: FAR_SIGHT });
  const locs = read.getNearbyLocs({ radius: SIGHT });
  const graphics = read.getGraphics({ sinceTick: tick - WAVE_TICKS });
  const known = visit.pact ??= { middle: boss.centre.x, trials: new Set() };
  const body = npcs.find((npc) => npc.id === pact.yama) ?? null;
  const judge = npcs.find((npc) => npc.id === pact.judge.npc && npc.hitpoints > 0) ?? null;
  const hurt = me.hitpoints <= Math.min(me.maxHitpoints * 0.75, Math.max(boss.safeHitpoints, me.maxHitpoints * skill.eatAtRatio));

  if (body && body.hitpoints > 0) known.fighting = true;
  if (known.fighting && body && body.hitpoints <= 0) {
    Object.assign(known, { fighting: false, last: null, special: null, cast: null, major: null, trials: new Set() });
    visit.killedAt = tick;
    visit.lootTries.clear();
    state.kills += 1;
    log(`Kill ${state.kills}: ${boss.name}`);
  }
  const { fighting } = known;
  if (fighting) Supplies.keepRunning(sdk);
  const why = visit.leaving ?? fight.reasonToLeave({
    fighting, looting: !fighting && tick - visit.killedAt < fight.LOOT_LANDS_TICKS + LOOT_TICKS, hurt,
    food: Supplies.foodCount(sdk), minFood: params.minFood, enoughKills: params.kills > 0 && state.kills >= params.kills,
  });
  if (why && !(fighting && judge)) {
    if (!visit.leaving) log(`Leaving: ${why}`);
    visit.leaving = why;
    if (hurt) Supplies.eat(sdk);
    if (locs.some((loc) => loc.name === pact.gate.object && loc.options?.includes(pact.gate.option) && me.y > loc.y)) fight.clickExit(sdk, { ...boss, exit: pact.gate }, visit, me, tick);
    else fight.clickExit(sdk, boss, visit, me, tick);
    return;
  }
  if (judge) {
    known.trials.add(judge.index);
    Object.assign(known, { last: null, special: null, cast: null });
    judged(ctx, boss, skill, fight, { me, tick, judge, npcs, locs, graphics, by, hurt });
    return;
  }
  if (!fighting) {
    fight.pray(sdk, state, { style: null, fighting: false }, "magic", skill);
    if (tick - visit.killedAt < fight.LOOT_LANDS_TICKS + LOOT_TICKS) {
      fight.loot(sdk, boss, visit, me, params.lootValue, tick);
      return;
    }
    if (queries.attackReach(read.self()).style !== "magic" && Supplies.dressFor(sdk, "magic")) return;
    if (read.getDialog()) write.continueDialog();
    const throne = npcs.find((npc) => npc.options?.includes(pact.throne.option));
    if (!throne || gap(me, throne) > NEAR_TILES) fight.walkTowards(sdk, visit, me, boss.centre, tick);
    else if (fight.clickDue(visit, "challenge", tick, fight.STYLE_TICKS)) write.interactNpc(throne.index, pact.throne.option);
    return;
  }

  const half = pact.glyphs.size >> 1;
  const glyphs = locs.filter((loc) => pact.glyphs.elements[loc.id]).map((loc) => ({
    x: loc.x + half, y: loc.y + half, element: pact.glyphs.elements[loc.id], isMajor: pact.glyphs.major.some((at) => at.x + by.x === loc.x && at.y + by.y === loc.y),
  }));
  watch(pact, known, { tick, body, graphics, glyphs, chat: read.getChat({ types: ["game"], limit: CHAT_LINES }) }, skill, random);
  const last = known.trials.size >= 2;
  const { style: own, distance: reach = 1 } = queries.attackReach(read.self());
  fight.pray(sdk, state, { style: prayerFor(pact, known, { tick, last }), fighting: true }, own, skill);
  if (hurt) Supplies.eat(sdk);
  if (!Supplies.curePoison(sdk) && !Supplies.restorePrayer(sdk)) Supplies.boost(sdk, "magic");
  if (own !== "magic") Supplies.dressFor(sdk, "magic");
  if (!body) return;

  known.flares ??= new Map();
  const flares = npcs.filter((npc) => npc.id === pact.flares.npc && npc.hitpoints > 0);
  for (const { index } of flares) if (!known.flares.has(index)) known.flares.set(index, tick);
  // One that is as good as dead hardly bursts: first the other.
  const target = flares.filter(({ index }) => tick - known.flares.get(index) >= FLARE_TICKS)
    .sort((a, b) => Number(a.hitpoints <= SPENT_FLARE) - Number(b.hitpoints <= SPENT_FLARE) || a.hitpoints - b.hitpoints || a.distance - b.distance)[0] ?? body;
  const { special } = known;
  const soaking = special && tick >= special.from ? special : null;
  const element = special?.element ?? nextElement(known);
  const wanted = glyphs.filter((glyph) => glyph.element === element).sort((a, b) => gap(me, a) - gap(me, b))[0] ?? null;
  const from = (x, y) => Cues.distanceTo({ x, y }, target, target.size ?? 1).tiles;
  const hits = (x, y) => own === "magic" && from(x, y) >= 1 && from(x, y) <= reach;
  const rows = floorOf(pact.rows, by);
  const step = plan({ arena: boss.floor }, { ...target, size: target.size ?? 1 }, me, {
    waits: queries.attackDelay(read.self()), every: SPEED.magic, worth: soaking ? 0 : SWING_WORTH,
    cost: costs(pact, known, { tick, body, graphics, glyphs, wanted: soaking ? wanted : null }),
    blocked: (x, y) => !rows.has(key(x, y)) || queries.tileBlocked(read.self(), { x, y, z: me.z }),
    hits,
    far: (x, y) => {
      if (soaking && wanted) return gap(wanted, { x, y }) * SOAK_PULL;
      // Where each of the flares can be hit from.
      if (flares.length) return flares.reduce((sum, flare) => sum + Math.max(0, Cues.distanceTo({ x, y }, flare, flare.size ?? 1).tiles - reach), 0);
      // One step off the glyph it will need, or anywhere he can be hit from.
      return Math.max(0, from(x, y) - reach) + (wanted ? Math.max(0, gap(wanted, { x, y }) - 1) * WAIT_PULL : 0);
    },
  });
  act(sdk, fight, visit, me, tick, step, target, hits);
}

/** What he leaves comes so long after his death. */
const LOOT_TICKS = 8;

/** The tiles of his arena, which is no rectangle. */
function floorOf(rows, by) {
  const tiles = new Set();
  for (const [y, ranges] of rows) for (const [minX, maxX] of ranges) for (let x = minX; x <= maxX; x++) tiles.add(key(x + by.x, y + by.y));
  return tiles;
}

module.exports = { turn, watch, nextElement, prayerFor, crashed, costs, nextStone };
