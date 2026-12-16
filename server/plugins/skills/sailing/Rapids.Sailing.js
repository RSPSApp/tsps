"use strict";

// The sea's rapids and fetid pools, for any player's own boat, on the Barracuda Trials' courses and
// off them (rsprox; the locs are the cache map's, docs/sailing.md, Rapids and fetid pools):
//   Rapids (gentle, strong, powerful, deadly: 5x5 locs 60352-60355): each one sailed through
//   (sound 10698 the tick after) adds a stack, up to 15: half a tile a tick each, up to the hull's
//   speed cap. With none up, strong rapids start at two and powerful ones at three (Wiki: Rapids).
//   16 ticks after the last one two stacks go, and two more every 4 ticks (rsprox 3578 ticks
//   167-187, 908 ticks 3016-3040 and 5254-5278; Wiki). A helm whose rapid resistance is below the
//   rapids' tier gets no speed from them: "The boat's helm was not strong enough to safely
//   traverse the X rapids.", sound 10700 and a hit: 4 from gentle rapids (996, 1001, 3455, 3795),
//   15 from strong ones (907, 1013).
//   Charted rapids (locs 59376-59445) are multilocs on their sea's charting-complete varbit: gentle,
//   strong or powerful rapids once the player has charted the sea, nothing to them before.
//   Fetid pools (locs 60359-60363; boats pass the small bubbles, 60358, freely) slow the boat to
//   half a tile a tick for about 6 ticks: "The fetid pools significantly reduce the speed of the
//   boat!", except in the first 6 ticks of a burst of speed (a trim, a wind mote), which also ends
//   a slow already on: "The burst of speed temporarily protects the boat from the fetid pools
//   effect." (rsprox 907, 908, 944, 948: all 75 slows during a burst come 6 ticks or more into it,
//   84 of the 85 protections within 3).
//   Rocks kill all momentum (BoatMovement), and with it the rapids' extra.
// Ours: deadly rapids' four stacks, powerful and deadly rapids' 15 to a weak helm, and how near a
// pool a burst has to be to say it protects (3 tiles: 82 of the 85 recorded messages, though 30
// other bursts as near had none).

/**
 * Each rapids loc: its name, the helm's resistance it needs, the stacks it starts at and what it
 * does to a weak helm's boat.
 */
const RAPIDS = new Map([
  [60352, { name: "gentle", tier: 1, stacks: 1, damage: 4 }],
  [60353, { name: "strong", tier: 2, stacks: 2, damage: 15 }],
  [60354, { name: "powerful", tier: 3, stacks: 3, damage: 15 }],
  [60355, { name: "deadly", tier: 4, stacks: 4, damage: 15 }],
]);
const FIRST_CHARTED_RAPIDS = 59376;
const LAST_CHARTED_RAPIDS = 59445;
const FETID_POOLS = new Set([60359, 60360, 60361, 60362, 60363]);
const SOUND_RAPIDS = 10698;
const SOUND_WEAK_HELM = 10700;
/** What a stack adds: half a tile a tick, in fine units. */
const STEP = 64;
const MAX_STACKS = 15;
/** How long the stacks last after the last rapids, then how many go, and how often. */
const RAPIDS_TICKS = 16;
const FADE_STACKS = 2;
const FADE_TICKS = 4;
const POOL_SPEED = 64;
const POOL_TICKS = 6;
/** How long a burst of speed keeps the pools off, and how near one it says so. */
const BURST_PROTECTION_TICKS = 6;
const BURST_PROTECTION_RANGE = 3;
/** The widest of these locs: one a region away can't reach further into this one. */
const MAX_LOC_SIZE = 5;
/** Path samples between last tick's position and this one (a fast boat moves up to 4 tiles). */
const PATH_SAMPLES = 4;

let pluginApi;
/** region id -> { rapids, pools }: the tile each covers -> its loc. Read as boats reach a region. */
const regions = new Map();
/** Per boat: { stacks, lastRapid, nextFade, inPool, poolUntil, toldBurst }. */
const states = new WeakMap();

