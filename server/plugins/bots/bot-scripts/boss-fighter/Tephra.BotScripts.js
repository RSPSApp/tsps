"use strict";

// One tick against a boss that no weapon hurts (`boss.tephra`: Zalcano). Ore from the rock that glows is refined, imbued and
// thrown at her until her armour is gone; then she lies there to be mined, and with her rising what is left of the ore is lost.

const Cues = require("./Cues.BotScripts");
const Supplies = require("./Supplies.BotScripts");

const SIGHT = 32;
const BAG_SLOTS = 28;
/** What a throw does on average, for how much ore is worth fetching, and what is thrown at a golem on its way to her. */
const THROW_DAMAGE = 9;
const GOLEM_THROWS = 2;
/** What it keeps to throw at the golems that come while it works on the next load: each that gets to her gives her a sixth of her armour back. */
const RESERVE = 5;
/** A job that shows no progress for so long is clicked again. */
const IDLE_TICKS = { mine: 12, chip: 9, refine: 3, imbue: 3, throw: 6, walk: 3, take: 4 };
/** How far it goes out of its way to throw from where it hits harder. */
const SYMBOL_TILES = 6;
/** How near what comes down has to be to wait for it. */
const STEP_TILES = 2;
/** Beside her as she rises is where the shockwave reaches. */
const SHOCKWAVE_TILES = 1;

const apart = (a, b) => Math.max(Math.abs(a.x - b.x), Math.abs(a.y - b.y));
const nearest = (me, list) => list.sort((a, b) => apart(me, a) - apart(me, b))[0] ?? null;

/** What to do now: `{ kind, npc | loc | tile }`, or null with nothing to do but wait. `bag` counts the ore in each state. */
function decide(boss, visit, { me, body, golems, locs, dropped, bag, free, players, tick, skill }) {
  const { tephra } = boss;
  if (body?.id === tephra.fallen) return body.hitpoints > 0 ? { kind: "chip", npc: body, option: "Mine" } : null;
  if (!body || body.hitpoints <= 0) return null;
  const { tiles } = Cues.distanceTo(me, body, body.size);
  if (visit.roseAt !== undefined && tick - visit.roseAt <= tephra.shockwaveAfter && tiles <= SHOCKWAVE_TILES) {
    const rock = locs.find((loc) => loc.id === tephra.rock.id);
    if (rock) return { kind: "walk", tile: { x: rock.x + 1, y: rock.y + 1, z: me.z } };
  }
  const work = (kind, { id, size }, option) => {
    const loc = locs.find((entry) => entry.id === id);
    return loc ? { kind, loc: { ...loc, size }, option } : null;
  };
  const golem = bag.imbued > 0 && nearest(me, golems);
  if (golem) return { kind: "throw", npc: golem, option: "Attack" };
  // What a golem leaves is a load by itself.
  const left = nearest(me, dropped);
  if (left && (bag.imbued > 0 || free > 0)) return { kind: "take", item: left };
  // A load is thrown down to what is kept for the golems, and to the last of it when that finishes her armour.
  const keep = body.hitpoints <= RESERVE * THROW_DAMAGE ? 0 : RESERVE;
  if (bag.ore + bag.refined > 0 || bag.imbued <= keep) visit.throwing = false;
  else if (bag.imbued > keep) visit.throwing = true;
  if (visit.throwing) {
    const inRange = (tile) => Cues.distanceTo(tile, body, body.size).tiles <= tephra.range;
    const symbol = skill.picksStyle && nearest(me, locs.filter((loc) => loc.id === tephra.empowers).map((loc) => ({ x: loc.x + 1, y: loc.y + 1, z: me.z })).filter(inRange));
    if (symbol && apart(me, symbol) > 1 && apart(me, symbol) <= SYMBOL_TILES) return { kind: "walk", tile: symbol };
    return { kind: "throw", npc: body, option: "Attack" };
  }
  if (bag.refined > 0 && bag.ore === 0) return work("imbue", tephra.altar, "Imbue");
  // Everyone there fetches a share.
  const enough = Math.max(1, Math.ceil(body.hitpoints / THROW_DAMAGE / players) + GOLEM_THROWS + RESERVE - bag.imbued);
  if (bag.ore > 0 && (free === 0 || bag.ore + bag.refined >= enough || bag.refined > 0)) return work("refine", tephra.furnace, "Refine");
  return work("mine", tephra.rock, "Mine");
}

