"use strict";

// The Fortis Colosseum: wave after wave of several enemies at once, each with a modifier of the player's choosing, and Sol Heredit in the
// last (SolHeredit.BotScripts). It keeps each enemy's turn, prays against what comes next tick, and stands where the look-ahead
// (Stand.BotScripts) says the least gets past one prayer.

const Stand = require("./Stand.BotScripts");
const Supplies = require("./Supplies.BotScripts");
const Sol = require("./SolHeredit.BotScripts");

const SIGHT = 40;
const CHILD_BITS = 16;
const CLICK_TICKS = 3;
/** Who to shoot first: what is quickly gone, then what the look-ahead can least hide from. */
const ORDER = { seer: 1, archer: 2, berserker: 2, shaman: 3, shockwave: 4, jaguar: 5, manticore: 6, javelin: 7, minotaur: 0 };
/** What a Minotaur or a totem heals comes after everything else. */
const HEALED_LAST = 10;
/**
 * Which modifier to take, the one that costs a player who fights from afar the least first; `name` or `name tier`, a tier not listed
 * after its last listed one.
 */
const MODIFIER_ORDER = [
  "volatility", "myopia", "blasphemy", "relentless", "frailty", "volatility 2", "blasphemy 2", "myopia 2", "reentry", "dynamic-duo", "frailty 2", "relentless 2",
  "volatility 3", "blasphemy 3", "reentry 2", "red-flag", "doom", "mantimayhem", "quartet", "reentry 3", "totemic", "frailty 3", "relentless 3", "myopia 3", "bees", "solarflare",
  "mantimayhem 2", "doom 2", "mantimayhem 3", "solarflare 2", "bees 2", "solarflare 3", "bees 3", "doom 3",
];
/** What a tick on molten sand and a javelin out of the sky take on average. */
const SAND_COST = 12;
const SKY_COST = 40;
/** The same for one that blows up as it dies, for as long as it lies there. */
const BLAST_COST = 25;
const DYING_TICKS = 5;
/** A swarm or an orb where it may have drifted to: a tile in so many ticks. */
const DRIFT_COST = 12;
const DRIFT_TICKS = 6;
const DRIFT_STEP_TICKS = 2;
/** Between waves it drinks from this much of its prayer and its hitpoints. */
const REST_PRAYER_RATIO = 0.7;
const REST_HITPOINTS_RATIO = 0.75;
/** It never waits longer than this to eat, however well it plays. */
const MEND_RATIO = 0.8;
const DIRE_RATIO = 0.5;
/** What a shot is worth in hitpoints, and how much of the hardest a hit of theirs takes on average. */
const SHOT_WORTH = 5;
const HIT_SHARE = 0.5;
const EVERY = 5;
const SHOT = 30;
/** Without a shot for this long it grows impatient: each tick more a shot is worth this much more, and it looks for a place this much further off. */
const PATIENCE_TICKS = 12;
const IMPATIENCE = 0.5;
const FURTHER_TILES = 12;

const component = (group, child) => (group << CHILD_BITS) | child;
const apart = (a, b) => Math.max(Math.abs(a.x - b.x), Math.abs(a.y - b.y));
const tileKey = (x, y) => `${x},${y}`;

/** The tier of a modifier the player has taken, as its varbit shows it. */
function tierOf(sdk, { offer }, name) {
  const { varbit } = Object.values(offer.modifiers).find((one) => one.name === name);
  return varbit ? sdk.client.read.getVarbit(varbit) : 0;
}

/** How far down the list a modifier is, taken once more. */
function rankOf(name, tier) {
  for (let known = tier; known > 1; known--) {
    const at = MODIFIER_ORDER.indexOf(`${name} ${known}`);
    if (at >= 0) return at;
  }
  const at = MODIFIER_ORDER.indexOf(name);
  return at < 0 ? MODIFIER_ORDER.length : at;
}

/** The choice (0 to 2) of the modifiers offered. */
function chooseModifier(offered, taken) {
  const ranks = offered.map((name) => rankOf(name, taken(name) + 1));
  return ranks.indexOf(Math.min(...ranks));
}

