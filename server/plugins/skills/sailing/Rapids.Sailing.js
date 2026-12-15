"use strict";

// The sea's rapids and fetid pools, for any player's own boat, on the Barracuda Trials' courses and
// off them (rsprox; the locs are the cache map's, docs/sailing.md, Rapids and fetid pools):
//   Rapids (gentle, strong, powerful, deadly: 5x5 locs 60352-60355): each one sailed through
//   (sound 10698 the tick after) adds half a tile a tick to the sails, a strong one a whole tile,
//   up to the hull's speed cap; 16 ticks after the last one the extra goes and the boat slows back
//   at its acceleration (rsprox 856, 3457, 907, 908). A helm whose rapid resistance is below the
//   rapids' tier gets no speed from them: "The boat's helm was not strong enough to safely
//   traverse the X rapids.", sound 10700 and a hit: 4 from gentle rapids (996, 1001, 3455, 3795),
//   15 from strong ones (907, 1013).
//   Charted rapids (locs 59376-59445) are multilocs on their sea's charting-complete varbit: gentle,
//   strong or powerful rapids once the player has charted the sea, nothing to them before.
//   Fetid pools (locs 60358-60363) slow the boat to half a tile a tick for about 6 ticks: "The fetid
//   pools significantly reduce the speed of the boat!", unless a burst of speed (a trim, a wind
//   mote) is up. A boat with a burst up that comes within 5 tiles of one: "The burst of speed
//   temporarily protects the boat from the fetid pools effect.", once a burst (all 85 in rsprox
//   907, 908, 944, 948, and none of their bursts further off).
//   Rocks kill all momentum (BoatMovement), and with it the rapids' extra.
// Ours: powerful and deadly rapids' extra (1.5 and 2 tiles) and their weak helm's 15.

/** Each rapids loc: its name, its extra in half-tile steps and what it does to a weak helm's boat. */
const RAPIDS = new Map([
  [60352, { name: "gentle", tier: 1, steps: 1, damage: 4 }],
  [60353, { name: "strong", tier: 2, steps: 2, damage: 15 }],
  [60354, { name: "powerful", tier: 3, steps: 3, damage: 15 }],
  [60355, { name: "deadly", tier: 4, steps: 4, damage: 15 }],
]);
const FIRST_CHARTED_RAPIDS = 59376;
const LAST_CHARTED_RAPIDS = 59445;
const FETID_POOLS = new Set([60358, 60359, 60360, 60361, 60362, 60363]);
const SOUND_RAPIDS = 10698;
const SOUND_WEAK_HELM = 10700;
/** Half a tile a tick, in fine units. */
const STEP = 64;
const RAPIDS_TICKS = 16;
const POOL_SPEED = 64;
const POOL_TICKS = 6;
const POOL_PROTECTION_RANGE = 5;
/** The widest of these locs: one a region away can't reach further into this one. */
const MAX_LOC_SIZE = 5;
/** Path samples between last tick's position and this one (a fast boat moves up to 4 tiles). */
const PATH_SAMPLES = 4;

let pluginApi;
/** region id -> { rapids, pools }: the tile each covers -> its loc. Read as boats reach a region. */
const regions = new Map();
/** Per boat: { stacks, lastRapid, rapidsUntil, inPool, poolUntil, protectionTold }. */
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

/** Whether a pool covers a tile within a burst's protection range of the boat. */
function poolNear(boat) {
  const range = POOL_PROTECTION_RANGE;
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
    state = { stacks: 0, lastRapid: undefined, rapidsUntil: 0, inPool: undefined, poolUntil: 0, protectionTold: false };
    states.set(boat, state);
  }
  return state;
}

function clock() {
  return core().World.processCycle | 0;
}

function applySpeed(boat, state) {
  const now = clock();
  if (state.stacks > 0 && now >= state.rapidsUntil) state.stacks = 0;
  if (state.stacks > 0) boat.speedBonuses.set("rapids", STEP * state.stacks);
  else boat.speedBonuses.delete("rapids");
  if (now < state.poolUntil && boat.boostSpeed === undefined) boat.speedLimits.set("fetid", POOL_SPEED);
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
  // The cap holds the speed back; more steps than that don't count.
  state.stacks = Math.min(Math.ceil(boat.speedCap / STEP), state.stacks + rapids.steps);
  state.rapidsUntil = clock() + RAPIDS_TICKS;
  const { CountdownTask, TaskManager } = core();
  TaskManager.submit(new CountdownTask(player, 1, () => player.getPacketSender().sendSoundEffect(SOUND_RAPIDS, 1, 0)));
}

function sailPools(player, boat, state, tiles) {
  const boosted = boat.boostSpeed !== undefined;
  if (!boosted) state.protectionTold = false;
  else if (!state.protectionTold && poolNear(boat)) {
    state.protectionTold = true;
    player.sendMessage("<col=229628>The burst of speed temporarily protects the boat from the fetid pools effect.");
  }
  const pool = locUnder("pools", tiles);
  if (!pool) {
    state.inPool = undefined;
    return;
  }
  if (state.inPool) return;
  state.inPool = pool;
  if (boosted) return;
  state.stacks = 0;
  state.poolUntil = clock() + POOL_TICKS;
  player.sendMessage("<col=ff3045>The fetid pools significantly reduce the speed of the boat!");
}

/** Nobody of its own aboard: the waters' effects on the boat end. */
function leave(boat) {
  if (!states.has(boat)) return;
  states.delete(boat);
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
      leave(boat);
      continue;
    }
    const state = stateOf(boat);
    if (boat.lastStep?.blocked) state.stacks = 0;
    const tiles = pathTiles(boat);
    sailRapids(player, owned, boat, state, tiles);
    // The rapids may have sunk it.
    if (Sailing.instanceAboard(player) !== boat) {
      leave(boat);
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

module.exports = { register, tickRapids, stateOf, locAt, RAPIDS };