/**
 * Something comes down on every player, so whoever shares a tile takes it as often as there are players on it: where beside
 * `loc` to work, or null to stay. Of two on one tile the one with the lower index stays; the other keeps to the tile it picked.
 */
function ownTile(sdk, visit, loc, me, others, tick) {
  const { read, queries } = sdk.client;
  const same = (a, b) => a.x === b.x && a.y === b.y;
  const safe = (tile) => Cues.landsOnIn(visit.memory, tile, tick) === null;
  const tiles = [];
  for (let i = 0; i < loc.size; i++) tiles.push({ x: loc.x + i, y: loc.y - 1 }, { x: loc.x + i, y: loc.y + loc.size }, { x: loc.x - 1, y: loc.y + i }, { x: loc.x + loc.size, y: loc.y + i });
  const mine = (tile) => !others.some((other) => same(other, tile) && (other.index < me.index || !same(me, tile)));
  if (tiles.some((tile) => same(tile, me)) && mine(me) && safe(me)) return null;
  const { spot } = visit;
  if (spot?.loc === loc.id && same(spot.at, loc) && mine(spot.tile) && safe(spot.tile)) return spot.tile;
  const free = tiles.filter((tile) => mine(tile) && safe(tile) && !queries.tileBlocked(read.self(), { ...tile, z: me.z })).sort((a, b) => apart(me, a) - apart(me, b));
  // Those who come along together each take another one.
  const before = others.filter((other) => other.index < me.index && apart(other, me) <= 1).length;
  const tile = free[Math.min(before, free.length - 1)] ?? null;
  visit.spot = tile && { loc: loc.id, at: { x: loc.x, y: loc.y }, tile };
  return tile;
}

/** Clicks the job unless it is already at it: another job, thrown off its tile, or no progress for a while. */
function doJob(sdk, visit, act, { me, tick, progress }) {
  const on = act.npc ?? act.loc ?? act.item ?? act.tile;
  const job = `${act.kind} ${act.npc?.index ?? `${on.x},${on.y}`}`;
  if (visit.job !== job || visit.progress !== progress) visit.workedAt = tick;
  const due = visit.job !== job || visit.disturbed || tick - visit.workedAt >= IDLE_TICKS[act.kind];
  Object.assign(visit, { job, progress });
  if (!due) return;
  visit.workedAt = tick;
  visit.disturbed = false;
  const { write, queries, read } = sdk.client;
  if (act.item) write.pickup(act.item.x, act.item.y, act.item.id);
  else if (act.npc) write.interactNpc(act.npc.index, act.option);
  else if (act.loc) write.interactLoc(act.loc.x, act.loc.y, act.loc.id, act.option);
  else {
    const next = Cues.cleanStep(visit.memory, { me, to: act.tile, blocked: (tile) => queries.tileBlocked(read.self(), tile) });
    write.walk(next.x, next.y, true);
    if (next !== act.tile) visit.disturbed = true;
  }
}

