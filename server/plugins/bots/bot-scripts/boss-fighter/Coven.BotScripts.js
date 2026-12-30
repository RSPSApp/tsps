"use strict";

// One tick against a boss that fights with four mages at her back (`boss.coven`: Nex). What she is about to do she says aloud; the
// answer to most of it is where the player stands: far enough that her smoke drags nobody and a sacrifice finds nobody, beside the
// aisles she charges down and a step away from everyone else. Each phase ends with the mage she calls.

const Cues = require("./Cues.BotScripts");
const Supplies = require("./Supplies.BotScripts");

const SIGHT = 32;
/** Lines read back for the last thing she said: a phase can last minutes, but each is remembered once seen. */
const CHAT_LINES = 40;
/** A tile a player settled on is left only for a reason: between two clicks on the same one. */
const WALK_AGAIN_TICKS = 4;
/** How far from the middle of the lair a tile to stand on is looked for. */
const LAIR_TILES = 16;
/** Her last blast reaches this far from her as she dies. */
const WRATH_TILES = 3;
/** Under this share of its hitpoints it takes a bite and a brew at once. */
const DIRE_RATIO = 0.4;
/** Food it keeps for when it takes a bite and a brew at once. */
const KEPT_FOOD = 3;
/** Bites and doses it needs on the way out, with her still shooting at it. */
const WAY_OUT_DOSES = 4;

const apart = (a, b) => Math.max(Math.abs(a.x - b.x), Math.abs(a.y - b.y));
const inside = (zone, { x, y }) => x >= zone.minX && x <= zone.maxX && y >= zone.minY && y <= zone.maxY;

/** What she has said so far: the phase she is in, the mage she called in it and since when she kneels. */
function listen(coven, heard, lines) {
  for (const line of lines) {
    if (line.serial <= (heard.serial ?? -1)) continue;
    heard.serial = line.serial;
    const phase = coven.phases.findIndex(({ says }) => line.text.includes(says));
    if (phase >= 0) Object.assign(heard, { phase, since: line.tick, called: null, done: null });
    else if (line.text.includes(coven.calls.says)) heard.called = line.text;
    else if (line.text.includes(coven.siphon.says)) heard.kneltAt = line.tick;
    else if (line.text.includes(coven.dying.says)) heard.done = line.tick;
  }
  return heard;
}

/** Ticks a projectile counts from the one it is first seen on: it is there by then. */
const FLIGHT_TICKS = 5;
/** Whether her ice prison is on its way to this player: inside it nobody eats, and she goes on shooting. */
const cagedNext = ({ prison }, projectiles, { index }, tick) =>
  projectiles.some(({ id, target, tick: from }) => id === prison.projectile && tick - from < FLIGHT_TICKS && !!target?.player && target.index === index);

/** The style to pray against: her phase's, or a mage's own for the player it is after. */
function styleOf(coven, heard, { mages, myIndex }) {
  if (mages.some((mage) => mage.interactingPlayer && mage.interactingIndex === myIndex)) return coven.calls.style;
  return coven.phases[heard.phase ?? 0].style;
}

/**
 * What to shoot at: the mage she called while it lives, a helper while she kneels (a hit heals her then), or herself; null to hold
 * fire. The lair is wider than a player sees: one that is out of sight is where it always is (`unseen`), and gone to.
 */
function targetOf(coven, heard, { body, home, mages, helpers, tick }) {
  const called = heard.called && coven.calls.mages.find(({ name }) => heard.called.includes(name));
  // Its fall is told by what she says next.
  if (called) return mages.find((mage) => mage.id === called.id) ?? { ...called, size: 1, unseen: true };
  if (heard.kneltAt !== undefined && tick - heard.kneltAt < coven.siphon.over) return helpers[0] ?? null;
  if (!body) return { ...home, unseen: true };
  return coven.forms.includes(body.id) ? body : null;
}

/** The tile of a body nearest to `tile`: where a shot from there goes. */
const nearestOf = (tile, { x, y, size = 1 }) => ({ x: Math.max(x, Math.min(tile.x, x + size - 1)), y: Math.max(y, Math.min(tile.y, y + size - 1)), z: tile.z });

/** What makes a tile good to stand on, from what is given up first to what never is: each list holds, or the next shorter one does. */
const TERMS = Object.freeze({
  // Out of her reach she comes after whoever she wants, and the whole team has to move with her: they stay where she reaches them from the middle.
  home: ({ range }, tile, { home }) => Cues.distanceTo(tile, home, home.size).tiles <= range,
  apart: ({ spread }, tile, { others }) => !others.some((other) => apart(other, tile) < spread),
  aside: ({ lanes }, tile) => !lanes.some((lane) => inside(lane, tile)),
  far: ({ keep }, tile, { body }) => !body || Cues.distanceTo(tile, body, body.size).tiles >= keep,
  reach: (coven, tile, { target, reach, clear }) => !target || (Cues.inReach(tile, target, target.size ?? 1, reach) && clear(tile, nearestOf(tile, target))),
  safe: (coven, tile, { danger }) => !danger.has(`${tile.x},${tile.y}`),
});
const TERM_NAMES = Object.keys(TERMS);

