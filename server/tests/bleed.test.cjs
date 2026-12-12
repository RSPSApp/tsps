// Run after `yarn build`: node --test tests/bleed.test.cjs
// The shared bleed (plugins/combat/Bleed.plugin.js) on a real player with every plugin loaded.
const assert = require('node:assert/strict');
const path = require('node:path');
const { before, after, test } = require('node:test');

require('../dist/Server').Server.installProductionPathResolver();
const { PluginManager: PM } = require('../dist/plugins/PluginManager');
const { Player } = require('../dist/game/entity/impl/player/Player');
const { PlayerSession } = require('../dist/net/PlayerSession');
const { ItemActionPacketListener } = require('../dist/net/packet/impl/ItemActionPacketListener');
const { Inventory } = require('../dist/game/model/container/impl/Inventory');

const START = '<col=ff3045>You have started bleeding!';
const TILE = [3222, 3218, 0];
let core;
let nextIndex = 9700;

before(async () => {
  await require('../dist/game/cache/CachePipeline').CachePipeline.initialize(path.resolve(__dirname, '..'));
  PM.loadFromDirectory(path.resolve(__dirname, '../plugins'));
  core = PM.getCoreApi();
  core.RegionManager.init();
  PM.emitServerStartup({});
});
after(() => PM.emitServerShutdown({}));

function tick(n = 1) {
  for (let i = 0; i < n; i++) core.World.process();
}

function fixture(t) {
  const channel = {
    kind: 'test', remoteAddress: '127.0.0.1', isOpen: () => true, send: () => true,
    close() {}, onData() {}, onError() {}, onClose() {},
  };
  const player = new Player(new PlayerSession(channel));
  player.setIndex?.(nextIndex);
  player.setUsername(`bleed${nextIndex++}`);
  player.setAttribute('bot-skip-persistence', true);
  for (const skill of core.Skill.values()) player.getSkillManager().setCurrentLevels(skill, 99).setMaxLevel(skill, 99);
  player.setHitpoints(99);
  player.setLocation(new core.Location(...TILE));
  assert.equal(core.World.getPlayers().add(player), true);
  player.setNeedsPlacement(false);
  player.getMovementQueue().setBlockMovement(true);
  const now = () => core.World.getProcessCycle();
  const messages = [], hits = [], sounds = [];
  t.mock.method(player, 'sendMessage', (text) => messages.push([now(), text]));
  const addTickHit = player.addTickHit.bind(player);
  t.mock.method(player, 'addTickHit', (hit) => {
    hits.push([now(), hit.getDamage(), hit.getSplatType(true)]);
    addTickHit(hit);
  });
  const sender = player.getPacketSender();
  const sound = sender.sendSound.bind(sender);
  t.mock.method(sender, 'sendSound', (id, volume, delay) => (sounds.push([now(), id]), sound(id, volume, delay)));
  t.after(() => {
    PM.emitCustomEvent('combat:clear-bleed', { target: player });
    core.TaskManager.cancelTasks(player.getIndex());
    if (player.isRegistered()) core.World.getPlayers().removes(player);
    tick();
  });
  tick();
  return { player, messages, hits, sounds, now };
}

function bleed(f, damage = 3, onDamage = undefined) {
  const request = { target: f.player, damage, onDamage };
  PM.emitCustomEvent('combat:bleed', request);
  return request;
}

const bleedHits = (f) => f.hits.filter(([, , splat]) => splat === 67);
const step = (f, dx) => {
  const at = f.player.getLocation();
  f.player.setLocation(new core.Location(at.getX() + dx, at.getY(), at.getZ()));
};

test('a bleed starts with the line and synth 7081, then hits (hitmark 67) 6, 11 and 16 ticks on while standing still', (t) => {
  const f = fixture(t);
  const credited = [];
  const start = f.now();
  assert.equal(bleed(f, 3, (amount) => credited.push(amount)).applied, true);
  assert.deepEqual(f.messages, [[start, START]]);
  assert.deepEqual(f.sounds.filter(([, id]) => id === 7081), [[start, 7081]]);
  tick(20);
  assert.deepEqual(bleedHits(f), [6, 11, 16].map((offset) => [start + offset, 3, 67]), 'rsprox 3285, 1156, 4190: T+6, T+11, T+16');
  assert.deepEqual(credited, [3, 3, 3], 'each hit is credited to its source');
  assert.equal(f.player.getHitpoints(), 90);
  assert.deepEqual(f.messages.map(([, text]) => text), [START], 'nothing is said when it ends');
});