/** Answers the screen between waves; true while it is up. */
function answerOffer({ sdk, log }, facts, visit, tick, fight) {
  const { offer } = facts;
  const { read, write } = sdk.client;
  if (!read.isInterfaceOpen(offer.interface)) return false;
  const offered = offer.varps.map((varp) => offer.modifiers[read.getVarp(varp)]);
  const choice = chooseModifier(offered.map(({ name }) => name), (name) => tierOf(sdk, facts, name));
  if (!fight.clickDue(visit, "offer", tick)) return true;
  write.clickComponent(component(offer.interface, offer.choices[choice]));
  write.clickComponent(component(offer.interface, offer.confirm));
  log(`Took ${offered[choice].name}`);
  return true;
}

/** What it knows of one enemy's turns, from what it saw it do. */
function recordOf(visit, npc, tick) {
  visit.foes ??= new Map();
  if (!visit.foes.has(npc.index) || visit.foes.get(npc.index).id !== npc.id) visit.foes.set(npc.index, { id: npc.id, since: tick, due: null, thrown: 0, orbs: [], spottedAt: null });
  return visit.foes.get(npc.index);
}

/** The ticks until an enemy's next turn: from its last blow, or its first after it came; one that was still moving on its turn has missed it. */
function turnOf(record, npc, monster, tick) {
  record.due ??= record.since + monster.first;
  const moved = record.at && (record.at.x !== npc.x || record.at.y !== npc.y);
  if (monster.blows?.includes(npc.animation) && npc.animationTick >= tick - 1 && record.blowAt !== npc.animationTick) {
    record.blowAt = npc.animationTick;
    record.due = npc.animationTick + monster.every;
  } else if (monster.skips && record.due <= tick && moved) record.due += monster.every;
  record.rests = record.at && !moved;
  record.at = { x: npc.x, y: npc.y };
  return Math.max(0, record.due - (tick + 1));
}

/** A Manticore's turn, the orbs it will throw in their order, and those of a volley under way that are still to come. */
function volleyOf(record, npc, monster, tick, sees, others) {
  const { volley, every, first } = monster;
  if (npc.animation === volley.charges && record.chargedAt !== npc.animationTick) Object.assign(record, { chargedAt: npc.animationTick, orbs: [] });
  if (npc.animation === volley.throws && record.threwAt !== npc.animationTick) Object.assign(record, { threwAt: npc.animationTick, last: record.orbs });
  for (const { id, slot, tick: seen } of npc.graphics) if (volley.orbs[id] && seen >= (record.chargedAt ?? Infinity) && slot > 0) record.orbs[slot - 1] = volley.orbs[id];
  const known = (orbs) => [orbs[0] ?? "magic", orbs[1] ?? (orbs[0] === "ranged" ? "magic" : "ranged"), orbs[2] ?? "melee"];
  const under = record.threwAt !== undefined ? known(record.last).slice(tick - record.threwAt + 1) : [];
  if (record.chargedAt === undefined) {
    if (sees && tick + 1 >= record.since + first) record.spottedAt ??= tick;
    const waits = record.spottedAt === null ? Math.max(0, record.since + first - (tick + 1)) : Math.max(0, record.spottedAt + every - (tick + 1));
    return { waits, spots: record.spottedAt === null, orbs: known([]), volley: under };
  }
  let at = Math.max(tick + 1, record.chargedAt + volley.after, (record.threwAt ?? -Infinity) + every);
  // Two of them keep half a round between their volleys.
  for (const other of others) if (other.threwAt !== undefined) at += (((other.threwAt + volley.apart - at) % every) + every) % every;
  return { waits: at - (tick + 1), spots: false, orbs: known(record.orbs), volley: under };
}

