"use strict";

// One tick against a boss met in a dream (`boss.dream`: The Nightmare). Her shield is beaten down by hand, then the four totems are charged
// from afar, and before the next phase the sleepwalkers are stopped on their way to her. Each thing she does leaves some of the floor
// deadly for some ticks, so it plans the next ones tile by tile.

const Cues = require("./Cues.BotScripts");
const { plan } = require("./SolHeredit.BotScripts");
const Supplies = require("./Supplies.BotScripts");

const SIGHT = 32;
const CHAT_LINES = 20;
/** What each costs, in hitpoints: a rift, her charge across the room, a tick of the flowers' flies, being drowsy. */
const RIFT_COST = 45;
const SURGE_COST = 55;
const FLIES_COST = 25;
const DROWSY_COST = 40;
/** Under her nothing can be hit, and her rifts always open there. */
const UNDER_COST = 6;
/** Ticks between two blows of what it fights with, and what one is worth in hitpoints. */
const SWING_TICKS = 4;
const SWING_WORTH = 14;
/** Her next blow comes no sooner than this after one: the prayer for it stays up as long. */
const BLOW_TICKS = 5;
/** At so much of its hitpoints it takes a bite before anything else. */
const DIRE_RATIO = 0.4;

const key = (x, y) => `${x},${y}`;
const inside = (box, x, y) => x >= box.minX && x <= box.maxX && y >= box.minY && y <= box.maxY;

/** Keeps what her lines tell: whether the prayers are shuffled and whether something grows in the player. */
function listen(dream, known, lines) {
  for (const { serial, text } of lines) {
    if (serial <= (known.serial ?? -1)) continue;
    known.serial = serial;
    if (text.includes(dream.curse.starts)) known.cursed = true;
    else if (text.includes(dream.curse.ends)) known.cursed = false;
    else if (text.includes(dream.parasite.says)) known.infected = true;
    else if (dream.parasite.over.some((line) => text.includes(line))) known.infected = false;
  }
  return known;
}

/** What to protect from: her blow under way, else a husk or a parasite on the player, else what she struck with last; as the prayer that stops it now. */
function prayerFor(dream, known, { tick, husks, parasites }) {
  const { blow } = known;
  const under = blow && tick - blow.at <= BLOW_TICKS ? blow.style : null;
  const pest = husks.length ? dream.husks[(husks.find((npc) => dream.husks[npc.id] === "magic") ?? husks[0]).id] : parasites.length ? "ranged" : null;
  const style = under ?? pest ?? blow?.style ?? "magic";
  return known.cursed ? dream.curse.answers[style] : style;
}

/** What to hit and with what: `{ npc, style }`, or null. A husk holds the player, a parasite undoes the work, a walker feeds her blast. */
function targetOf(dream, { body, husks, parasites, walkers, totems, unseen, own, me, mine }) {
  const nearest = (list) => [...list].sort((a, b) => a.distance - b.distance)[0];
  if (husks.length) return { npc: husks.find((npc) => dream.husks[npc.id] === "magic") ?? husks[0], style: "melee" };
  if (walkers.length) return { npc: walkers.find((npc) => npc.index === mine) ?? nearest(walkers), style: "magic" };
  if (parasites.length) return { npc: nearest(parasites), style: totems.length ? own : "melee" };
  if (dream.weak.includes(body?.id)) {
    const from = (npc) => Cues.distanceTo(me, npc, dream.totems.size).tiles;
    // One in the far corner is out of sight: it is where it always is.
    const [to] = (totems.length ? totems : unseen).toSorted((a, b) => from(a) - from(b));
    return to ? { [totems.length ? "npc" : "place"]: to, style: "magic", option: dream.totems.option } : null;
  }
  return body && dream.forms.includes(body.id) ? { npc: body, style: "melee" } : null;
}

/** The walker that is this player's to stop: there is one for each of them, so everyone takes the one of their own place in line. */
function ownWalker(known, walkers, me, others) {
  if (!walkers.length) known.walkers = null;
  else known.walkers ??= walkers.map(({ index }) => index).sort((a, b) => a - b);
  return known.walkers?.[others.filter(({ index }) => index < me.index).length % known.walkers.length] ?? null;
}

/** Where the totems stand that have not been seen charged since her shield fell. */
function uncharged({ totems, weak }, known, { by, body, npcs }) {
  if (!weak.includes(body?.id)) {
    if (body) known.charged = new Set();
    return [];
  }
  for (const npc of npcs) if (totems.charged.includes(npc.id)) (known.charged ??= new Set()).add(key(npc.x, npc.y));
  return totems.tiles.map(({ x, y }) => ({ x: x + by.x, y: y + by.y, size: totems.size })).filter(({ x, y }) => !known.charged?.has(key(x, y)));
}

