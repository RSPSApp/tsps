"use strict";

// Path of Apmeken and Ba-Ba against rev 243 recordings.
const assert = require('node:assert/strict');
const { test } = require('node:test');

require('../dist/Server').Server.installProductionPathResolver();
const { CachePipeline } = require('../dist/game/cache/CachePipeline');
const { PluginManager } = require('../dist/plugins/PluginManager');
const { Location } = require('../dist/game/model/Location');
const Raid = require('../plugins/minigames/toa/RaidState.TombsOfAmascut');
const Shared = require('../plugins/minigames/toa/Shared.TombsOfAmascut');

CachePipeline.initialize();
const core = PluginManager.getCoreApi();

function roomClass(modulePath, key) {
  const register = Raid.registerRoom;
  let Room = null;
  Raid.registerRoom = (name, room) => { if (name === key) Room = room; };
  const noop = () => {};
  try {
    require(modulePath)(new Proxy({ core }, { get: (target, name) => (name in target ? target[name] : noop) }));
  } finally {
    Raid.registerRoom = register;
  }
  Shared.bind({ core, emitCustomEvent: () => {} });
  return Room;
}

const Apmeken = () => roomClass('../plugins/minigames/toa/Apmeken.TombsOfAmascut', 'APMEKEN_PUZZLE');
const BaBa = () => roomClass('../plugins/minigames/toa/BaBa.TombsOfAmascut', 'APMEKEN_BOSS');

/** The process cycle under the test's control. */
function clock(t, start = 1000) {
  const time = { cycle: start };
  t.mock.method(core.World, 'getProcessCycle', () => time.cycle);
  return time;
}

/** An actor at a tile that records what is done to it. */
function actor(x, y) {
  const log = { blocked: null, attacks: [], sounds: [], messages: [], animations: [] };
  const it = {
    log,
    getLocation: () => new Location(x, y, 0),
    getHitpoints: () => 99,
    isPlayer: () => true,
    isRegistered: () => true,
    sendMessage: (message) => log.messages.push(message),
    performAnimation: (animation) => log.animations.push(animation.getId()),
    performGraphic() {},
    getPacketSender: () => ({ sendSound: (id, loops, delay) => log.sounds.push([id, delay]) }),
    getMovementQueue: () => ({ reset() {}, setBlockMovement: (value) => { log.blocked = value; }, size: () => 0 }),
    getCombat: () => ({ reset() {}, setAttackDelay: (ticks) => { log.delay = ticks; }, attack: (target) => log.attacks.push(target), getTarget: () => null }),
    setPositionToFace: (tile) => { log.face = [tile.getX(), tile.getY()]; },
  };
  return it;
}

test('a new Apmeken baboon faces its target, takes it up a tick on and moves two ticks on', (t) => {
  const time = clock(t);
  const room = Object.assign(Object.create(Apmeken().prototype), { challengePlayers: () => [] });
  const player = actor(3808, 5282);
  const baboon = actor(3800, 5282);
  baboon.__toaBaboon = { kind: 'ranged', blastTicks: 0, armTicks: 0 };
  room.baboons = new Set([baboon]);
  room.hold(baboon, player);
  assert.equal(baboon.log.blocked, true);
  assert.deepEqual(baboon.log.face, [3808, 5282]);
  time.cycle = 1001;
  room.tickBaboons([player]);
  assert.deepEqual(baboon.log.attacks, [player]);
  assert.equal(baboon.log.blocked, true, 'still held');
  time.cycle = 1002;
  room.tickBaboons([player]);
  assert.equal(baboon.log.blocked, false);
});

test("an Apmeken shot's end cycle, height, range and the shaman's own bolt are live's", () => {
  const Room = Apmeken();
  const shots = [];
  const tileProjectile = Shared.tileProjectile;
  Shared.tileProjectile = (area, from, to, id, options) => { shots.push([id, options.delay, options.delay + options.duration, options.perTile, options.endHeight]); return 2; };
  try {
    const room = Object.assign(Object.create(Room.prototype), { raid: {}, styledHit: () => ({ isAccurate: () => true, getTotalDamage: () => 0 }), magicImpact() {} });
    room.thrallsOf = () => [1, 2, 3, 4, 5, 6, 7, 8];
    const player = actor(3808, 5282);
    player.getSkillManager = () => ({ decreaseCurrentLevel() {} });
    const shoot = (kind, x) => {
      const npc = actor(x, 5282);
      npc.__toaBaboon = { kind };
      npc.getDefinition = () => ({ getMaxHit: () => 4 });
      room.baboonAttack(npc, player, {});
    };
    for (const x of [3805, 3804, 3803]) shoot('ranged', x);
    for (const x of [3806, 3803, 3801]) shoot(x === 3801 ? 'shaman' : 'magic', x);
    assert.deepEqual(shots, [
      [2242, 67, 80, 0, 36.5], [2242, 67, 83, 0, 36.5], [2242, 67, 87, 0, 36.5],
      [2247, 30, 50, 0, 34], [2247, 30, 62, 0, 34], [2248, 30, 72, 0, 34],
    ]);
  } finally {
    Shared.tileProjectile = tileProjectile;
  }
});

