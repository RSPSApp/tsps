"use strict";

// Where the fighter stands: one walk click at a time, as a player clicks the map. Between hits it
// steps (a ranged or magic fighter away from a melee opponent, a melee fighter around one), it wanders
// in its hotspot while it looks for a fight, and it runs away when it has no food left: a teleport, on the
// spot or after a few seconds' run and once it is at level 20 or below, or home on foot.

const Magic = require("./Magic.BotScripts");

const WALK_CLICK_RANGE = 14;
const RETREAT_STEP_TILES = 12;
const RETREAT_TELEPORT_LEVEL = 20;
const RETREAT_RUN_MS = [3000, 5000];
const RETREAT_CAST_RETRY_MS = 3000;
const RETREAT_CAST_TRIES = 3;
const RETREAT_CAST_HOLD_MS = 1200;
const ROAM_RADIUS = 6;
const RETURN_RANGE = 32;
const RETURN_CLICKS = 5;
const between = (min, max) => min + Math.floor(Math.random() * (max - min + 1));
const distance = (a, b) => Math.max(Math.abs(a.x - b.x), Math.abs(a.y - b.y));

/** One walk click toward a tile on its floor (at most 14 tiles along the way); false on another floor. */
function walkToward(sdk, x, y, z) {
  const at = sdk.client.read.location(sdk.client.read.self());
  if (z !== undefined && z !== at.z) return false;
  const far = Math.max(Math.abs(x - at.x), Math.abs(y - at.y));
  const scale = far > WALK_CLICK_RANGE ? WALK_CLICK_RANGE / far : 1;
  sdk.client.write.walk(at.x + Math.round((x - at.x) * scale), at.y + Math.round((y - at.y) * scale));
  return true;
}

function setRun(sdk, on) {
  if (!!sdk.client.read.runToggled(sdk.client.read.self()) !== on) sdk.client.write.setRun(on);
}

function open(sdk, me, tile) {
  return !sdk.client.queries.tileBlocked(me, tile) && !sdk.data.cache.water(tile);
}

/**
 * A step between hits (its profile's combatMoveChance, once per attack): a ranged or magic fighter steps
 * out of a melee opponent's reach, a melee fighter repositions next to its opponent, and anyone standing
 * on its opponent's tile steps off. On PvP ground it never steps onto safe ground. True when it clicked.
 */
function stepBetweenHits(sdk, state, foe, profile) {
  const me = sdk.client.read.self();
  const here = sdk.client.read.location(me);
  const there = sdk.client.read.location(foe);
  if (!here || !there || here.z !== there.z || sdk.client.read.frozen(me)) return false;
  if (sdk.client.read.target(me) !== foe && sdk.client.read.attacker(me) !== foe) return false;
  const delay = sdk.client.queries.attackDelay(me);
  const gap = distance(here, there);
  const reach = sdk.client.queries.attackReach(me);
  const melee = reach.style === "melee";
  const foeReach = sdk.client.queries.attackReach(foe);
  const foeMelee = foeReach.style === "melee";
  let reason;
  if (gap === 0) reason = "step_out";
  else if (melee && delay > 2 && gap <= 2) reason = "reposition";
  else if (!melee && delay > 1 && foeMelee && gap <= 2) reason = "kite";
  else if (!melee && delay > 2 && !foeMelee && gap <= reach.distance) reason = "reposition";
  else return false;
  const cycle = sdk.client.queries.worldCycle();
  if (reason !== "step_out") {
    if (cycle < (state.nextStepCycle ?? 0)) return false;
    const attackCycle = cycle + delay;
    if (state.stepReview === attackCycle) return false;
    state.stepReview = attackCycle;
    if (Math.random() > (profile.combatMoveChance ?? 0)) return false;
  }
  const stride = sdk.client.read.runToggled(me) ? 2 : 1;
  const radius = reason === "step_out" ? 1 : stride;
  const inFoeReach = (tile) => {
    const dx = Math.abs(tile.x - there.x), dy = Math.abs(tile.y - there.y);
    return foeReach.distance === 1 ? dx + dy === 1 : Math.max(dx, dy) <= foeReach.distance;
  };
  const onPvpGround = sdk.client.queries.wildernessTile(here);
  const tiles = [];
  for (let dx = -radius; dx <= radius; dx++) {
    for (let dy = -radius; dy <= radius; dy++) {
      if (!dx && !dy) continue;
      const tile = { x: here.x + dx, y: here.y + dy, z: here.z };
      const d = distance(tile, there);
      const diagonal = tile.x !== there.x && tile.y !== there.y;
      if (!open(sdk, me, tile) || (onPvpGround && !sdk.client.queries.wildernessTile(tile))) continue;
      if (reason === "step_out") {
        if (d !== 1 || (melee && diagonal)) continue;
      } else {
        if (d === 0 || d > (melee ? 2 : reach.distance)) continue;
        if (!melee && foeMelee && (inFoeReach(tile) || d <= 1 || d < gap)) continue;
        if (!melee && !sdk.client.queries.projectileClear(me, tile, there)) continue;
      }
      tiles.push(tile);
    }
  }
  if (!tiles.length) return false;
  const tile = tiles[Math.floor(Math.random() * tiles.length)];
  sdk.client.write.walk(tile.x, tile.y);
  state.nextStepCycle = cycle + between(6, 10);
  return true;
}

