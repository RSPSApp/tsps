// Kamil through the real engine: every plugin, the Ice Path map, the quest's own spawn (Desert
// Treasure I raises him when the player walks past the central boulder) and World.process() ticks.
// The cast is checked against the reviewer's reading of the live quest fight (rsprox local 1002618,
// rev 243): see the header of plugins/npcs/Kamil.plugin.js.
//
// Run after `yarn build`: node --test tests/kamil-engine.test.cjs
process.env.DISABLE_PLAYER_BOTS = '1';
const assert = require('node:assert/strict');
const path = require('node:path');
const { before, after, test } = require('node:test');
require('../dist/Server').Server.installProductionPathResolver();
const { CachePipeline } = require('../dist/game/cache/CachePipeline');
const { PluginManager: PM } = require('../dist/plugins/PluginManager');
const { Player } = require('../dist/game/entity/impl/player/Player');
const { PlayerSession } = require('../dist/net/PlayerSession');
const QuestRuntime = require('../plugins/quests/QuestRuntime');
const Kamil = require('../plugins/npcs/Kamil.plugin');

const KAMIL = 3458;
const SPAWN = [2853, 3760];
/** Where the quest raises him, nine ticks after its message. */
const QUEST_SPAWN = [2856, 3756];
/** South of the central boulder (2853,3757): no straight line to Kamil's spawn. */
const BEHIND_ROCK = [2853, 3754];
let core, quest, serial = 0;

before(async () => {
  await CachePipeline.initialize(path.resolve(__dirname, '..'));
  PM.loadFromDirectory(path.resolve(__dirname, '../plugins'));
  core = PM.getCoreApi();
  core.ObjectDefinition.init();
  core.RegionManager.init();
  core.RegionManager.loadMapFiles(2853, 3757);
  PM.emitServerStartup({});
  quest = QuestRuntime.getRegisteredQuests().find(({ key }) => key === 'desert_treasure_i');
  assert.ok(quest);
});
after(() => PM.emitServerShutdown({}));

/** A registered player at (x, y) who records what the client is sent. */
function player(t, [x, y], stage = null) {
  const channel = { kind: 'test', remoteAddress: '127.0.0.1', isOpen: () => true,
    send: () => true, close() {}, onData() {}, onError() {}, onClose() {} };
  const p = new Player(new PlayerSession(channel));
  const name = `kamileng${++serial}`;
  p.setUsername(name);
  p.setLongUsername(core.Misc.stringToLongBigInt(name));
  p.setAttribute('bot-skip-persistence', true);
  p.setAutoRetaliate(false);
  p.getSession().setPlayer(p);
  assert.equal(core.World.getPlayers().add(p), true);
  for (const skill of [core.Skill.HITPOINTS, core.Skill.PRAYER, core.Skill.DEFENCE]) {
    p.getSkillManager().setMaxLevels(skill, 99, false).setCurrentLevels(skill, 99, false);
  }
  p.setHitpoints(99);
  if (stage != null) quest.setStage(p, stage);
  const log = [];
  p.log = log;
  const sender = p.getPacketSender();
  sender.sendMessage = (text) => { log.push({ message: String(text) }); return sender; };
  sender.sendAreaSound = (id, sx, sy) => { log.push({ sound: id, at: [sx, sy] }); return sender; };
  sender.sendGraphic = (graphic, at) => { log.push({ mapGraphic: graphic.id, delay: graphic.delay, at: [at.getX(), at.getY()] }); return sender; };
  sender.sendProjectile = (from, to, _offset, end, id, startHeight, endHeight, _lockon, start) => {
    log.push({ projectile: id, from: [from.getX(), from.getY()], to: [to.getX(), to.getY()], start, end, startHeight, endHeight });
    return sender;
  };
  const graphic = p.performGraphic.bind(p);
  p.performGraphic = (g) => { log.push({ graphic: g.id, delay: g.delay }); return graphic(g); };
  p.moveTo(new core.Location(x, y, 0));
  p.setNeedsPlacement(false);
  t.after(() => {
    for (const npc of [...core.World.getNpcs()].filter(n => n?.getId?.() === KAMIL)) PM.removeNpc(npc);
    core.TaskManager.cancelTasks(p);
    core.TaskManager.cancelTasks(p.getIndex());
    core.World.getPlayers().remove(p);
  });
  return p;
}

/** Kamil spawned as the quest does (owned by the player, no wandering), with his animations logged. */
function spawnKamil(p, [x, y] = SPAWN) {
  const npc = PM.spawnNpc({ id: KAMIL, x, y, z: 0, owner: p, ownerOnly: true, wanderRadius: 0 });
  assert.ok(npc?.isRegistered());
  watch(npc);
  return npc;
}