test('running adds a hit two ticks after each tick run, at most one a tick and none after the 16th (real movement)', (t) => {
  const f = fixture(t);
  const p = f.player;
  p.getMovementQueue().setBlockMovement(false);
  p.setRunning(true);
  const steps = [];
  const set = p.setLocation.bind(p);
  t.mock.method(p, 'setLocation', (loc) => (steps.push(f.now()), set(loc)));
  const start = f.now();
  bleed(f, 1);
  tick(3);
  p.getMovementQueue().requestWalk(new core.Location(TILE[0] - 8, TILE[1], 0), true);
  tick(18);
  const perTick = new Map();
  for (const at of steps) perTick.set(at, (perTick.get(at) ?? 0) + 1);
  const ran = [...perTick].filter(([, n]) => n >= 2).map(([at]) => at - start);
  assert.ok(ran.length >= 3, `the player ran (${ran})`);
  const expected = [...new Set([6, 11, 16, ...ran.map((at) => at + 2)])].filter((at) => at <= 16).sort((x, y) => x - y);
  assert.deepEqual(bleedHits(f).map(([at]) => at - start), expected, 'rsprox: all 32 extra hits up to the 16th tick come two ticks after a run tick');
});

test('a teleport adds no hit and the bleed goes on; a bot counts a two-tile step as a run', (t) => {
  const f = fixture(t);
  const start = f.now();
  bleed(f, 2);
  tick(1);
  step(f, 2); // a two-tile move that is no run (a knockback, an agility jump)
  tick(2);
  step(f, 40); // a teleport
  tick(17);
  assert.deepEqual(bleedHits(f).map(([at]) => at - start), [6, 11, 16]);

  const bot = fixture(t);
  t.mock.method(bot.player, 'isPlayerBot', () => true);
  const botStart = bot.now();
  const move = (dx, dy = 0, dz = 0) => {
    const at = bot.player.getLocation();
    bot.player.setLocation(new core.Location(at.getX() + dx, at.getY() + dy, at.getZ() + dz));
  };
  bleed(bot, 2);
  tick(1);
  move(1); // two walking steps on two ticks: no run
  tick(1);
  move(1);
  tick(5);
  move(2); // a run step: seen at 8, hit at 9
  tick(2);
  move(1, 1); // a diagonal walking step
  tick(1);
  move(2, 0, 1); // two tiles onto another plane
  tick(2);
  move(40); // a teleport
  tick(2);
  move(2); // seen at 15, its hit falls on the scheduled 16: one hit a tick
  tick(1);
  move(2); // seen at 16, after which nothing hits
  tick(4);
  assert.deepEqual(bleedHits(bot).map(([when]) => when - botStart), [6, 9, 11, 16]);
});

test('a new bleed while one runs starts nothing: no line or sound, the first schedule and damage go on (rsprox 1156, 3285)', (t) => {
  const f = fixture(t);
  const first = f.now();
  bleed(f, 1);
  tick(4);
  assert.equal(bleed(f, 5).applied, undefined, 'not applied');
  tick(13);
  assert.deepEqual(f.messages.map(([at, text]) => [at - first, text]), [[0, START]]);
  assert.deepEqual(f.sounds.filter(([, id]) => id === 7081).map(([at]) => at - first), [0]);
  assert.deepEqual(bleedHits(f), [6, 11, 16].map((offset) => [first + offset, 1, 67]));
  // Once it has ended, a new one starts again.
  const second = f.now();
  assert.equal(bleed(f, 5).applied, true);
  tick(7);
  assert.deepEqual(f.messages.map(([at]) => at), [first, second]);
  assert.deepEqual(bleedHits(f).at(-1), [second + 6, 5, 67]);
});

test("a new bleed on the old one's last tick starts, even from a task that runs before the bleed's (rsprox 4190 t4909)", (t) => {
  const f = fixture(t);
  const start = f.now();
  const results = [];
  // Like Vardorvis's and the Enforcer's fight tasks: queued before the bleed, so it runs first each tick.
  const cutter = new (class extends core.Task {
    constructor() { super(1, null, false); }
    execute() { if ([15, 16].includes(f.now() - start)) results.push(bleed(f, 7).applied); }
  })();
  core.TaskManager.submit(cutter);
  bleed(f, 1);
  tick(23);
  cutter.stop();
  assert.deepEqual(results, [undefined, true], 'the cut on 15 starts nothing, the cut on 16 a new bleed');
  assert.deepEqual(f.messages.map(([at]) => at - start), [0, 16]);
  assert.deepEqual(bleedHits(f).map(([at, damage]) => [at - start, damage]), [[6, 1], [11, 1], [16, 1], [22, 7]]);
});