/** A walk inside its roaming bounds while it looks for a fight (every 3.5 to 9 seconds); true when it clicked. */
function wander(sdk, state, bounds, nowMs) {
  const me = sdk.client.read.self();
  if (!bounds || nowMs < (state.nextWanderAt ?? 0) || sdk.client.read.moving(me) || sdk.client.read.teleporting(me)) return false;
  state.nextWanderAt = nowMs + between(3500, 9000);
  const here = sdk.client.read.location(me);
  const cx = Math.max(bounds.minX, Math.min(bounds.maxX, here.x));
  const cy = Math.max(bounds.minY, Math.min(bounds.maxY, here.y));
  const others = sdk.client.read.nearbyPlayers(me).map((handle) => sdk.client.read.location(handle));
  for (let attempt = 0; attempt < 24; attempt++) {
    const tile = {
      x: between(Math.max(bounds.minX, cx - ROAM_RADIUS), Math.min(bounds.maxX, cx + ROAM_RADIUS)),
      y: between(Math.max(bounds.minY, cy - ROAM_RADIUS), Math.min(bounds.maxY, cy + ROAM_RADIUS)),
      z: bounds.z ?? here.z,
    };
    if (tile.x === here.x && tile.y === here.y) continue;
    if (bounds.parts && !bounds.parts.some(([x0, x1, y0, y1]) => tile.x >= x0 && tile.x <= x1 && tile.y >= y0 && tile.y <= y1)) continue;
    if (bounds.wilderness && !sdk.client.queries.wildernessTile(tile)) continue;
    if (!open(sdk, me, tile) || others.some((at) => at && at.x === tile.x && at.y === tile.y && at.z === tile.z)) continue;
    return walkToward(sdk, tile.x, tile.y, tile.z);
  }
  return false;
}

/**
 * On safe ground with the fight behind it (it chased or stepped over the line): it walks back to where it last stood on PvP
 * ground, giving up on that tile after a few clicks (a shut door). True while it is on its way.
 */
function backToPvpGround(sdk, state) {
  const me = sdk.client.read.self();
  const here = sdk.client.read.location(me);
  if (sdk.client.queries.wildernessTile(here)) {
    state.pvpTile = here;
    state.returnClicks = 0;
    return false;
  }
  const back = state.pvpTile;
  if (!back || sdk.client.read.attacker(me)) return false;
  if (back.z !== here.z || distance(here, back) > RETURN_RANGE || (state.returnClicks ?? 0) >= RETURN_CLICKS) {
    state.pvpTile = null;
    return false;
  }
  if (!sdk.client.read.moving(me)) {
    state.returnClicks = (state.returnClicks ?? 0) + 1;
    walkToward(sdk, back.x, back.y, back.z);
  }
  return true;
}