test("Ba-Ba's scream throws east after 5 cycles, longer the further the wall is", () => {
  const Room = BaBa();
  const thrown = [];
  const knockback = Shared.knockback;
  Shared.knockback = (player, dx, dy, options) => thrown.push([dx, options.delay, options.speed, options.direction]);
  try {
    const players = [3799, 3803, 3805, 3810].map((x) => actor(x, 5407));
    Object.assign(Object.create(Room.prototype), { challengePlayers: () => players }).knockToWall();
    assert.deepEqual(thrown, [[-1, 5, 30, 1], [-5, 5, 60, 1], [-7, 5, 90, 1], [-12, 5, 120, 1]]);
  } finally {
    Shared.knockback = knockback;
  }
});

test('a rockfall plays 9743 and a synth sound that is sooner in the faster rooms', () => {
  const Room = BaBa();
  for (const [level, delay] of [[0, 150], [2, 90]]) {
    const player = actor(3800, 5408);
    const baba = actor(3815, 5406);
    const room = Object.assign(Object.create(Room.prototype), {
      baba, state: {}, rubble: [{}, {}], nextRubble: [null, null],
      pathLevel: () => level, challengePlayers: () => [player], graphic() {},
    });
    room.dropRubble();
    assert.deepEqual(baba.log.animations, [9743]);
    assert.deepEqual(player.log.sounds.find(([id]) => id === 6014), [6014, delay]);
  }
});

test('rubble soaking a rock shows a splat of 12 and a spent pile goes a tick later', () => {
  const Room = BaBa();
  const later = [];
  const removed = [];
  const splats = [];
  let health = 10;
  const rubble = {
    __toaCover: { kind: 'rubble', pending: 10 },
    getHitpoints: () => health,
    setHitpoints: (value) => { health = value; },
    performGraphic() {},
    addTickHit: (hit) => splats.push(hit.getDamage()),
  };
  const room = Object.assign(Object.create(Room.prototype), {
    teamSize: 1, rubble: [rubble, null], sarcophagi: [], baboons: [], state: {},
    later: (ticks, action) => later.push([ticks, action]),
    removeRubble: (pile) => removed.push(pile), maxHit: (base) => base,
  });
  room.landRock([]);
  assert.deepEqual(splats, [12]);
  assert.equal(room.rubble[0], null);
  assert.deepEqual(removed, []);
  assert.equal(later[0][0], 1);
  later[0][1]();
  assert.deepEqual(removed, [rubble]);
});

test('Ba-Ba takes a player and is let go six ticks after she spawns', (t) => {
  clock(t);
  const Room = BaBa();
  const player = actor(3808, 5406);
  const baba = actor(3815, 5406);
  const later = [];
  const room = Object.assign(Object.create(Room.prototype), {
    baba, state: { script: [], slam: null }, later: (ticks, action) => later.push([ticks, action]),
    challengePlayers: () => [player],
  });
  room.stand(6, 7);
  assert.deepEqual([baba.log.blocked, baba.log.delay, later[0][0]], [true, 7, 6]);
  room.takeTarget([player]);
  assert.deepEqual(baba.log.attacks, []);
  later[0][1]();
  assert.equal(baba.log.blocked, false);
  assert.deepEqual(baba.log.attacks, [player]);
});

test('after a boulder phase Ba-Ba turns at once, swings from +5 and steps from +7', (t) => {
  clock(t);
  const Room = BaBa();
  const player = actor(3808, 5406);
  const baba = actor(3815, 5406);
  baba.setNpcTransformationId = () => {};
  baba.setUntargetable = () => {};
  const flags = new Set(['combat:no-retaliate', 'combat:keep-facing']);
  baba.setFlag = (flag, on = true) => (on ? flags.add(flag) : flags.delete(flag));
  const later = [];
  const room = Object.assign(Object.create(Room.prototype), {
    baba, state: { boulders: true, phasesDone: 0, target: null, script: [], slam: null },
    later: (ticks, action) => later.push([ticks, action]), challengePlayers: () => [player],
  });
  room.endBoulders();
  assert.equal(flags.size, 0, 'free to turn and to retaliate again');
  assert.deepEqual(baba.log.attacks, [player], 'turned to a player who has not attacked her');
  assert.deepEqual([baba.log.blocked, baba.log.delay, later[0][0]], [true, 5, 7]);
});