function core() {
  return pluginApi.core;
}

function tileKey(x, y) {
  return (x << 14) | y;
}

function isRapids(id) {
  return RAPIDS.has(id) || (id >= FIRST_CHARTED_RAPIDS && id <= LAST_CHARTED_RAPIDS);
}

function cover(tiles, loc) {
  for (let x = loc.x; x < loc.x + loc.sizeX; x++) {
    for (let y = loc.y; y < loc.y + loc.sizeY; y++) tiles.set(tileKey(x, y), loc);
  }
}

/** A map region's rapids and pools, by every tile they cover (over its edge too). */
function regionLocs(regionX, regionY) {
  const id = (regionX << 8) | regionY;
  const known = regions.get(id);
  if (known) return known;
  const found = { rapids: new Map(), pools: new Map() };
  for (const chunk of core().readTemplateRegion(id)?.chunks ?? []) {
    for (const loc of chunk ?? []) {
      const tiles = isRapids(loc.id) ? found.rapids : FETID_POOLS.has(loc.id) ? found.pools : undefined;
      if (!tiles || loc.plane !== 0) continue;
      const definition = core().CacheDefinitions.getObject(loc.id);
      cover(tiles, {
        id: loc.id,
        x: (regionX << 6) + loc.localX,
        y: (regionY << 6) + loc.localY,
        sizeX: definition?.sizeX ?? 1,
        sizeY: definition?.sizeY ?? 1,
      });
    }
  }
  regions.set(id, found);
  return found;
}

/** The rapids or pool (`kind`) covering a tile, wherever its south-west corner is. */
function locAt(kind, x, y) {
  const key = tileKey(x, y);
  const reach = MAX_LOC_SIZE - 1;
  for (let regionX = (x - reach) >> 6; regionX <= x >> 6; regionX++) {
    for (let regionY = (y - reach) >> 6; regionY <= y >> 6; regionY++) {
      const loc = regionLocs(regionX, regionY)[kind].get(key);
      if (loc) return loc;
    }
  }
  return undefined;
}

/** The tiles the boat's centre passed this tick, the newest first. */
function pathTiles(boat) {
  return Array.from({ length: PATH_SAMPLES + 1 }, (_, back) => {
    const part = (PATH_SAMPLES - back) / PATH_SAMPLES;
    return [
      Math.floor((boat.prevFineX + (boat.fineX - boat.prevFineX) * part) / 128),
      Math.floor((boat.prevFineY + (boat.fineY - boat.prevFineY) * part) / 128),
    ];
  });
}

function locUnder(kind, tiles) {
  for (const [x, y] of tiles) {
    const loc = locAt(kind, x, y);
    if (loc) return loc;
  }
  return undefined;
}

/** Whether a pool is near enough for a burst to say it protects the boat. */
function poolNear(boat) {
  const range = BURST_PROTECTION_RANGE;
  for (let dx = -range; dx <= range; dx++) {
    for (let dy = -range; dy <= range; dy++) {
      if (locAt("pools", boat.tileX + dx, boat.tileY + dy)) return true;
    }
  }
  return false;
}

function stateOf(boat) {
  let state = states.get(boat);
  if (!state) {
    state = { stacks: 0, lastRapid: undefined, nextFade: 0, inPool: undefined, poolUntil: 0, toldBurst: undefined };
    states.set(boat, state);
  }
  return state;
}

function clock() {
  return core().World.processCycle | 0;
}

function applySpeed(boat, state) {
  const now = clock();
  if (state.stacks > 0 && now >= state.nextFade) {
    state.stacks = Math.max(0, state.stacks - FADE_STACKS);
    state.nextFade = now + FADE_TICKS;
  }
  if (state.stacks > 0) boat.speedBonuses.set("rapids", STEP * state.stacks);
  else boat.speedBonuses.delete("rapids");
  if (now < state.poolUntil) boat.speedLimits.set("fetid", POOL_SPEED);
  else boat.speedLimits.delete("fetid");
}