/** The enemies in sight as the look-ahead takes them. */
function foesOf(sdk, visit, facts, me, map, tick) {
  const { monsters } = facts;
  const alive = sdk.client.read.getNearbyNpcs({ radius: SIGHT }).filter((npc) => npc.hitpoints > 0);
  const seen = alive.filter((npc) => monsters[npc.id]);
  // A totem looks at the one it heals.
  const tended = new Set(alive.filter((npc) => npc.id === facts.totem && !npc.interactingPlayer).map((npc) => npc.interactingIndex));
  const manticores = seen.filter((npc) => monsters[npc.id].volley).map((npc) => npc.index);
  // Mantimayhem has a Manticore throw two of each orb.
  const doubled = tierOf(sdk, facts, "mantimayhem") > 0;
  const healers = seen.filter((npc) => monsters[npc.id].heals);
  const healed = (npc) => tended.has(npc.index) || healers.some((healer) => healer !== npc && apart(healer, npc) <= monsters[healer.id].heals);
  return seen.map((npc) => {
    const monster = monsters[npc.id];
    const record = recordOf(visit, npc, tick);
    const body = { x: npc.x, y: npc.y, size: npc.size ?? 1, uses: monster.uses, range: monster.range, every: monster.every, hits: monster.hits * (monster.volley && doubled ? 2 : 1) };
    const turn = monster.volley
      ? volleyOf(record, npc, monster, tick, Stand.strikes(map, body, me.x, me.y), manticores.filter((index) => index !== npc.index).map((index) => visit.foes.get(index)).filter(Boolean))
      : { waits: turnOf(record, npc, monster, tick) };
    const { runs, skips, ghost } = monster;
    // Of two alike the second takes another side of the player: the one it is seen to keep to.
    if (monster.side && record.rests && apart(npc, me) === 1 && (npc.x === me.x || npc.y === me.y)) record.side = [npc.x - me.x, npc.y - me.y];
    const side = record.side ?? monster.side;
    return { npc, body: { ...body, ...turn, side, runs, skips, ghost, healed: healed(npc), order: ORDER[monster.kind] + (healed(npc) ? HEALED_LAST : 0), hitpoints: npc.hitpoints } };
  });
}

/** The totems that heal them: gone with a single hit, and before anything else. */
const totemsOf = (sdk, id) => sdk.client.read.getNearbyNpcs({ radius: SIGHT }).filter((npc) => npc.id === id && npc.hitpoints > 0)
  .map((npc) => ({ npc, body: { x: npc.x, y: npc.y, size: 1, still: true, ghost: true, order: -1, hitpoints: 1 } }));

/** Where the javelins thrown up come down, and when. */
function skyOf(visit, monsters, npcs, me, tick) {
  visit.sky ??= [];
  for (const npc of npcs) {
    const sky = monsters[npc.id]?.sky;
    if (sky && npc.animation === sky.animation && !visit.sky.some(({ from, thrownAt }) => from === npc.index && thrownAt === npc.animationTick)) visit.sky.push({ from: npc.index, thrownAt: npc.animationTick, aimsAt: npc.animationTick + sky.aims, at: npc.animationTick + sky.lands });
  }
  for (const one of visit.sky) if (one.aimsAt === tick) one.tile = { x: me.x, y: me.y };
  visit.sky = visit.sky.filter(({ at }) => at >= tick);
  return visit.sky;
}

/** What it costs to be where a thing that drifts about may have come to. */
function driftAt(drifting, x, y, ahead) {
  const near = Math.ceil(ahead / DRIFT_STEP_TICKS);
  return ahead <= DRIFT_TICKS && drifting.some((npc) => Stand.gap({ x: npc.x, y: npc.y, size: npc.size ?? 1 }, x, y) <= near) ? DRIFT_COST : 0;
}

/** What being on a tile so many ticks from now costs. */
function badAt(sdk, facts, sky, tick) {
  const { sand } = facts;
  // How far past itself a dying enemy blows up, with Volatility on.
  const reach = Math.min(facts.volatile.furthest, tierOf(sdk, facts, "volatility"));
  const dying = reach ? sdk.client.read.getNearbyNpcs({ radius: SIGHT }).filter((npc) => facts.monsters[npc.id] && npc.hitpoints <= 0) : [];
  const pools = new Set(sdk.client.read.getNearbyLocs({ radius: SIGHT }).filter(({ id }) => sand.includes(id)).map(({ x, y }) => tileKey(x, y)));
  // What drifts about burns or stings whoever it reaches.
  const drifting = sdk.client.read.getNearbyNpcs({ radius: SIGHT }).filter(({ id }) => facts.drifting.includes(id));
  const melts = tierOf(sdk, facts, "reentry") > 0;
  return (x, y, ahead) => (pools.has(tileKey(x, y)) ? SAND_COST : 0)
    // What is there as the tick begins that it lands on is where the tick before left the player.
    // Molten sand is left there, and to the west of it.
    + (melts && sky.some(({ tile, at }) => tile && tick + ahead >= at - 1 && (x === tile.x || x === tile.x - 1) && (y === tile.y || y === tile.y - 1)) ? SAND_COST : 0)
    + (sky.some(({ tile, at }) => tile && tile.x === x && tile.y === y && at - 1 === tick + ahead) ? SKY_COST : 0)
    + (ahead <= DYING_TICKS ? dying.filter((npc) => Stand.gap({ x: npc.x, y: npc.y, size: npc.size ?? 1 }, x, y) <= reach).length * BLAST_COST : 0)
    + driftAt(drifting, x, y, ahead);
}

