// Akkha and Path of Het against three live runs at raid level 290. Run after `yarn build`.
const assert = require('node:assert/strict');
const { test } = require('node:test');

const { Server } = require('../dist/Server');
Server.installProductionPathResolver();

const { CachePipeline } = require('../dist/game/cache/CachePipeline');
const { NpcDefinitionLoader } = require('../dist/game/definition/loader/impl/NpcDefinitionLoader');
const { NpcDefinition } = require('../dist/game/definition/NpcDefinition');
const { PluginManager } = require('../dist/plugins/PluginManager');
const { Location } = require('../dist/game/model/Location');

const Shared = require('../plugins/minigames/toa/Shared.TombsOfAmascut');
const State = require('../plugins/minigames/toa/RaidState.TombsOfAmascut');
const Akkha = require('../plugins/minigames/toa/Akkha.TombsOfAmascut');
const Het = require('../plugins/minigames/toa/Het.TombsOfAmascut');

function setup() {
  CachePipeline.initialize();
  new NpcDefinitionLoader().load();
  Shared.bind({ core: PluginManager.getCoreApi(), emitCustomEvent: () => {} });
}

const tile = (x, y, z = 1) => new Location(x, y, z);
const xy = (location) => [location.getX(), location.getY()];

/** An NPC that records what the room told it. */
function fakeNpc() {
  const npc = {
    hitpoints: 1000, max: 1000, flags: [], radius: [], faced: [], tints: 0, removedBars: [], splats: [],
    animations: [], queued: [], resets: 0,
    getLocation: () => tile(3673, 5407),
    getId: () => 0,
    getHitpoints: () => npc.hitpoints,
    setHitpoints: (value) => { npc.hitpoints = value; return npc; },
    getMaxHitpoints: () => npc.max,
    setFlag: (name) => npc.flags.push(name),
    setHealthBar() {}, setUntargetable() {}, setVisible() {}, setNpcTransformationId() {}, setEnabledOps() {},
    telejump() {}, performGraphic() {},
    performAnimation: (animation) => npc.animations.push(animation?.getId?.() ?? animation),
    holdFaceTile: (location) => npc.faced.push(xy(location)),
    removeHeadbar: (id) => npc.removedBars.push(id),
    showHitsplat: (damage, masks) => npc.splats.push([damage, masks.mine, masks.others]),
    tint: () => { npc.tints++; },
    getMovementCoordinator: () => ({ setRadius: (radius) => npc.radius.push(radius) }),
    getMovementQueue: () => ({ setBlockMovement() {}, reset: () => { npc.resets++; } }),
    getCombat: () => ({ reset() {}, getHitQueue: () => ({ addPendingDamage: (hits) => npc.queued.push(...hits) }) }),
  };
  return npc;
}

function fakePlayer() {
  const sent = [];
  const sender = new Proxy({}, { get: (_, key) => (...args) => { sent.push([key, ...args]); return sender; } });
  const player = {
    sent, graphics: [],
    getPacketSender: () => sender,
    sendMessage() {},
    performGraphic: (graphic) => player.graphics.push(graphic),
    getLocation: () => tile(3673, 5407),
  };
  return player;
}

function raidStub(player) {
  const member = { damageDone: 0, roomDamageDone: 0 };
  const raid = {
    players: [player], original: new Set([player]), results: [], pathLevels: [0, 0, 0, 0], settings: { isActive: () => false }, area: { add() {} },
    member: () => member, addPoints() {}, scale() {}, pathLevel: () => 0, roomFor: () => raid.room,
  };
  return raid;
}

function akkhaRoom() {
  setup();
  const player = fakePlayer();
  const raid = raidStub(player);
  const room = new Akkha._test.AkkhaRoom(raid, Shared.ROOMS.HET_BOSS);
  raid.room = room;
  const queue = [];
  room.spawn = () => fakeNpc();
  room.despawn = () => {};
  room.setObject = () => {};
  room.setHourglass = () => {};
  room.openBossHud = () => {};
  room.graphic = () => {};
  room.later = (ticks, action) => queue.push({ ticks, action });
  room.repeat = () => {};
  room.roomPlayers = () => [player];
  room.challengePlayers = () => [player];
  const runLater = () => { for (const entry of queue.splice(0)) entry.action(); };
  room.build();
  return { room, player, runLater };
}

test('Akkha roams with the route finder before the challenge and stops roaming when it starts', () => {
  const { room } = akkhaRoom();
  assert.ok(room.akkha.flags.includes('combat:smart-pathing'));
  assert.deepEqual(room.akkha.radius, [14]);
  room.onStart();
  assert.deepEqual(room.akkha.radius, [14, 0]);
  assert.equal(room.akkha.resets, 1, 'the roaming route is dropped');
});

