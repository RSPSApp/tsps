const test = require('node:test');
const assert = require('node:assert/strict');
require('../dist/Server').Server.installProductionPathResolver();
const { CachePipeline } = require('../dist/game/cache/CachePipeline');
const { PluginManager } = require('../dist/plugins/PluginManager');
const State = require('../plugins/minigames/toa/RaidState.TombsOfAmascut');
const Shared = require('../plugins/minigames/toa/Shared.TombsOfAmascut');

CachePipeline.initialize();
const core = { ...PluginManager.getCoreApi() };
core.RegionManager = { ...core.RegionManager, blocked: () => false };
Shared.bind({ core, emitCustomEvent: () => {} });

let Room = null;
const register = State.registerRoom;
State.registerRoom = (key, roomClass) => { if (key === 'CRONDIS_BOSS') Room = roomClass; };
require('../plugins/minigames/toa/Zebak.TombsOfAmascut')(new Proxy({ core }, { get: (t, k) => (k in t ? t[k] : () => {}) }));
State.registerRoom = register;

const { Location } = core;

/** Runs `later` callbacks in tick order and records the tick each ran on. */
function ticks() {
  const queue = [];
  const clock = { now: 0 };
  clock.later = (after, action) => queue.push({ at: clock.now + after, action });
  clock.run = () => {
    while (queue.length) {
      queue.sort((a, b) => a.at - b.at);
      const next = queue.shift();
      clock.now = next.at;
      next.action();
    }
  };
  return clock;
}

function withStubs(stubs, run) {
  const saved = Object.fromEntries(Object.keys(stubs).map((key) => [key, Shared[key]]));
  Object.assign(Shared, stubs);
  try {
    run();
  } finally {
    Object.assign(Shared, saved);
  }
}

function volley(pathLevel, enraged) {
  const clock = ticks();
  const seen = { projectiles: [], sounds: [], hits: [], spotanims: [] };
  const player = {
    getLocation: () => new Location(3930, 5408, 0),
    performGraphic: (graphic) => seen.spotanims.push(graphic.delay),
  };
  const actor = () => ({ getLocation: () => new Location(3918, 5404, 0), getSize: () => 7, performAnimation() {} });
  const room = Object.assign(Object.create(Room.prototype), {
    lastPhase: enraged, useMagic: false, zebak: actor(), tail: actor(), later: clock.later, pathLevel: () => pathLevel,
    raid: { area: {} }, challengePlayers: () => [player], burst: () => seen.sounds.push(['burst', clock.now]),
    soundAll: (id, delay = 0) => seen.sounds.push([id, delay]),
    basicHit: () => seen.hits.push(clock.now),
  });
  // Not a bite, and no change of style.
  withStubs({ random: (_low, high) => high, tileProjectile: (_area, _from, _to, _id, options) => seen.projectiles.push(options) },
    () => { room.normalAttack([player]); clock.run(); });
  return seen;
}

test('the volley is quicker from path level 4', () => {
  for (const [level, riseEnd, burst, fragment, hit, split, impact] of [
    [0, 120, 4, 90, 8, 120, 90], [3, 120, 4, 90, 8, 120, 90], [4, 90, 3, 60, 6, 90, 60], [5, 90, 3, 60, 6, 90, 60],
  ]) {
    for (const enraged of [false, true]) {
      const seen = volley(level, enraged);
      const [rise, fragments] = seen.projectiles;
      assert.equal(rise.delay, enraged ? 30 : 60, 'enraged, the rise starts at 30');
      assert.equal(rise.delay + rise.duration, riseEnd);
      assert.equal(fragments.duration, fragment);
      assert.deepEqual(seen.sounds, [[5819, 0], [5896, split], ['burst', burst], [5884, impact]], `path ${level}`);
      assert.deepEqual(seen.spotanims, [fragment]);
      assert.deepEqual(seen.hits, [hit]);
    }
  }
});

function poolRoom(clock, objects = new Set()) {
  return Object.assign(Object.create(Room.prototype), {
    poison: new Map(), activePoison: new Set(), upsetStomach: false, later: clock.later, raid: { area: {} },
    objectAt: (tile) => (objects.has(`${tile.x},${tile.y}`) ? {} : null),
    setObject: (id, tile) => { if (id !== -1) objects.add(`${tile.x},${tile.y}`); else objects.delete(`${tile.x},${tile.y}`); },
    soundAt() {},
  });
}

test('a pool spreads to four neighbours, and the three tiles behind every rock are always covered', () => {
  const clock = ticks();
  const room = poolRoom(clock, new Set(['3927,5406']));
  room.boulders = [{ getLocation: () => new Location(3927, 5406, 0) }];
  withStubs({ tileProjectile: () => {} }, () => {
    const spreads = room.addPoison({ x: 3935, y: 5410 }, true);
    assert.equal(spreads.length, 4);
    room.poison.clear();
    room.landPools([{ x: 3931, y: 5411 }]);
    clock.run();
  });
  for (const x of [3928, 3929, 3930]) assert.ok(room.poison.has(`${x},5406`), `(${x},5406) is behind the rock`);
});