test('a wave already thrown still lands after a melee hit ends the block', (t) => {
  const time = clock(t);
  const Room = BaBa();
  const baba = actor(3815, 5406);
  Object.assign(baba, { setFlag() {}, setNpcTransformationId() {}, setUntargetable() {} });
  const rolled = [];
  const state = { boulders: true, phasesDone: 0, thrownAt: 1000, target: null, script: [], slam: null };
  const room = Object.assign(Object.create(Room.prototype), {
    baba, state, later() {}, challengePlayers: () => [], rollBoulder: (start) => rolled.push(start),
  });
  time.cycle = 1001;
  room.endBoulders();
  assert.equal(state.lateWave, 1002);
  Object.assign(state, { boulders: true, thrownAt: 0 });
  room.endBoulders();
  assert.equal(state.lateWave, 0, 'nothing in the air, nothing lands');
  assert.equal(rolled.length, 0);
});

test('Ba-Ba neither retaliates nor turns while she throws boulders', () => {
  const Room = BaBa();
  const baba = actor(3815, 5406);
  const flags = new Set();
  Object.assign(baba, { setFlag: (flag) => flags.add(flag), setUntargetable() {} });
  const room = Object.assign(Object.create(Room.prototype), {
    baba, state: {}, settingsCache: {}, rubble: [null, null], nextRubble: [null, null],
  });
  room.boulderPhase();
  assert.deepEqual([...flags], ['combat:no-retaliate', 'combat:keep-facing']);
});

test('a roof support is repaired with the Imcando hammer (Wiki: Imcando hammer)', () => {
  const room = Object.assign(Object.create(Apmeken().prototype), { hazard: 'roof', done: [true] });
  const { IMCANDO_HAMMER } = core.ItemIdentifiers;
  for (const [id, refused] of [[IMCANDO_HAMMER, false], [-1, true]]) {
    const player = actor(3804, 5288);
    player.getInventory = () => ({ contains: (item) => item === id, getAmount: (item) => (item === id ? 1 : 0) });
    player.getEquipment = () => ({ get: () => null, getItems: () => [] });
    player.getUsername = () => 'roof';
    room.repairRoof(player, { getLocation: () => new Location(3803, 5289, 0) });
    assert.equal(player.log.messages.includes('You need a hammer to repair this roof support.'), refused, player.log.messages.join('|'));
  }
});

test('an Apmeken volatile arms one room tick after it stops', () => {
  const room = Object.create(Apmeken().prototype);
  const baboon = actor(3800, 5282);
  baboon.__toaBaboon = { kind: 'volatile', blastTicks: 0, armTicks: 0 };
  const armed = [];
  Object.assign(room, { baboons: new Set([baboon]), withinReach: () => true, startBlast: () => armed.push(room.ticks) });
  for (room.ticks = 0; room.ticks < 2; room.ticks++) room.tickBaboons([]);
  assert.deepEqual(armed, [1]);
});

test('a venom pool hits with the venom splat', () => {
  const room = Object.create(Apmeken().prototype);
  const player = actor(3800, 5282);
  const hits = [];
  player.getCombat = () => ({ getHitQueue: () => ({ addPendingDamage: (queued) => hits.push(...queued) }) });
  room.poolHit(player, 7);
  assert.deepEqual(hits.map((hit) => [hit.getDamage(), hit.splatTypes]), [[7, { mine: 5, others: 5 }]]);
});

test('a new Ba-Ba baboon is held four ticks, and her shot ends 80 + 3 a tile', (t) => {
  const time = clock(t);
  const Room = BaBa();
  const player = actor(3808, 5406);
  const baboon = actor(3801, 5406);
  baboon.__toaCover = { shots: 3, wakeAt: 1004 };
  const room = Object.assign(Object.create(Room.prototype), { raid: {}, baboons: [baboon], settingsCache: {}, styledHit: () => ({}) });
  time.cycle = 1003;
  room.tickBaboons([player]);
  assert.equal(baboon.log.blocked, null);
  time.cycle = 1004;
  room.tickBaboons([player]);
  assert.equal(baboon.log.blocked, false);
  const shots = [];
  const tileProjectile = Shared.tileProjectile;
  const areaSound = Shared.areaSound;
  Shared.tileProjectile = (area, from, to, id, options) => { shots.push([to, options.delay + options.duration, options.perTile]); return 3; };
  Shared.areaSound = () => {};
  try {
    room.baboonShot(baboon, player, {});
    assert.deepEqual(shots, [[player, 80, 3]]);
  } finally {
    Shared.tileProjectile = tileProjectile;
    Shared.areaSound = areaSound;
  }
});