/** Which quarters of the floor the flowers leave good, `(x, y) => boolean`, or null with none about: between two lines of white ones. */
function flowerbed({ cross, safe, bad }, by, locs) {
  const at = { x: cross.x + by.x, y: cross.y + by.y };
  const arms = {};
  for (const loc of locs) {
    const white = safe.includes(loc.id);
    if ((!white && !bad.includes(loc.id)) || (loc.x === at.x && loc.y === at.y)) continue;
    const arm = loc.x === at.x ? (loc.y > at.y ? "n" : "s") : loc.x > at.x ? "e" : "w";
    arms[arm] = white;
  }
  if (Object.keys(arms).length < 4) return null;
  return (x, y) => x !== at.x && y !== at.y && arms[y > at.y ? "n" : "s"] && arms[x > at.x ? "e" : "w"];
}

/** The strip she is about to cross, from where she has just appeared, or null. */
function laneFrom({ lanes }, by, body) {
  for (const [a, b] of lanes) {
    if (![a, b].some(([x, y]) => body.x === x + by.x && body.y === y + by.y)) continue;
    return { minX: Math.min(a[0], b[0]) + by.x, maxX: Math.max(a[0], b[0]) + by.x + body.size - 1, minY: Math.min(a[1], b[1]) + by.y, maxY: Math.max(a[1], b[1]) + by.y + body.size - 1 };
  }
  return null;
}

/** Notes what she starts, each once and after the player's reaction. */
function watch(dream, known, { tick, by, body, graphics }, skill, random) {
  const delay = () => skill.reactionTicks[0] + Math.floor(random() * (skill.reactionTicks[1] - skill.reactionTicks[0] + 1));
  const missed = () => random() * 100 < skill.mistakePercent;
  const style = body && dream.blows[body.animation];
  if (style && body.animationTick !== known.sawBlow) {
    known.sawBlow = body.animationTick;
    if (!missed()) known.next = { style, at: body.animationTick, from: tick + delay() };
  }
  if (known.next && tick >= known.next.from) {
    known.blow = known.next;
    known.next = null;
  }
  if (body?.animation === dream.surge.appears && body.animationTick !== known.sawSurge) {
    known.sawSurge = body.animationTick;
    const lane = laneFrom(dream.surge, by, body);
    if (lane) known.surge = { lane, at: body.animationTick + dream.surge.lands, from: tick + delay() };
  }
  const opened = graphics.filter(({ id }) => id === dream.rifts.graphic);
  const last = Math.max(-Infinity, ...opened.map((entry) => entry.tick));
  if (last > (known.sawRifts ?? -Infinity)) {
    known.sawRifts = last;
    known.rifts = { tiles: new Set(opened.filter((entry) => entry.tick === last).map(({ x, y }) => key(x, y))), at: last + dream.rifts.lands, from: tick + delay() };
  }
}

/** What being on a tile so many ticks from now costs. */
function costs(known, { tick, body, bed, spores }) {
  const due = (event, ahead) => event && tick >= event.from && [event.at - 1, event.at].includes(tick + ahead);
  return (ahead, x, y) => {
    let cost = 0;
    const under = body && Cues.distanceTo({ x, y }, body, body.size).tiles === 0;
    if (under) cost += UNDER_COST;
    if (due(known.rifts, ahead) && (under || known.rifts.tiles.has(key(x, y)))) cost += RIFT_COST;
    if (due(known.surge, ahead) && inside(known.surge.lane, x, y)) cost += SURGE_COST;
    if (bed && !bed(x, y)) cost += FLIES_COST;
    if (spores.some((spore) => Math.max(Math.abs(spore.x - x), Math.abs(spore.y - y)) <= 1)) cost += DROWSY_COST;
    return cost;
  };
}

