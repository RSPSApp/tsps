'use strict';
// Parity of the ToA Wardens against RSProx recordings of live. The room is driven off its real
// prototype with its scheduling, graphics and sounds recorded.
const test = require('node:test');
const assert = require('node:assert');

// The server's entry sets up the module paths the plugins require core through.
require('../dist/Server').Server.installProductionPathResolver();
const Shared = require('../plugins/minigames/toa/Shared.TombsOfAmascut');
const Wardens = require('../plugins/minigames/toa/Wardens.TombsOfAmascut');

function point(x, y, z = 1) {
  return new (require('../dist/game/model/Location').Location)(x, y, z);
}

function npcStub(x, y, hitpoints = 1000) {
  const npc = {
    x, y, hitpoints, max: hitpoints, log: [],
    getLocation: () => point(npc.x, npc.y),
    getArea: () => null, getPrivateArea: () => null,
    getSize: () => 1,
    getHitpoints: () => npc.hitpoints,
    getMaxHitpoints: () => npc.max,
    setHitpoints: (value) => { npc.hitpoints = value; },
    setPositionToFace: (location) => npc.log.push(['face', location.getX(), location.getY()]),
    performAnimation: (animation) => npc.log.push(['anim', animation.getId()]),
    performGraphic: (graphic) => npc.log.push(['gfx', graphic.getId()]),
    showHitsplat: (amount, splat) => npc.log.push(['splat', amount, splat.mine]),
    showHeadbar: (id, { fill }) => npc.log.push(['bar', id, fill]),
    removeHeadbar: (id) => npc.log.push(['unbar', id]),
    setHealthBarVisible: (visible) => npc.log.push(['visible', visible]),
    setUntargetable() {}, setNpcTransformationId() {}, setDefenceLevel() {},
  };
  return npc;
}

function fixture(t, kind, at = [3805, 5154]) {
  const { PluginManager } = require('../dist/plugins/PluginManager');
  const clock = { cycle: 100 };
  Shared.bind({
    core: { ...PluginManager.getCoreApi(), World: { getProcessCycle: () => clock.cycle } },
    emitCustomEvent: () => {}, removeNpc: () => {}, spawnNpc: () => null,
  });
  const player = {
    at: { x: at[0], y: at[1] }, sounds: [], areas: [], damage: [],
    getLocation: () => point(player.at.x, player.at.y),
    getSize: () => 1,
    getHitpoints: () => 99,
    getArea: () => null, getPrivateArea: () => null,
    sendMessage() {}, performGraphic() {},
    getPacketSender: () => ({
      sendSound: (id, loops, delay) => player.sounds.push([id, delay]),
      sendAreaSound: (id, x, y, z, loops, delay, range) => player.areas.push([id, x, y, delay, range]),
    }),
    getCombat: () => ({ getHitQueue: () => ({ addPendingDamage: (hits) => player.damage.push(...hits.map((hit) => hit.getDamage())) }) }),
  };
  const raid = {
    players: [player], original: new Set([player]), area: null,
    settings: { isActive: () => false }, damageFactor: () => 1, failTask() {},
    member: () => ({ ghost: false }),
  };
  const room = new Wardens._test[kind](raid, Shared.ROOMS[kind === 'WardensRoom' ? 'WARDENS_P1' : 'WARDENS_P3']);
  const queue = [];
  const spawns = [];
  room.later = (ticks, action) => queue.push({ at: clock.cycle + ticks, ticks, action });
  room.repeat = () => {};
  room.roomPlayers = () => [player];
  room.challengePlayers = () => [player];
  room.graphic = () => {};
  room.setObject = () => {};
  room.despawn = () => {};
  room.spawnFixed = (id, tile, options = {}) => {
    const npc = npcStub(tile.x, tile.y);
    spawns.push({ id, npc, options });
    return npc;
  };
  const run = (ticks) => {
    for (const entry of queue.filter((queued) => queued.ticks === ticks)) entry.action();
  };
  return { room, player, clock, queue, spawns, run };
}

function ball(t, fellAfter) {
  const made = fixture(t, 'WardensRoom');
  const { room, clock, run } = made;
  room.phase = 0;
  room.sendBall({ key: 'elidinis', npc: point(3794, 5152) });
  if (fellAfter !== undefined) room.obeliskFell = clock.cycle + fellAfter;
  run(13);
  return made;
}

test('an energy ball is settled a tick before its splats, and is heard with live’s delays', (t) => {
  const { player, run } = ball(t);
  assert.deepEqual(player.sounds, [[6119, 30], [6073, 15]], 'launch at delay 30, landing at delay 15 on shot + 13');
  assert.deepEqual(player.damage, [], 'no splat yet');
  run(14);
  assert.deepEqual(player.damage, [18], 'the splat on shot + 14');
});

test('an energy ball lands unless the obelisk fell 3 ticks before its splats', (t) => {
  for (const [fell, hits] of [[11, 0], [12, 1], [13, 1]]) {
    const { player, run } = ball(t, fell);
    run(14);
    assert.equal(player.damage.length, hits, `fallen at shot + ${fell}`);
  }
});

test('after a wipe the retry’s energy balls still land', (t) => {
  const { room, player, run } = fixture(t, 'WardensRoom');
  // Only the reset is under test: build() spawns nothing here.
  room.spawnFixed = () => null;
  room.scaledHitpoints = () => 1;
  room.obeliskFell = 1;
  room.build();
  room.phase = 0;
  room.sendBall({ key: 'elidinis', npc: point(3794, 5152) });
  run(13);
  run(14);
  assert.equal(player.damage.length, 1);
});