/** How many of the terms a tile gives up: 0 is a perfect one. */
function shortOf(coven, tile, facts) {
  const failed = TERM_NAMES.findLastIndex((name) => !TERMS[name](coven, tile, facts));
  return failed + 1;
}

/** What can wait until the shot that is ready is off: company, or being a little far out. Else two who make room for each other all the time never shoot. */
const CAN_WAIT = TERM_NAMES.indexOf("apart") + 1;
const shootsFirst = (short, { ready, target }) => short <= CAN_WAIT && ready && !!target && !target.unseen;

/** The nearest tile of the lair that gives up the least; null when none is safe. */
function standTile(coven, me, tiles, facts) {
  const near = [...tiles].sort((a, b) => apart(me, a) - apart(me, b) || Math.hypot(a.x - me.x, a.y - me.y) - Math.hypot(b.x - me.x, b.y - me.y));
  let best = null;
  for (const tile of near) {
    const short = shortOf(coven, tile, facts);
    if (short < TERM_NAMES.length && (!best || short < best.short)) best = { tile, short };
    if (best?.short === 0) break;
  }
  return best;
}

/** Every open tile of the lair, once a visit: the walls do not move. */
function openTiles(visit, boss, blocked, z) {
  visit.open ??= (() => {
    const tiles = [];
    for (let dx = -LAIR_TILES; dx <= LAIR_TILES; dx++) for (let dy = -LAIR_TILES; dy <= LAIR_TILES; dy++) {
      const tile = { x: boss.centre.x + dx, y: boss.centre.y + dy, z };
      if (inside(boss.lair, tile) && !blocked(tile)) tiles.push(tile);
    }
    return tiles;
  })();
  return visit.open;
}

/** Away from her last blast. */
function walkOut(sdk, visit, me, tiles, body) {
  const [out] = tiles.filter((tile) => Cues.distanceTo(tile, body, body.size).tiles >= WRATH_TILES).sort((a, b) => apart(me, a) - apart(me, b));
  if (out) sdk.client.write.walk(out.x, out.y, true);
}