test('logout ends it, and none starts on a logged-out or dead player', (t) => {
  const { bleeds } = require('../plugins/combat/Bleed.plugin.js')._test;
  const f = fixture(t);
  bleed(f, 3);
  tick(3);
  core.World.getPlayers().removes(f.player);
  tick(1);
  assert.equal(bleeds.has(f.player), false, 'the bleed is gone after logout');
  assert.equal(bleed(f, 3).applied, undefined, 'logged out');

  const dead = fixture(t);
  dead.player.setHitpoints(0);
  assert.equal(bleed(dead, 3).applied, undefined, 'dead');
  assert.deepEqual([...dead.messages, ...dead.sounds.filter(([, id]) => id === 7081)], [], 'no line or sound');
  assert.equal(f.messages.length, 1, 'only the first line');
});

test('a bleed ends on death', (t) => {
  const f = fixture(t);
  bleed(f, 3);
  tick(3);
  f.player.setHitpoints(0);
  tick(16);
  assert.deepEqual(bleedHits(f), []);
});

test('combat:clear-bleed ends it silently and says whether one was stopped', (t) => {
  const f = fixture(t);
  const idle = { target: f.player, cleared: false };
  PM.emitCustomEvent('combat:clear-bleed', idle);
  assert.equal(idle.cleared, false, 'nothing to stop');
  bleed(f, 3);
  tick(7);
  const cure = { target: f.player, cleared: false };
  PM.emitCustomEvent('combat:clear-bleed', cure);
  assert.equal(cure.cleared, true);
  tick(15);
  assert.equal(bleedHits(f).length, 1, 'only the hit before the cure');
  assert.deepEqual(f.messages.map(([, text]) => text), [START]);
});

test("combat:clear-bleed also ends Morrigan's javelin bleed task", (t) => {
  const f = fixture(t);
  const key = {};
  let ran = 0;
  core.TaskManager.submit(new (class extends core.Task {
    constructor() { super(1, key, false); }
    execute() { ran++; }
  })());
  f.player.setAttribute('combat:bleed:task-key', key);
  const cure = { target: f.player, cleared: false };
  PM.emitCustomEvent('combat:clear-bleed', cure);
  assert.equal(cure.cleared, true);
  assert.equal(f.player.getAttribute('combat:bleed:task-key'), null);
  tick(3);
  assert.equal(ran, 0, 'the javelin task is cancelled');
});

test('a haemostatic dressing cures bleed, heals 5 only when it stopped one and loses a dose (Wiki)', (t) => {
  const f = fixture(t);
  const I = core.ItemIdentifiers;
  const inventory = f.player.getInventory();
  const apply = (itemId) =>
    ItemActionPacketListener.handleAction(f.player, Inventory.INTERFACE_ID, itemId, inventory.getSlotForItemId(itemId), 1, 'Apply');
  inventory.add(new core.Item(I.HAEMOSTATIC_DRESSING_4_, 1), true);
  f.player.setHitpoints(80);
  bleed(f, 3);
  tick(1);
  const slot = inventory.getSlotForItemId(I.HAEMOSTATIC_DRESSING_4_);
  PM.emitItemAction({ player: f.player, interfaceId: Inventory.INTERFACE_ID, item: inventory.get(slot),
    itemId: I.HAEMOSTATIC_DRESSING_4_, slot, clickType: 5, handled: false });
  assert.equal(f.player.getHitpoints(), 80, 'another option (Drop) applies nothing');
  assert.equal(apply(I.HAEMOSTATIC_DRESSING_4_), true);
  assert.equal(f.player.getHitpoints(), 85, '+5 for the stopped bleed');
  assert.equal(inventory.getAmount(I.HAEMOSTATIC_DRESSING_4_), 0);
  assert.equal(inventory.getAmount(I.HAEMOSTATIC_DRESSING_3_), 1);
  tick(20);
  assert.deepEqual(bleedHits(f), [], 'cured');

  assert.equal(apply(I.HAEMOSTATIC_DRESSING_3_), true, 'usable while not bleeding');
  assert.equal(f.player.getHitpoints(), 85, 'no heal without a bleed to stop');
  assert.equal(inventory.getAmount(I.HAEMOSTATIC_DRESSING_2_), 1);
  apply(I.HAEMOSTATIC_DRESSING_2_);
  apply(I.HAEMOSTATIC_DRESSING_1_);
  for (const id of [I.HAEMOSTATIC_DRESSING_4_, I.HAEMOSTATIC_DRESSING_3_, I.HAEMOSTATIC_DRESSING_2_, I.HAEMOSTATIC_DRESSING_1_]) {
    assert.equal(inventory.getAmount(id), 0, 'nothing is left after the last dose');
  }
  assert.deepEqual(f.messages.map(([, text]) => text), [START], 'no line for the dressing');
});