/** It has no food: it runs. */
function shouldRetreat(sdk) {
  return !sdk.client.read.inventory(sdk.client.read.self()).some((entry) => sdk.data.server.isFood(entry?.id));
}

/**
 * Begins a retreat: auto-retaliate off, and a roll (the `retreatChance` percent) for whether it will teleport: half the time
 * on the spot, else after a run of 3 to 5 seconds.
 */
function beginRetreat(sdk, state, retreatChance, nowMs) {
  const me = sdk.client.read.self();
  state.retreat = {
    tryTeleport: Math.random() * 100 < retreatChance,
    runUntil: nowMs + (Math.random() < 0.5 ? 0 : between(...RETREAT_RUN_MS)),
    castAt: 0,
    casts: 0,
    from: null,
  };
  if (sdk.client.read.autoRetaliate(me)) sdk.client.write.setAutoRetaliate(false);
}

/**
 * One turn of a retreat. "running" while it gets away, "trapped" when it cannot move (it then fights),
 * "safe" once it has teleported or is out of the Wilderness with nobody on it (or home, when it cannot teleport).
 */
function retreat(sdk, state, foe, nowMs) {
  const me = sdk.client.read.self();
  const plan = state.retreat;
  if (sdk.client.read.teleporting(me) || sdk.client.read.forceMoving(me)) return "running";
  const here = sdk.client.read.location(me);
  const home = state.home;
  const attacker = sdk.client.read.attacker(me);
  const level = sdk.client.queries.inWilderness(me) ? sdk.client.queries.wildernessLevelAt(here.x, here.y) : 0;
  // A click that did not take it away is tried again a few times. With no way to teleport, or none that works, it goes on foot.
  if (plan.tryTeleport && (!Magic.wayOut(sdk) || (plan.casts >= RETREAT_CAST_TRIES && nowMs >= plan.castAt))) plan.tryTeleport = false;
  if (!attacker && (level === 0 || (!plan.tryTeleport && home && distance(here, home) <= 1 && here.z === home.z))) {
    state.retreat = null;
    return "safe";
  }
  if (plan.tryTeleport && level <= RETREAT_TELEPORT_LEVEL && nowMs >= plan.runUntil && nowMs >= plan.castAt && Magic.teleportAway(sdk)) {
    plan.castAt = nowMs + RETREAT_CAST_RETRY_MS;
    plan.casts++;
    return "running";
  }
  // The click is on its way: a step now would be a second thought.
  if (plan.casts && nowMs < plan.castAt - RETREAT_CAST_RETRY_MS + RETREAT_CAST_HOLD_MS) return "running";
  const stuck = plan.from && plan.from.x === here.x && plan.from.y === here.y && !!attacker;
  if (stuck || sdk.client.read.frozen(me) || sdk.client.queries.movementBlocked(me)) return "trapped";
  setRun(sdk, sdk.client.read.runEnergy(me) > 0);
  plan.from = here;
  if (level <= RETREAT_TELEPORT_LEVEL && !attacker && home) return walkToward(sdk, home.x, home.y, home.z), "running";
  // Deep in the Wilderness it runs south, below the teleport line; lower down it runs from its pursuer.
  const pursuer = attacker ?? foe;
  const at = pursuer ? sdk.client.read.location(pursuer) : null;
  const dx = at ? Math.sign(here.x - at.x) : 1;
  const dy = at ? Math.sign(here.y - at.y) : 0;
  const deep = level > RETREAT_TELEPORT_LEVEL;
  walkToward(sdk, here.x + (deep ? 0 : (dx || (dy ? 0 : 1)) * RETREAT_STEP_TILES), here.y + (deep ? -RETREAT_STEP_TILES : dy * RETREAT_STEP_TILES));
  return "running";
}

module.exports = { walkToward, setRun, stepBetweenHits, wander, backToPvpGround, shouldRetreat, beginRetreat, retreat, distance };