test('a wave washes away every pool it passes over', () => {
  const room = Object.assign(Object.create(Room.prototype), {
    waves: new Set(), jugs: new Set(), clouds: new Set(), splattered: new Set(), poison: new Map([['3930,5400', {}]]),
  });
  const removed = [];
  room.removePoison = (tile) => removed.push(tile);
  const where = new Location(3930, 5400, 0);
  room.waves.add({ __toaWave: { north: true, tiles: 20 }, getLocation: () => where, teleportInView() {} });
  withStubs({ random: (_low, high) => high }, () => room.tickWaves([]));
  assert.deepEqual(removed, ['3930,5400']);
});

test('a wave sets a jug rolling the tick it slides onto it, not two tiles early', () => {
  const state = { direction: null };
  const jug = { __toaJug: state, getLocation: () => new Location(3930, 5402, 0), setNpcTransformationId() {} };
  const room = Object.assign(Object.create(Room.prototype), {
    waves: new Set(), jugs: new Set([jug]), clouds: new Set(), splattered: new Set(), poison: new Map(),
  });
  let where = new Location(3930, 5400, 0);
  room.waves.add({ __toaWave: { north: true, tiles: 20 }, getLocation: () => where, teleportInView: (to) => { where = to; } });
  room.tickWaves([]);
  assert.equal(state.direction, null, 'two tiles short');
  room.tickWaves([]);
  assert.deepEqual(state.direction, [0, 1]);
});

test("a broken jug and a jug lost to the water have live's sounds", () => {
  const sounds = [];
  const graphics = [];
  const jug = (y, direction) => ({
    __toaJug: { direction, left: 5 }, getHitpoints: () => 5, getLocation: () => new Location(3930, y, 0),
  });
  const sunk = jug(5418, [0, 1]);
  const broken = jug(5408, null);
  const room = Object.assign(Object.create(Room.prototype), {
    boulders: [], jugs: new Set([sunk]), upsetStomach: false, poison: new Map(), raid: { area: {} },
    soundAt: (id, tile, range) => sounds.push([id, tile.y, range]),
    graphic: (id, tile, options) => graphics.push([id, tile.y, options?.height]),
    despawn() {}, spawn: () => null,
  });
  const blocked = core.RegionManager.blocked;
  core.RegionManager.blocked = (location) => location.getY() > 5418;
  try {
    withStubs({ tileProjectile: () => {} }, () => {
      room.tickJugs();
      room.jugs.add(broken);
      room.breakJug(broken);
    });
  } finally {
    core.RegionManager.blocked = blocked;
  }
  assert.deepEqual(sounds, [[5869, 5419, 2], [2496, 5408, 10]]);
  assert.deepEqual(graphics, [[68, 5419, 10]]);
});

test('room graphics reach 32 tiles', () => {
  const distances = [];
  Shared.graphicAt({ getPacketSender: () => ({ sendGlobalGraphic: (_g, _l, distance) => distances.push(distance) }) }, 2129, new Location(3930, 5408, 0));
  assert.deepEqual(distances, [32]);
});

test('one blood cast in three is the clouds, from wherever the cycle starts', () => {
  for (const [start, expected] of [[0, 'CBBCBB'], [1, 'BBCBBC'], [2, 'BCBBCB']]) {
    const clock = ticks();
    let casts = '';
    const room = Object.assign(Object.create(Room.prototype), {
      bloodCast: start, later: clock.later, graphic() {}, challengePlayers: () => [{}],
      bloodClouds: () => { casts += 'C'; }, bloodBarrage: () => { casts += 'B'; },
    });
    for (let i = 0; i < expected.length; i++) {
      room.bloodSpell();
      clock.run();
    }
    assert.equal(casts, expected);
  }
});

test("the palm's HUD starts at 0 and its empty water bar shows every other tick", () => {
  let Crondis = null;
  State.registerRoom = (key, roomClass) => { if (key === 'CRONDIS_PUZZLE') Crondis = roomClass; };
  require('../plugins/minigames/toa/Crondis.TombsOfAmascut')(new Proxy({ core }, { get: (t, k) => (k in t ? t[k] : () => {}) }));
  State.registerRoom = register;
  const shown = [];
  let health = null;
  const palm = {
    getId: () => 11700, getHitpoints: () => 1, getMaxHitpoints: () => 175,
    setDisplayedHealth: (value) => { health = value; }, showHealthBar: () => shown.push([now, health.current, health.max]),
  };
  let now = 0;
  const room = Object.assign(Object.create(Crondis.prototype), {
    palm, hudNpc: palm, goal: 175, watered: 0, startCycle: 100, acid: [], acidTicks: 1000, corners: [],
    floorContainers: new Map(), isStarted: () => true, challengePlayers: () => [], tickSpears() {}, tickCrocodiles() {},
  });
  assert.equal(room.hudValues({}).current, 0, 'not the 1 hitpoint the palm keeps');
  withStubs({ cycle: () => 100 + now }, () => {
    for (now = 1; now <= 5; now++) room.tick();
  });
  assert.deepEqual(shown, [[1, 0, 175], [3, 0, 175], [5, 0, 175]]);
});