/** He is beaten: counts it, sends what is in the chest to the bank and has Minimus let the player out. */
function finish({ sdk, state, params, log }, boss, visit, tick, fight) {
  const { read, write } = sdk.client;
  const { chest, minimus } = boss.colosseum;
  if (!visit.leaving) {
    state.kills += 1;
    visit.killedAt = tick;
    visit.leaving = params.kills > 0 && state.kills >= params.kills ? fight.DONE : fight.KILLED;
    log(`Kill ${state.kills}: ${boss.name}`);
  }
  if (read.isInterfaceOpen(chest.interface)) {
    if (!visit.emptied) write.clickComponent(component(chest.interface, chest.bankAll));
    else write.closeModal();
    visit.emptied = true;
    return;
  }
  const box = !visit.emptied && read.getNearbyLocs({ radius: SIGHT }).find(({ id }) => id === chest.object);
  if (box) {
    if (fight.clickDue(visit, "chest", tick)) write.interactLoc(box.x, box.y, box.id, chest.option);
    return;
  }
  const host = visit.emptied && read.getNearbyNpcs({ radius: SIGHT }).find(({ id }) => id === minimus.npc);
  if (host && fight.clickDue(visit, "leave", tick)) write.interactNpc(host.index, minimus.leave);
}

/** Between two waves: drinks for what the last one took, then asks for the next. */
function between(ctx, { minimus }, visit, me, tick, fight) {
  const { sdk } = ctx;
  const { read, write } = sdk.client;
  if (Supplies.dressFor(sdk, "ranged") || Supplies.restorePrayer(sdk, REST_PRAYER_RATIO)) return;
  if (me.hitpoints < me.maxHitpoints * REST_HITPOINTS_RATIO && (Supplies.eat(sdk) || Supplies.brew(sdk))) return;
  const host = read.getNearbyNpcs({ radius: SIGHT }).find(({ id }) => id === minimus.npc);
  if (host && fight.clickDue(visit, "start", tick, CLICK_TICKS)) write.interactNpc(host.index, minimus.start);
}

/** The arena's map, which stays as it is for a visit. */
function mapHere(sdk, visit, { z }) {
  const { read, queries } = sdk.client;
  visit.map ??= Stand.mapOf({ blocked: (tile) => queries.tileBlocked(read.self(), { ...tile, z }), clear: (from, to) => queries.projectileClear(read.self(), { ...from, z }, { ...to, z }) });
  return visit.map;
}

/** Whether it heals: one burst takes more here than elsewhere. */
const hurtOf = (boss, skill, me) => me.hitpoints <= Math.min(me.maxHitpoints * MEND_RATIO, Math.max(boss.safeHitpoints, me.maxHitpoints * skill.eatAtRatio));

/** Whether a brew alone would leave it to the next burst. */
const direOf = (me) => me.hitpoints <= me.maxHitpoints * DIRE_RATIO;