test('the failed set’s wave reaches each ring on its own tick and spares the siphon tiles', (t) => {
  for (const [at, tick] of [[[3936, 5161], 1], [[3941, 5161], 2], [[3946, 5165], 3]]) {
    const { room, player, run, queue } = fixture(t, 'WardensFinalRoom', at);
    room.phase = 2;
    room.warden = npcStub(3934, 5152);
    room.siphons = [{ __toaSiphon: { location: point(3933, 5162), spent: false }, getLocation: () => point(3933, 5162) }];
    room.skullsFailed();
    for (const other of [1, 2, 3].filter((n) => n !== tick)) run(other);
    assert.equal(player.damage.length, 0, `nothing off tick ${tick} at ${at}`);
    run(tick);
    assert.equal(player.damage.length, 1, `hit on +${tick} at ${at}`);
    queue.length = 0;
  }
  const { room, player, run } = fixture(t, 'WardensFinalRoom', [3933, 5162]);
  room.phase = 2;
  room.warden = npcStub(3934, 5152);
  room.siphons = [{ __toaSiphon: { location: point(3933, 5162), spent: false }, getLocation: () => point(3933, 5162) }];
  room.skullsFailed();
  [1, 2, 3].forEach(run);
  assert.equal(player.damage.length, 0);
});

test('the phantoms are added turned in to the floor and attack a whole interval after the add', (t) => {
  const { room, spawns } = fixture(t, 'WardensFinalRoom');
  room.raid.pathLevels = [0, 0, 0, 0];
  room.phase = 2;
  room.phantoms = [];
  room.spawnPhantom(11774, { x: 3943, y: 5153, z: 1 }, 'FIRST');
  room.spawnPhantom(11775, { x: 3925, y: 5153, z: 1 }, 'FIRST');
  assert.deepEqual(spawns.map(({ options }) => options.face), [0, 2], 'north-west from the east, north-east from the west');
  for (const { npc } of spawns) assert.deepEqual(npc.log[0], ['face', 3936, 5161]);
  assert.equal(room.phantoms[0].ticks, Math.max(...room.phantoms[0].speeds) + 1);
});

test('a siphon’s bar is headbar 0: full, then red when broken, then gone', (t) => {
  const { room, spawns, run } = fixture(t, 'WardensFinalRoom');
  room.raid.players = room.roomPlayers();
  room.phase = 2;
  room.skullAttack = true;
  room.warden = npcStub(3934, 5152);
  room.setHealth = () => {};
  room.spawnSiphons([point(3933, 5162), point(3936, 5160)]);
  const npc = spawns[0].npc;
  const bars = () => npc.log.filter(([kind]) => kind === 'bar' || kind === 'unbar');
  assert.deepEqual(npc.log[0], ['visible', false], 'no hitpoints bar of its own');
  run(1);
  assert.deepEqual(bars(), [['bar', 0, 30]]);
  room.siphonBroken(npc);
  assert.deepEqual(bars().at(-1), ['bar', 0, 0]);
  run(2);
  assert.deepEqual(bars().at(-1), ['unbar', 0]);
});

test('the enrage heal shows as a splat of what it restored', (t) => {
  const { room } = fixture(t, 'WardensFinalRoom');
  room.phase = 2;
  room.warden = npcStub(3934, 5152, 1000);
  room.warden.hitpoints = 40;
  room.phantoms = [];
  room.siphons = [];
  room.startLastPhase();
  assert.equal(room.warden.hitpoints, 240);
  assert.deepEqual(room.warden.log.find(([kind]) => kind === 'splat'), ['splat', 200, 6]);
  assert.equal(room.enrageCycle, 100, 'the slam and aura stay off this tick');
});

test('the moving Warden walks only when further than 4, up to two tiles, and holds again', (t) => {
  for (const [x, dx] of [[3805, 0], [3806, 1], [3813, 2]]) {
    const { room, player, queue, run } = fixture(t, 'WardensRoom', [x, 5154]);
    const steps = [];
    const moving = npcStub(3797, 5152);
    moving.setFlag = () => {};
    let preserved = 0;
    moving.getCombat = () => ({ preserveMovementForTicks: (ticks) => { preserved = ticks; } });
    moving.getMovementQueue = () => ({ setBlockMovement: (value) => steps.push(value), reset() {}, addSteps: (to) => steps.push([to.getX(), to.getY()]) });
    room.moving = moving;
    room.movingCanAttack = true;
    room.pursue();
    assert.deepEqual(steps.filter(Array.isArray), dx ? [[3797 + dx, 5152]] : [], `player at ${x}`);
    assert.equal(preserved, dx ? 2 : 0);
    if (dx) {
      run(2);
      assert.equal(steps.at(-1), true, 'held again');
    }
    queue.length = 0;
    void player;
  }
});

test('a floor slam scales a base of 12 to 20, and a failed set takes 8 a siphon left', (t) => {
  const { room, player, run } = fixture(t, 'WardensFinalRoom', [3936, 5161]);
  room.damageFactor = () => 2.16;
  room.phase = 2;
  room.warden = npcStub(3934, 5152);
  room.siphons = [{ __toaSiphon: { location: point(3933, 5162), spent: false }, getLocation: () => point(3933, 5162) }];
  room.skullsFailed();
  run(1);
  assert.deepEqual(player.damage, [17]);
});