function watch(npc) {
  npc.animations = [];
  const animate = npc.performAnimation.bind(npc);
  npc.performAnimation = (a) => { npc.animations.push(a.getId?.() ?? a.id); return animate(a); };
  return npc;
}

const kamilOf = (p) => [...core.World.getNpcs()].find(n => n?.getId?.() === KAMIL && n.isRegistered());
const tileOf = (m) => [m.getLocation().getX(), m.getLocation().getY()];
const beside = (a, b) => Math.abs(tileOf(a)[0] - tileOf(b)[0]) + Math.abs(tileOf(a)[1] - tileOf(b)[1]) === 1;

/** Runs world ticks, calling `each(tick)` after each one; returns the tick `until` first held, or null. */
function run(count, each = () => {}, until = null) {
  for (let i = 0; i < count; i++) {
    core.World.process();
    each(i);
    if (until?.(i)) return i;
  }
  return null;
}

/** The ticks (relative to the loop) on which `p` was sent "You've been frozen!". */
function frozenTicks(p, count, each = () => {}) {
  const ticks = [];
  run(count, (i) => {
    if (p.log.splice(0).some(e => e.message === Kamil._test.FROZEN_MESSAGE)) ticks.push(i);
    each(i);
  });
  return ticks;
}

function pinRandom(t, value) {
  t.mock.method(Math, 'random', () => value);
}

test('the rock: Kamil walks up to it, then teleports beside the player and keeps attacking every 4 ticks', (t) => {
  // The reviewer's repro: his attack 4 ticks away, so he starts walking before it is due and a
  // checkpoint stays queued while the rock refuses his step.
  pinRandom(t, 0.99); // beside the player: always the sword
  const p = player(t, BEHIND_ROCK);
  const npc = spawnKamil(p);
  core.World.process();
  npc.getCombat().attack(p);
  npc.getCombat().setAttackDelay(4);
  let teleported = null;
  const swings = [];
  run(20, (i) => {
    if (teleported == null && beside(npc, p)) teleported = i;
    if (npc.animations.splice(0).includes(Kamil._test.ATTACK_ANIMATION)) swings.push(i);
  });
  assert.notEqual(teleported, null, `he teleported (at ${tileOf(npc)})`);
  assert.ok(teleported <= 6, `he didn't stand at the rock (teleported on tick ${teleported})`);
  assert.equal(npc.getCombat().getTarget(), p, 'he kept his target');
  assert.equal(swings[0], teleported + 1, `he attacks the tick after the teleport (swings ${swings})`);
  assert.deepEqual(swings.slice(1, 4), [swings[0] + 4, swings[0] + 8, swings[0] + 12], 'and every 4 ticks after');
});

test('the rock mid-fight: the player steps west behind it and Kamil comes round within an attack', (t) => {
  pinRandom(t, 0.99);
  const p = player(t, [2856, 3755]);
  const npc = spawnKamil(p);
  core.World.process();
  npc.getCombat().attack(p);
  run(6);
  // Clicking again whenever a freeze stopped the walk.
  const rock = new core.Location(2853, 3755, 0);
  const hidden = run(20, () => {
    if (!p.getLocation().equals(rock) && p.getMovementQueue().size() === 0) p.getMovementQueue().requestWalk(rock);
  }, () => p.getLocation().equals(rock));
  assert.notEqual(hidden, null, 'the player reached the rock');
  npc.animations.length = 0;
  const found = run(8, () => {}, () => beside(npc, p));
  assert.notEqual(found, null, `Kamil came beside the player (at ${tileOf(npc)})`);
  const swings = [];
  run(9, (i) => { if (npc.animations.splice(0).length) swings.push(i); });
  assert.equal(npc.getCombat().getTarget(), p);
  assert.ok(swings.length >= 2, `and kept attacking (${swings})`);
});

test('the rock, reached through the quest: raised past the boulder, he finds a player who hides behind it', (t) => {
  pinRandom(t, 0.99);
  const p = player(t, [2860, 3757], 11);
  assert.notEqual(run(15, () => {}, () => kamilOf(p)), null, 'the quest raised Kamil');
  const npc = kamilOf(p);
  // He takes his first step in on the tick he appears.
  assert.ok(tileOf(npc).every((at, axis) => Math.abs(at - QUEST_SPAWN[axis]) <= 1), `he rose by the boulder (at ${tileOf(npc)})`);
  watch(npc);
  // The player runs behind the rock: clicks again whenever a freeze stopped the walk.
  const hide = new core.Location(...BEHIND_ROCK, 0);
  const reached = run(40, () => {
    if (!p.getLocation().equals(hide) && p.getMovementQueue().size() === 0) p.getMovementQueue().requestWalk(hide);
  }, () => p.getLocation().equals(hide));
  assert.notEqual(reached, null, 'the player got behind the rock');
  const hp = p.getHitpoints();
  const found = run(15, () => {}, () => beside(npc, p));
  assert.notEqual(found, null, `Kamil came beside the player (at ${tileOf(npc)})`);
  run(10);
  assert.equal(npc.getCombat().getTarget(), p);
  assert.ok(p.getHitpoints() < hp || npc.animations.length > 0, 'and fought on');
});

