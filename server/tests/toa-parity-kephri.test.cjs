// Kephri and Path of Scabaras parity with live (rev 223-243 recordings). Run after `yarn build`.
const assert = require('node:assert/strict');
const { test } = require('node:test');

const { Server } = require('../dist/Server');
Server.installProductionPathResolver();

const { PluginManager } = require('../dist/plugins/PluginManager');
const Shared = require('../plugins/minigames/toa/Shared.TombsOfAmascut');
const Raid = require('../plugins/minigames/toa/RaidState.TombsOfAmascut');
const Kephri = require('../plugins/minigames/toa/Kephri.TombsOfAmascut');

const core = () => PluginManager.getCoreApi();

function kephriClass() {
  let RoomClass;
  const hooks = {};
  const original = Raid.registerRoom;
  Raid.registerRoom = (key, Class) => { RoomClass = Class; };
  const api = new Proxy({ core: core() }, {
    get: (target, name) => (name in target ? target[name] : (...args) => { hooks[name === 'onCustomEvent' ? args[0] : name] = args.at(-1); }),
  });
  try {
    Kephri(api);
  } finally {
    Raid.registerRoom = original;
  }
  return { RoomClass, hooks };
}

function at(x, y) {
  const { Location } = core();
  return new Location(x, y, 0);
}

function playerStub(x, y, hitpoints = 99) {
  return { getLocation: () => at(x, y), getHitpoints: () => hitpoints, isPlayer: () => true };
}

function room(players, extra = {}) {
  const { RoomClass, hooks } = kephriClass();
  const made = Object.assign(Object.create(RoomClass.prototype), {
    raid: { area: null }, timed: [], phase: 0, dead: false, shieldTicks: 0, teamSize: 1, aerialAssault: true,
    agile: new Set(), swarms: new Set(), overlords: new Set(), eggs: new Set(), dung: new Set(),
    later(ticks, action) { this.timed.push({ ticks, action }); },
    challengePlayers: (filter = () => true) => players.filter(filter),
    roomPlayers: () => players,
    inChallenge: () => true,
    pathLevel: () => 0,
    soundAt() {},
    soundAll() {},
  }, extra);
  return { made, hooks };
}

test('a swarm takes the weapon’s own maximum, accurately', () => {
  const { made, hooks } = room([]);
  const roll = { target: { __toaSwarm: {}, __toaRoom: made }, forceAccurate: false, forceMaxHit: false };
  hooks.onCombatHitRoll(roll);
  assert.deepEqual([roll.forceAccurate, roll.forceMaxHit], [true, true]);
});

test('a fireball hits on the explosion’s own tick, and nothing is drawn under her', (t) => {
  const player = playerStub(3551, 5411);
  const hit = [];
  const drawn = [];
  const { made } = room([player], { fireballHit: (who) => hit.push(who), graphic: (id, tile) => drawn.push([tile.x, tile.y]) });
  t.mock.method(Shared, 'tileProjectile', () => 0);
  made.falling(() => ({ from: at(3551, 5408), id: 2266, cycles: 90 }), 1446, 3, null, 'an attack');
  assert.equal(made.timed.length, 1);
  made.timed.shift().action();
  assert.equal(hit.length, 1, 'no further tick between the explosion and the splat');
  assert.equal(made.timed.length, 0);
  assert.equal(drawn.length, 12, 'six shadows and six explosions of the 3x3: the row under her is left out');
  assert.ok(drawn.every(([x, y]) => !(x >= 3549 && x <= 3553 && y >= 5406 && y <= 5410)));
});

test('the second intermission without More Overlords is the soldier then the arcane', () => {
  for (const [more, expected] of [[false, ['soldier', 'arcane']], [true, ['arcane', 'spitting', 'soldier']]]) {
    const spawned = [];
    const { made } = room([], {
      moreOverlords: more, phase: 1, spawnOverlord: (kind) => spawned.push(kind),
      kephri: {
        setNpcTransformationId() {}, setUntargetable() {}, getCombat: () => ({ reset() {} }),
        performAnimation() {}, performGraphic() {}, setHitpoints() {},
      },
    });
    made.onDowned();
    for (const { action } of made.timed) action();
    assert.deepEqual(spawned, expected);
    assert.equal(made.shieldTicks, more ? 49 : 52, 'the second sleep is 48 with More Overlords, 51 without');
  }
});

test('the first auto after waking is seven ticks after it', () => {
  const { made } = room([], {
    medic: false, phase: 1, shieldTicks: 1,
    kephri: { setNpcTransformationId() {}, setUntargetable() {}, performAnimation() {}, performGraphic() {} },
  });
  made.tickShield();
  assert.equal(made.attackTicks, 7);
});