/** One tick of a wave. */
function wave(ctx, boss, skill, fight, me, tick) {
  const { sdk, state } = ctx;
  const facts = boss.colosseum;
  const { read, write, queries } = sdk.client;
  const { visit } = state;
  mapHere(sdk, visit, me);
  const foes = [...foesOf(sdk, visit, facts, me, visit.map, tick), ...totemsOf(sdk, facts.totem)];
  const bodies = foes.map(({ body }) => body);
  const { style: own, distance: full } = queries.attackReach(read.self());
  const distance = Math.max(1, full - facts.myopia[tierOf(sdk, facts, "myopia")]);
  const { style } = Stand.nextBlow(visit.map, bodies, me);
  Supplies.sustain(sdk, own, hurtOf(boss, skill, me), direOf(me));
  if (fight.clickDue(visit, "style", tick, fight.STYLE_TICKS)) Supplies.pickStyle(sdk, foes[0].npc.id);
  if (fight.clickDue(visit, "vial", tick)) Supplies.dropVial(sdk);
  const sky = skyOf(visit, facts.monsters, foes.map(({ npc }) => npc), me, tick);
  const loads = queries.attackDelay(read.self());
  // A shot at one who is healed again gets it nowhere.
  if (loads > 0 && !visit.healed) visit.shotAt = tick;
  const idle = Math.max(0, tick - (visit.shotAt ?? tick) - PATIENCE_TICKS);
  visit.shotAt ??= tick;
  const held = visit.stand && (visit.stand.x !== me.x || visit.stand.y !== me.y) ? visit.stand : null;
  visit.stand = Stand.choose(visit.map, me, bodies, { reach: distance, waits: loads, every: EVERY, held, bad: badAt(sdk, facts, sky, tick), shot: SHOT,
    worth: SHOT_WORTH + idle * IMPATIENCE, share: HIT_SHARE, within: Stand.WITHIN_TILES + (idle ? FURTHER_TILES : 0) });
  const inShot = foes.filter(({ body }) => {
    const tiles = Stand.gap(body, me.x, me.y);
    return tiles > 0 && tiles <= distance && Stand.strikes(visit.map, { ...body, uses: "ranged", range: distance }, me.x, me.y);
  }).sort((a, b) => a.body.order - b.body.order || a.body.hitpoints - b.body.hitpoints);
  const [target] = inShot;
  // One who flicks has the prayer for its own shots on only as one goes out.
  fight.pray(sdk, state, { style, fighting: !skill.flicks || (loads <= 1 && !!target) }, own, skill);
  if (visit.stand && !(target && loads <= 0)) {
    if (visit.walkedTo?.x !== visit.stand.x || visit.walkedTo?.y !== visit.stand.y || fight.clickDue(visit, "stand", tick, 2)) write.walk(visit.stand.x, visit.stand.y, true);
    visit.walkedTo = visit.stand;
    visit.attackedAt = -Infinity;
    return;
  }
  visit.walkedTo = null;
  if (target) visit.healed = target.body.healed;
  if (target && fight.attackDue(sdk, visit, me, target.npc, tick)) write.interactNpc(target.npc.index, "Attack");
}

/** One tick in the arena. `fight` is what the script does alike against every boss (Fight.BotScripts). */
function turn(ctx, boss, skill, fight) {
  const { sdk, state } = ctx;
  const { read, write } = sdk.client;
  const { visit } = state;
  const tick = read.tick();
  const me = read.getPlayer();
  if (me.hitpoints <= 0) return;
  const facts = boss.colosseum;
  if (answerOffer(ctx, facts, visit, tick, fight)) return;
  const dialog = read.getDialog();
  if (dialog) {
    const yes = dialog.options?.indexOf(facts.minimus.answer) ?? -1;
    if (yes >= 0) write.clickDialog(yes);
    else write.continueDialog();
    return;
  }
  const npcs = read.getNearbyNpcs({ radius: SIGHT });
  const him = npcs.find(({ name, options }) => name === boss.npc && options.includes("Attack"));
  if (him && him.hitpoints <= 0) visit.won = true;
  if (him && !visit.won) {
    const map = mapHere(sdk, visit, me);
    const drifting = npcs.filter(({ id }) => facts.drifting.includes(id));
    Sol.turn(ctx, boss, skill, fight, me, tick, {
      him, map, totem: npcs.find(({ id, hitpoints }) => id === facts.totem && hitpoints > 0),
      others: Stand.nextBlow(map, foesOf(sdk, visit, facts, me, map, tick).map(({ body }) => body), me).style,
      drift: (x, y, ahead) => driftAt(drifting, x, y, ahead), hurt: hurtOf(boss, skill, me), dire: direOf(me),
    });
    return;
  }
  if (npcs.some(({ id, hitpoints }) => facts.monsters[id] && hitpoints > 0)) {
    wave(ctx, boss, skill, fight, me, tick);
    return;
  }
  fight.pray(sdk, state, { style: null, fighting: false }, null, skill);
  visit.stand = null;
  visit.shotAt = null;
  if (visit.won) finish(ctx, boss, visit, tick, fight);
  else between(ctx, facts, visit, me, tick, fight);
}

module.exports = { turn, chooseModifier, turnOf, volleyOf };