test('a cast: no animation, frozen at once at any distance, ice on the player\'s tile, one hit of exactly 5 two ticks later', (t) => {
  for (const distance of [2, 9]) {
    const p = player(t, [2860, 3760 - distance]);
    const npc = spawnKamil(p, [2860, 3760]);
    core.World.process();
    p.log.length = 0;
    npc.getCombat().attack(p);
    npc.getCombat().setAttackDelay(0);
    const hp = p.getHitpoints();
    let cast = null, hit = null;
    const hitpoints = [];
    run(8, (i) => {
      hitpoints.push(p.getHitpoints());
      if (cast == null && p.log.some(e => e.message === Kamil._test.FROZEN_MESSAGE)) cast = i;
      if (hit == null && p.getHitpoints() < hp) hit = i;
    }, (i) => i >= (cast ?? 99) + 3);
    assert.notEqual(cast, null, `cast at ${distance} tiles`);
    assert.deepEqual(npc.animations, [], 'no animation on a cast');
    const tile = tileOf(p);
    const castLog = p.log.filter(e => e.projectile || e.mapGraphic || e.sound || e.graphic);
    assert.deepEqual(castLog.filter(e => e.projectile), Array(4).fill({ projectile: 353, from: tile, to: tile, start: 0, end: 20, startHeight: 0, endHeight: 0 }));
    assert.deepEqual(castLog.filter(e => e.mapGraphic), [{ mapGraphic: 359, delay: 1, at: tile }]);
    assert.deepEqual(castLog.filter(e => e.sound), [{ sound: 172, at: tile }]);
    assert.deepEqual(castLog.filter(e => e.graphic), [{ graphic: 369, delay: 10 }]);
    assert.equal(hit, cast + 2, `the hit lands 2 ticks after the cast at ${distance} tiles`);
    assert.equal(hp - hitpoints[hit], 5, 'always 5');
    PM.removeNpc(npc);
  }
});

test('held 2 ticks: walk clicks move the player from T+3', (t) => {
  const p = player(t, [2860, 3754]);
  const npc = spawnKamil(p, [2860, 3760]);
  core.World.process();
  npc.getCombat().attack(p);
  npc.getCombat().setAttackDelay(0);
  const away = new core.Location(2866, 3752, 0);
  let cast = null, moved = null;
  let at = p.getLocation().clone();
  run(10, (i) => {
    if (cast == null && p.log.some(e => e.message === Kamil._test.FROZEN_MESSAGE)) { cast = i; at = p.getLocation().clone(); }
    else if (cast != null && moved == null && !p.getLocation().equals(at)) moved = i;
    // A click every tick after the cast, as a player trying to get away would.
    if (cast != null && moved == null) p.getMovementQueue().requestWalk(away);
  }, () => moved != null);
  assert.notEqual(cast, null);
  assert.equal(moved, cast + 3, 'first step on T+3');
  assert.equal(Kamil._test.encased(p), false, 'teleports allowed again');
});

test('Protect from Magic: 0 damage, still frozen', (t) => {
  const p = player(t, [2860, 3754]);
  const { PrayerHandler } = require('../dist/game/content/PrayerHandler');
  p.getPrayerActive()[PrayerHandler.PROTECT_FROM_MAGIC] = true;
  const npc = spawnKamil(p, [2860, 3760]);
  core.World.process();
  npc.getCombat().attack(p);
  npc.getCombat().setAttackDelay(0);
  const hp = p.getHitpoints();
  const frozen = frozenTicks(p, 4);
  assert.equal(frozen.length, 1, 'frozen');
  assert.equal(PrayerHandler.isActivated(p, PrayerHandler.PROTECT_FROM_MAGIC), true);
  assert.equal(p.getHitpoints(), hp, 'the hit is blocked');
});

test('beside him he swings his sword (animation 391) and casts the rest of the time', (t) => {
  const p = player(t, [2860, 3754]);
  const npc = spawnKamil(p, [2860, 3755]);
  core.World.process();
  pinRandom(t, 0.99);
  npc.getCombat().attack(p);
  npc.getCombat().setAttackDelay(0);
  const frozen = frozenTicks(p, 9);
  assert.deepEqual(frozen, [], 'no cast');
  assert.ok(npc.animations.filter(a => a === Kamil._test.ATTACK_ANIMATION).length >= 2, `swings ${npc.animations}`);
  t.mock.restoreAll();
  pinRandom(t, 0);
  npc.animations.length = 0;
  assert.ok(frozenTicks(p, 9).length >= 2, 'casts');
  assert.deepEqual(npc.animations, []);
});