/** Plays one tick in her chamber. `fight` is Fight.BotScripts, whose way of praying, looting and leaving this shares. */
function turn(ctx, onMap, skill, fight, random = Math.random) {
  const { sdk, state, params, log } = ctx;
  const boss = fight.placed(sdk, onMap);
  const { coven } = boss;
  const { read, write, queries } = sdk.client;
  const { visit } = state;
  const tick = read.tick();
  const me = read.getPlayer();
  if (me.hitpoints <= 0) return;
  const npcs = read.getNearbyNpcs({ radius: SIGHT });
  const body = npcs.find((npc) => npc.name === boss.npc) ?? null;
  const mages = npcs.filter((npc) => coven.calls.mages.some(({ id }) => id === npc.id));
  const helpers = npcs.filter((npc) => npc.id === coven.siphon.helper && npc.hitpoints > 0).sort((a, b) => a.distance - b.distance);
  const heard = listen(coven, visit.heard ??= {}, read.getChat({ types: ["game"], limit: CHAT_LINES }));
  const dying = body?.id === coven.dying.form || (!!body && body.hitpoints <= 0);
  // Her last line alone is no kill: she has to be down, or gone, too.
  const over = dying || (!!heard.done && !body);
  if (over && visit.wounded) {
    visit.lootTries.clear();
    state.kills += 1;
    log(`Kill ${state.kills}: ${boss.name}`);
  }
  // What she leaves lies there once she is gone.
  if (dying) visit.killedAt = tick;
  if (over) visit.wounded = false;
  else if (body && coven.forms.includes(body.id)) visit.wounded = true;

  const fighting = visit.wounded;
  const home = { x: boss.centre.x - 1, y: boss.centre.y - 1, z: me.z, size: boss.size };
  const { style: own, distance = 1 } = queries.attackReach(read.self());
  fight.pray(sdk, state, { style: fighting ? styleOf(coven, heard, { mages, myIndex: me.index }) : null, fighting }, own, skill);

  // In the phase of her ice prison it stays above the most that can hit for: nobody eats in there.
  // One she cast before the next phase began still closes.
  const prisons = heard.phase === coven.prison.phase || (heard.phase === coven.prison.phase + 1 && tick - heard.since <= coven.prison.lasts * 2);
  const least = fighting && prisons ? coven.prison.maxHit : boss.safeHitpoints;
  const hurt = me.hitpoints <= Math.min(me.maxHitpoints * 0.76, Math.max(least, me.maxHitpoints * skill.eatAtRatio));
  // Before it closes round this player they fill up, over their most if a brew does that.
  const filling = fighting && me.hitpoints <= me.maxHitpoints && cagedNext(coven, read.getProjectiles(), me, tick);
  if (filling) Supplies.sustain(sdk, own, true, true);
  else if (fighting) {
    // A brew takes a drunk boost away: while one lasts it eats what it has, and brews without.
    const solid = hurt && Supplies.boosted(sdk, own) && Supplies.foodCount(sdk) > KEPT_FOOD;
    const dire = hurt && (me.hitpoints <= me.maxHitpoints * DIRE_RATIO || Supplies.brewsLeft(sdk) === 0);
    if (!Supplies.curePoison(sdk)) Supplies.sustain(sdk, own, hurt && (dire || !solid), dire || solid);
    Supplies.keepRunning(sdk);
    if (skill.picksStyle && fight.clickDue(visit, "style", tick, fight.STYLE_TICKS)) Supplies.pickStyle(sdk, coven.forms[0]);
  } else if (hurt) Supplies.eat(sdk);

  const resting = !fighting && !dying;
  const looting = resting && !visit.leaving && fight.loot(sdk, boss, visit, me, params.lootValue, tick);
  const nearly = fighting && !!body && body.hitpoints <= body.maxHitpoints * 0.03;
  const spent = fighting && !nearly && Supplies.foodCount(sdk) + Supplies.brewDoses(sdk) <= WAY_OUT_DOSES;
  const why = visit.leaving ?? (spent ? "out of food" : null) ?? fight.reasonToLeave({
    fighting: fighting || dying, looting: looting || (resting && tick - visit.killedAt < fight.LOOT_LANDS_TICKS), hurt,
    food: Supplies.foodCount(sdk) + Supplies.brewsLeft(sdk), minFood: params.minFood, enoughKills: params.kills > 0 && state.kills >= params.kills,
    // A team goes home together, so that the next one starts with all of it.
    killed: params.party > 1 && visit.killedAt > -Infinity,
    nearly,
  });
  if (why) {
    if (!visit.leaving) log(`Leaving: ${why}`);
    visit.leaving = why;
    fight.clickExit(sdk, boss, visit, me, tick);
    return;
  }
  if (looting) return;

  const blocked = (tile) => queries.tileBlocked(read.self(), tile);
  const locs = read.getNearbyLocs({ radius: SIGHT });
  // Seen after the player's reaction delay, each once.
  const seen = visit.seen ??= new Map();
  const danger = new Set(locs.filter((loc) => coven.erupts.includes(loc.id)).filter((loc) => {
    const key = `${loc.x},${loc.y}@${loc.id}`;
    if (!seen.has(key) || tick - seen.get(key).last > 1) seen.set(key, { from: tick + skill.reactionTicks[0] + Math.floor(random() * (skill.reactionTicks[1] - skill.reactionTicks[0] + 1)) });
    seen.get(key).last = tick;
    return tick >= seen.get(key).from;
  }).map(({ x, y }) => `${x},${y}`));
  const target = fighting ? targetOf(coven, heard, { body, home, mages, helpers, tick }) : null;
  const others = read.getNearbyPlayers({ radius: SIGHT });
  // Of two that stand too close the one with the lower index stays.
  const older = others.filter((other) => other.index < me.index);
  const facts = {
    body: dying ? null : body ?? home, home, target, reach: Math.min(distance, coven.range), danger,
    clear: (from, to) => queries.projectileClear(read.self(), from, to),
  };
  if (dying) {
    if (Cues.distanceTo(me, body, body.size).tiles < WRATH_TILES) walkOut(sdk, visit, me, openTiles(visit, boss, blocked, me.z), body);
    return;
  }
  const short = shortOf(coven, me, { ...facts, others: older });
  if (short > 0 && !shootsFirst(short, { ready: queries.attackDelay(read.self()) === 0, target })) {
    const { stand } = visit;
    const kept = stand && shortOf(coven, stand, { ...facts, others: older });
    const to = stand && kept < short && kept <= visit.gaveUp ? { tile: stand, short: kept } : standTile(coven, me, openTiles(visit, boss, blocked, me.z), { ...facts, others });
    if (to && to.short < short) {
      const again = visit.stand === to.tile;
      Object.assign(visit, { stand: to.tile, gaveUp: to.short });
      if (!again || fight.clickDue(visit, "stand", tick, WALK_AGAIN_TICKS)) write.walk(to.tile.x, to.tile.y, true);
      return;
    }
  }
  if (!target) {
    // A click on its own tile stops the shots: each would heal her.
    if (me.targetIndex === body?.index && fighting) write.walk(me.x, me.y, true);
    return;
  }
  if (!target.unseen && fight.attackDue(sdk, visit, me, target, tick)) write.interactNpc(target.index, "Attack");
}

module.exports = { turn, listen, cagedNext, styleOf, targetOf, shortOf, standTile, shootsFirst };