/** Plays one tick in the prison. `fight` is Fight.BotScripts, whose way of looting and leaving this shares. */
function turn(ctx, boss, skill, fight, random = Math.random) {
  const { sdk, state, params, log } = ctx;
  const { read, write, queries } = sdk.client;
  const { visit } = state;
  const tick = read.tick();
  const me = read.getPlayer();
  if (me.hitpoints <= 0) return;
  const npcs = read.getNearbyNpcs({ radius: SIGHT });
  const locs = read.getNearbyLocs({ radius: SIGHT });
  const body = npcs.find((npc) => npc.name === boss.npc) ?? null;
  const fallen = body?.id === boss.tephra.fallen;
  if (visit.wasFallen && body && !fallen) visit.roseAt = tick;
  visit.wasFallen = fallen;
  if (fallen && body.hitpoints <= 0 && visit.deadIndex !== body.index) {
    visit.deadIndex = body.index;
    visit.killedAt = tick;
    visit.lootTries.clear();
    state.kills += 1;
    log(`Kill ${state.kills}: ${boss.name}`);
  }
  const blocked = (tile) => queries.tileBlocked(read.self(), tile);
  Cues.remember(visit.memory, boss, {
    tick, myIndex: me.index, projectiles: [], graphics: read.getGraphics(), me, blocked,
    pools: locs.filter((loc) => boss.pools.includes(loc.id)).flatMap((loc) => Cues.bodyTiles(loc, boss.poolTiles)).map((tile) => ({ x: Number(tile.split(",")[0]), y: Number(tile.split(",")[1]) })),
  }, skill, random);

  const hurt = me.hitpoints <= Math.min(me.maxHitpoints * 0.75, Math.max(boss.safeHitpoints, me.maxHitpoints * skill.eatAtRatio));
  if (hurt) Supplies.eat(sdk);
  if (!visit.leaving) Supplies.keepRunning(sdk);
  const step = Cues.dodgeTile(visit.memory, boss, { tick, me, corner: null, reach: 1, blocked });
  if (step) {
    write.walk(step.x, step.y, true);
    visit.disturbed = true;
    return;
  }
  const resting = !body || body.hitpoints <= 0;
  const looting = resting && !visit.leaving && fight.loot(sdk, boss, visit, me, params.lootValue, tick);
  const why = visit.leaving ?? fight.reasonToLeave({
    fighting: !resting && (fallen || body.hitpoints < body.maxHitpoints), looting: looting || (resting && tick - visit.killedAt < fight.LOOT_LANDS_TICKS), hurt,
    food: Supplies.foodCount(sdk), minFood: params.minFood, enoughKills: params.kills > 0 && state.kills >= params.kills,
  });
  if (why) {
    if (!visit.leaving) log(`Leaving: ${why}`);
    visit.leaving = why;
    fight.clickExit(sdk, boss, visit, me, tick);
    return;
  }
  if (looting) return;
  const bag = { ore: read.countInventoryItems(exactly(boss.tephra.ore)), refined: read.countInventoryItems(exactly(boss.tephra.refined)), imbued: read.countInventoryItems(exactly(boss.tephra.imbued)) };
  const dropped = read.getGroundItems({ radius: SIGHT }).filter((item) => item.name === boss.tephra.imbued);
  const golems = npcs.filter((npc) => npc.id === boss.tephra.golem && npc.hitpoints > 0);
  const others = read.getNearbyPlayers({ radius: SIGHT });
  let act = decide(boss, visit, { me, body, golems, locs, dropped, bag, free: BAG_SLOTS - read.getInventory().length, players: others.length + 1, tick, skill });
  // Stepping aside is no use when the next click walks it back under what is still to come down.
  const inReach = act?.kind === "throw" && Cues.distanceTo(me, act.npc, act.npc.size ?? 1).tiles <= boss.tephra.range;
  if (act && !inReach && visit.disturbed && Cues.landsNear(visit.memory, me, tick, STEP_TILES)) return;
  const own = act?.loc && ownTile(sdk, visit, act.loc, me, others, tick);
  if (own) act = { kind: "walk", tile: { ...own, z: me.z } };
  if (act) doJob(sdk, visit, act, { me, tick, progress: `${bag.ore} ${bag.refined} ${bag.imbued} ${fallen ? body.hitpoints : ""} ${act.tile ? `${me.x},${me.y}` : ""}` });
}

const exactly = (name) => new RegExp(`^${name}$`, "i");

module.exports = { turn, decide };