/** Plays one tick in her dream. `fight` is Fight.BotScripts, whose way of praying, looting and leaving this shares. */
function turn(ctx, onMap, skill, fight, random = Math.random) {
  const { sdk, state, params, log } = ctx;
  const placed = fight.placed(sdk, onMap);
  const { dream } = placed;
  const { read, write, queries } = sdk.client;
  const { visit } = state;
  const tick = read.tick();
  const me = read.getPlayer();
  if (me.hitpoints <= 0) return;
  const by = { x: placed.centre.x - onMap.centre.x, y: placed.centre.y - onMap.centre.y };
  const npcs = read.getNearbyNpcs({ radius: SIGHT });
  const locs = read.getNearbyLocs({ radius: SIGHT });
  const alive = (ids) => npcs.filter((npc) => ids.includes(npc.id) && npc.hitpoints > 0);
  const body = npcs.find((npc) => npc.name === placed.npc && npc.size > dream.totems.size) ?? null;
  const known = listen(dream, visit.dream ??= {}, read.getChat({ types: ["game"], limit: CHAT_LINES }));
  watch(dream, known, { tick, by, body, graphics: read.getGraphics() }, skill, random);

  const awake = !!body && dream.forms.includes(body.id);
  if (awake) visit.wounded = true;
  if (visit.wounded && [dream.dying, dream.dead.id].includes(body?.id)) {
    visit.wounded = false;
    visit.killedAt = tick;
    visit.lootTries.clear();
    Object.assign(known, { cursed: false, infected: false, blow: null, rifts: null, surge: null });
    state.kills += 1;
    log(`Kill ${state.kills}: ${placed.name}`);
  }
  const fighting = visit.wounded;
  const dead = body?.id === dream.dead.id;
  // What she leaves comes as her death ends.
  if (body?.id === dream.dying) visit.killedAt = tick;

  const husks = alive(Object.keys(dream.husks).map(Number)).filter((npc) => npc.distance <= 1);
  const parasites = alive(dream.parasite.npcs);
  const walkers = alive(dream.walkers);
  const totems = alive(dream.totems.ready);
  const unseen = uncharged(dream, known, { by, body, npcs });
  const mine = ownWalker(known, walkers, me, read.getNearbyPlayers({ radius: SIGHT }));
  const { style: own } = queries.attackReach(read.self());
  fight.pray(sdk, state, { style: fighting ? prayerFor(dream, known, { tick, husks, parasites }) : null, fighting: fighting && body?.id !== dream.blast }, own, skill);

  // Each walker that gets to her adds to her blast.
  const safe = body?.id === dream.blast ? me.maxHitpoints : placed.safeHitpoints;
  const hurt = me.hitpoints <= Math.min(me.maxHitpoints * 0.75, Math.max(safe, me.maxHitpoints * skill.eatAtRatio));
  if (hurt) Supplies.eat(sdk);
  if (fighting) {
    const cured = known.infected && Supplies.weakenParasite(sdk);
    if (!cured) Supplies.sustain(sdk, own === "magic" ? "melee" : own, false, hurt && me.hitpoints <= me.maxHitpoints * DIRE_RATIO);
    Supplies.keepRunning(sdk);
  }

  const resting = !fighting;
  const looting = resting && dead && !visit.leaving && fight.loot(sdk, placed, visit, me, params.lootValue, tick);
  const why = visit.leaving ?? fight.reasonToLeave({
    fighting, looting: looting || (resting && tick - visit.killedAt < fight.LOOT_LANDS_TICKS), hurt,
    food: Supplies.foodCount(sdk), minFood: params.minFood, enoughKills: params.kills > 0 && state.kills >= params.kills,
    killed: params.party > 1 && visit.killedAt > -Infinity,
  });
  if (why && (fighting || dead || visit.leaving)) {
    if (!visit.leaving) log(`Leaving: ${why}`);
    visit.leaving = why;
    fight.clickExit(sdk, { ...placed, exit: { ...placed.exit, option: fighting ? dream.flees : placed.exit.option } }, visit, me, tick);
    return;
  }
  if (looting) return;
  if (dead && tick - visit.killedAt >= fight.LOOT_LANDS_TICKS) {
    if (Supplies.dressFor(sdk, "melee")) return;
    if (read.getDialog()) write.continueDialog();
    else if (fight.clickDue(visit, "again", tick, fight.STYLE_TICKS)) write.interactNpc(body.index, dream.dead.option);
    return;
  }
  if (read.getDialog() && resting) write.continueDialog();

  const target = fighting ? targetOf(dream, { body, husks, parasites, walkers, totems, unseen, own, me, mine }) : null;
  // The staff is out from the first totem to the last walker.
  const wields = target?.style ?? (body?.id === dream.blast ? "magic" : "melee");
  if (wields !== own && Supplies.dressFor(sdk, wields)) known.struck = null;
  else if (own === "melee" && skill.picksStyle && fight.clickDue(visit, "style", tick, fight.STYLE_TICKS)) Supplies.pickStyle(sdk, dream.forms[0]);
  const { distance: reach = 1 } = queries.attackReach(read.self());
  const strike = () => { if (fight.attackDue(sdk, visit, me, target.npc, tick, target.option)) write.interactNpc(target.npc.index, target.option ?? "Attack"); };
  if (husks.length) {
    strike();
    return;
  }
  const bed = flowerbed(dream.flowers, by, locs);
  const spores = locs.filter(({ id }) => dream.spores.includes(id));
  const prey = target ? { size: 1, ...(target.npc ?? target.place) } : null;
  const step = plan({ arena: placed.lair }, prey ?? { ...me, size: 1 }, me, {
    waits: queries.attackDelay(read.self()), every: SWING_TICKS, worth: SWING_WORTH,
    cost: costs(known, { tick, body: body && { ...body, size: body.size }, bed, spores }),
    blocked: (x, y) => queries.tileBlocked(read.self(), { x, y, z: me.z }),
    hits: (x, y) => !!target?.npc && Cues.inReach({ x, y }, prey, prey.size, reach),
    far: (x, y) => (prey ? Math.max(0, Cues.distanceTo({ x, y }, prey, prey.size).tiles - reach) : 0),
  });
  if (!step) return;
  if (step.attack) strike();
  else if (step.x !== me.x || step.y !== me.y) write.walk(step.x, step.y, true);
  else if (target?.npc && Cues.inReach(me, prey, prey.size, reach)) strike();
}

module.exports = { turn, listen, prayerFor, targetOf, ownWalker, uncharged, flowerbed, laneFrom, watch, costs };