test('living shadows face out from their corners', () => {
  const { room } = akkhaRoom();
  room.spawnShadows(true);
  assert.deepEqual(room.shadows.map((shadow) => shadow.faced[0]),
    [[3694, 5421], [3694, 5394], [3667, 5394], [3667, 5421]]);
});

test('a shielded shadow stays tinted through the memory and loses its bar', () => {
  const { room } = akkhaRoom();
  room.spawnShadows(true);
  for (const shadow of room.shadows) shadow.__toaShadow.immune = false;
  room.shadowDied(0);
  assert.deepEqual(room.shadows.slice(1).map((shadow) => shadow.removedBars),
    Array(3).fill([Shared.HEALTH_BAR.AKKHA_SHADOW.id]));
  const before = room.shadows[1].tints;
  room.memory = [0];
  room.tickShadows();
  assert.equal(room.shadows[1].tints, before + 1);
});

test('the final stand heals with a heal splat, and Akkha and the fakes face in through a swap', (t) => {
  const { room, runLater } = akkhaRoom();
  t.mock.method(Shared, 'random', () => 0);
  t.mock.method(Shared, 'randomOf', (list) => list[0]);
  room.finalStand();
  runLater();
  runLater();
  const akkha = room.akkha;
  assert.ok(akkha.flags.includes('combat:no-retaliate'));
  assert.deepEqual(akkha.splats, [[akkha.hitpoints, 6, 6]]);
  assert.deepEqual(akkha.faced.at(-1), [3679, 5406]);
  assert.deepEqual(room.fakes.map((fake) => fake?.faced.at(-1)),
    [undefined, [3679, 5409], [3682, 5409], [3682, 5406]]);

  const fake = room.fakes[1];
  room.finalHit(100);
  assert.equal(fake.animations.at(-1), akkha.animations.at(-1), 'both vanish');
  runLater();
  assert.deepEqual(akkha.faced.at(-1), [3679, 5409]);
  assert.deepEqual(fake.faced.at(-1), [3679, 5406]);
});

test('ranged and magic are heard, and magic seen, when the projectile lands', (t) => {
  const { room, player, runLater } = akkhaRoom();
  t.mock.method(Shared, 'tileProjectile', () => 1);
  room.landStyled = () => {};
  room.volley(true);
  runLater();
  const [sound] = player.sent.filter(([key]) => key === 'sendSound' || key === 'sendSoundEffect');
  assert.ok(sound?.includes(30), 'the sound waits 30 client cycles');
  assert.equal(player.graphics.length, 1);
  assert.equal(player.graphics[0].getId(), 2254);
});

test("the pick's hit on Het's seal is the miner's own", () => {
  setup();
  const player = fakePlayer();
  player.getSkillManager = () => ({ getCurrentLevel: () => 99 });
  const room = new Het._test.HetPuzzleRoom(raidStub(player), Shared.ROOMS.HET_PUZZLE);
  room.isStarted = () => true;
  room.later = () => {};
  room.sealHealth = 100;
  room.seal = fakeNpc();
  room.hitSeal(player, { key: 'DRAGON' });
  assert.equal(room.seal.queued.length, 1);
  assert.ok(room.seal.queued[0].getSource() === player);
});

test("thralls leave Het's seal alone", () => {
  setup();
  const player = fakePlayer();
  const room = new Het._test.HetPuzzleRoom(raidStub(player), Shared.ROOMS.HET_PUZZLE);
  const flags = [];
  room.spawn = () => ({ setFlag: (flag) => flags.push(flag), getMovementQueue: () => ({ setBlockMovement() {} }) });
  room.setObject = () => {};
  room.later = () => {};
  const bar = Shared.setHealthBar;
  Shared.setHealthBar = () => {};
  try {
    room.build();
  } finally {
    Shared.setHealthBar = bar;
  }
  assert.ok(flags.includes('combat:thralls-ignore'));
});

test('a scaled NPC shows a combat level that rises with the raid level, path and invocations', () => {
  setup();
  const definition = NpcDefinition.forId(11790);
  const shown = (raidLevel, activeCount, path) => {
    let level;
    const raid = Object.create(State.Raid.prototype);
    Object.defineProperty(raid, "settings", { value: { raidLevel, activeCount } });
    Object.defineProperty(raid, "original", { value: new Set([{}]) });
    raid.showCombatLevel({
      getCurrentDefinition: () => definition,
      setTypeCustomisation: (change) => { level = change.combatLevel; },
    }, path);
    return level;
  };
  assert.equal(shown(0, 0, 0), definition.getCombatLevel(), 'unscaled at raid level 0');
  assert.ok(shown(290, 22, 0) > definition.getCombatLevel() * 1.6);
  assert.ok(shown(290, 22, 4) > shown(290, 22, 0));
});