/** What a rapids loc is to the player: a charted sea's are nothing until they have charted it. */
function rapidsFor(player, loc) {
  return RAPIDS.get(core().ObjectDefinition.forPlayer(loc.id, player)?.id);
}

function weakHelm(player, state, rapids) {
  state.stacks = 0;
  player.sendMessage(`The boat's helm was not strong enough to safely traverse the ${rapids.name} rapids.`);
  player.getPacketSender().sendSoundEffect(SOUND_WEAK_HELM, 1, 0);
  // A boat lost on a trial only sends the player back; anywhere else it capsizes with its cargo.
  const onTrial = require("./barracudatrials/Common.BarracudaTrials").runs.has(player);
  require("./ShipCombat.Sailing").damagePlayerBoat(player, rapids.damage, { losesCargo: !onTrial });
}

function sailRapids(player, owned, boat, state, tiles) {
  const loc = locUnder("rapids", tiles);
  const rapids = loc && rapidsFor(player, loc);
  if (!rapids) {
    state.lastRapid = undefined;
    return;
  }
  if (loc === state.lastRapid) return;
  state.lastRapid = loc;
  if (require("./BoatParts.Sailing").boatStats(owned).rapidResistance < rapids.tier) {
    weakHelm(player, state, rapids);
    return;
  }
  state.stacks = state.stacks === 0 ? rapids.stacks : Math.min(MAX_STACKS, state.stacks + 1);
  state.nextFade = clock() + RAPIDS_TICKS;
  const { CountdownTask, TaskManager } = core();
  TaskManager.submit(new CountdownTask(player, 1, () => player.getPacketSender().sendSoundEffect(SOUND_RAPIDS, 1, 0)));
}

function sailPools(player, boat, state, tiles) {
  const burst = require("./Trim.Helm").burstStart(boat);
  if (burst !== undefined && clock() - burst < BURST_PROTECTION_TICKS) {
    // A pool it's still in when the protection ends slows it then.
    state.inPool = undefined;
    state.poolUntil = 0;
    if (state.toldBurst !== burst && poolNear(boat)) {
      state.toldBurst = burst;
      player.sendMessage("<col=229628>The burst of speed temporarily protects the boat from the fetid pools effect.");
    }
    return;
  }
  const pool = locUnder("pools", tiles);
  if (!pool) {
    state.inPool = undefined;
    return;
  }
  if (state.inPool) return;
  state.inPool = pool;
  state.stacks = 0;
  state.poolUntil = clock() + POOL_TICKS;
  player.sendMessage("<col=ff3045>The fetid pools significantly reduce the speed of the boat!");
}

/**
 * The waters' effects on the boat end: nobody of its own aboard, or a trial's start or end. The
 * rapids or pool it's on stay known, so they don't count again.
 */
function reset(boat) {
  const state = states.get(boat);
  if (!state) return;
  state.stacks = 0;
  state.poolUntil = 0;
  boat.speedBonuses.delete("rapids");
  boat.speedLimits.delete("fetid");
}

/** Every player's own boat with them aboard, each tick after the boats move. */
function tickRapids() {
  const { BoatManager, World, Sailing } = core();
  for (const boat of BoatManager.all()) {
    if (boat.static) continue;
    const player = World.getPlayers().get(boat.ownerPlayerId);
    const owned = player && Sailing.instanceAboard(player) === boat ? Sailing.activeBoat(player) : undefined;
    if (!owned) {
      reset(boat);
      continue;
    }
    const state = stateOf(boat);
    if (boat.lastStep?.blocked) state.stacks = 0;
    const tiles = pathTiles(boat);
    sailRapids(player, owned, boat, state, tiles);
    // The rapids may have sunk it.
    if (Sailing.instanceAboard(player) !== boat) {
      reset(boat);
      continue;
    }
    sailPools(player, boat, state, tiles);
    applySpeed(boat, state);
  }
}

function register(api) {
  pluginApi = api;
  api.core.BoatManager.onAfterTick(tickRapids);
}

module.exports = { register, tickRapids, reset, stateOf, locAt, RAPIDS };