test('an agile scarab runs off a close target and keeps spitting through a throw', (t) => {
  let tile = at(3546, 5403);
  const target = playerStub(3546, 5401);
  const flags = [];
  let runs = 0;
  const route = [];
  const scarab = {
    getHitpoints: () => 1, getLocation: () => tile, performAnimation() {}, setFlag: (key) => flags.push(key), setMobileInteraction() {},
    getMovementQueue: () => ({ setScriptedRun: () => runs++ }),
  };
  const spits = [];
  const { made } = room([target], { strike: () => spits.push(1) });
  scarab.__toaAgile = { target: null, attackTicks: 1 };
  made.agile.add(scarab);
  t.mock.method(Shared, 'floorFree', () => true);
  t.mock.method(Shared, 'tileProjectile', () => 2);
  t.mock.method(core().PathFinder, 'calculateWalkRoute', (npc, x, y) => route.push([x, y]));

  made.tickAgile();
  assert.equal(runs, 1, 'it runs');
  assert.equal(route[0][1], 5405, 'two tiles further from a target two tiles south');
  assert.equal(spits.length, 1);

  // Thrown across the room: the target is the same raider, and it closes in and spits again.
  target.getLocation = () => at(3556, 5416);
  tile = at(3546, 5405);
  for (let i = 0; i < 4; i++) made.tickAgile();
  assert.equal(spits.length, 2, 'every four ticks, whatever moved the target');
  assert.ok(route.length > 1 && route.at(-1)[0] > 3546, 'towards it');
});

test('a killing hit on the arcane scarab starts no relocation', () => {
  const flown = [];
  const { made, hooks } = room([], { arcaneFlyAway: () => flown.push(1) });
  const npc = { __toaRoom: made, __toaOverlord: { kind: 'arcane', flying: 0, hits: 0 }, getHitpoints: () => 40, getLocation: () => at(3556, 5401) };
  const hit = (damage) => ({ getAttacker: () => ({ isPlayer: () => true }), getTotalDamage: () => damage });
  hooks.onNpcHitModify({ npc, hit: hit(40) });
  assert.equal(flown.length, 0);
  hooks.onNpcHitModify({ npc, hit: hit(39) });
  assert.equal(flown.length, 1);
});

test('a thrall’s splat on a shield is the shield’s own: Kephri’s 18 and the Warden’s 53', () => {
  const { made, hooks } = room([]);
  const splat = (handler, target, damage, origin = 'thrall') => {
    let set = null;
    handler({ target, hit: { getOrigin: () => origin, getDamage: () => damage, setSplatTypes: (mine, others) => { set = [mine, others]; } } });
    return set;
  };
  const kephri = { __toaKephri: true, __toaRoom: made, isNpc: () => true };
  const onKephri = hooks['combat:damage-apply'];
  assert.deepEqual(splat(onKephri, kephri, 2), [18, 19]);
  assert.equal(splat(onKephri, kephri, 0), null);
  assert.equal(splat(onKephri, kephri, 2, 'recoil'), null);
  made.phase = 3;
  assert.equal(splat(onKephri, kephri, 2), null);

  const Wardens = require('../plugins/minigames/toa/Wardens.TombsOfAmascut');
  const classes = {};
  const events = {};
  const original = Raid.registerRoom;
  Raid.registerRoom = (key, Class) => { classes[key] = Class; };
  try {
    Wardens(new Proxy({ core: core() }, {
      get: (target, name) => (name in target ? target[name] : (...args) => {
        if (name === 'onCustomEvent') (events[args[0]] ??= []).push(args[1]);
      }),
    }));
  } finally {
    Raid.registerRoom = original;
  }
  const first = Object.assign(Object.create(classes.WARDENS_P1.prototype), { down: false });
  const warden = { __toaRoom: first, isNpc: () => true };
  first.moving = warden;
  const [onWarden] = events['combat:damage-apply'];
  assert.deepEqual(splat(onWarden, warden, 3), [53, 16]);
  first.down = true;
  assert.equal(splat(onWarden, warden, 3), null);
});

test('no thrall turns to an NPC flagged as ignored (the Wardens’ core)', () => {
  const { ArceuusThralls } = require('../dist/game/content/combat/magic/ArceuusThralls');
  const writes = [];
  const owner = { getAttribute: () => ({}), setAttribute: (key, value) => writes.push(value.npc) };
  const ignored = { hasFlag: flag => flag === 'combat:thralls-ignore' };
  const other = { hasFlag: () => false };
  ArceuusThralls.noteOwnerHit(owner, ignored);
  ArceuusThralls.noteOwnerHit(owner, other);
  assert.equal(writes.length, 1);
  assert.equal(writes[0], other);
});

test('an agile scarab hatches outside entity collision', () => {
  const flags = [];
  const scarab = { setFlag: flag => flags.push(flag) };
  const egg = { __toaEgg: 'scarab', getLocation: () => ({ clone: () => ({ getX: () => 3546, getY: () => 5403 }) }) };
  const { made } = room([], { alive: () => true, despawn() {}, graphic() {}, spawn: () => scarab });
  made.hatch(egg);
  assert.ok(flags.includes('movement:walk-through-entities'));
});
