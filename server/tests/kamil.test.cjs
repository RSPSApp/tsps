// Kamil (Desert Treasure I, Nightmare Zone): sword melee and an ice spell that encases and hits 5.
// Unit checks on the method; tests/kamil-engine.test.cjs runs the fight through the real engine.
process.env.DISABLE_PLAYER_BOTS = '1';
const assert = require('node:assert/strict');
const path = require('node:path');
const { before, test } = require('node:test');
require('../dist/Server').Server.installProductionPathResolver();
const { PluginManager } = require('../dist/plugins/PluginManager');
const { Player } = require('../dist/game/entity/impl/player/Player');
const { PlayerSession } = require('../dist/net/PlayerSession');
const Kamil = require('../plugins/npcs/Kamil.plugin');
const { KAMIL_IDS } = Kamil._test;
let core, index = 7100;
before(async () => {
  await require('../dist/game/cache/CachePipeline').CachePipeline.initialize(path.resolve(__dirname, '..'));
  new (require('../dist/game/definition/loader/impl/NpcDefinitionLoader').NpcDefinitionLoader)().load();
  core = PluginManager.getCoreApi();
  core.RegionManager.init(); core.RegionManager.loadMapFiles(3222, 3218);
  Kamil.register(PluginManager.createApi('KamilTest'));
});

function actors(t, id = KAMIL_IDS.quest, at = [3223, 3218]) {
  const channel = { kind: 'test', remoteAddress: '127.0.0.1', isOpen: () => true, send: () => true, close() {}, onData() {}, onError() {}, onClose() {} };
  const player = new Player(new PlayerSession(channel));
  player.setIndex(index++); player.setUsername('KamilTest' + player.getIndex());
  player.setRights(core.PlayerRights.NONE); player.setRegistered(true);
  player.setAttribute('bot-skip-persistence', true);
  player.setLocation(new core.Location(3222, 3218)); player.setNeedsPlacement(false);
  player.getSkillManager().setMaxLevel(core.Skill.HITPOINTS, 99); player.setHitpoints(99);
  const npc = PluginManager.spawnNpc({ id, x: at[0], y: at[1], z: 0, wanderRadius: 0 });
  assert.ok(npc?.isRegistered()); npc.setNeedsPlacement(false);
  npc.getCombat().setTarget?.(player);
  t.after(() => {
    player.setRegistered(false); core.TaskManager.cancelTasks(player.getIndex());
    npc.getCombat().getHitQueue().clear(); PluginManager.removeNpc(npc);
  });
  return { player, npc };
}

function withRandom(t, value) {
  t.mock.method(Math, 'random', () => value);
}

test('every Kamil uses the plugin method, attacking every 4 ticks', t => {
  for (const id of Object.values(KAMIL_IDS)) {
    const { npc } = actors(t, id);
    const method = core.CombatFactory.getMethod(npc);
    assert.equal(method.constructor.name, 'KamilCombat', `npc ${id}`);
    assert.equal(method.attackSpeed(npc), 4);
  }
});

test('out of melee range he always casts: "Sallamakar Ro!", no animation, one always-landing hit of exactly 5 two ticks later', t => {
  const { player, npc } = actors(t, KAMIL_IDS.quest, [3225, 3218]);
  withRandom(t, 0.99);
  const chat = [];
  t.mock.method(npc, 'forceChat', line => { chat.push(line); return npc; });
  const animations = [];
  t.mock.method(npc, 'performAnimation', a => { animations.push(a); return npc; });
  const method = core.CombatFactory.getMethod(npc);
  for (let i = 0; i < 30; i++) {
    for (const key of [core.TimerKey.STUN, core.TimerKey.STUN_IMMUNITY]) player.getTimers().cancel(key);
    method.start(npc, player);
    assert.equal(method.type(), core.CombatType.MAGIC);
    const hits = method.hits(npc, player);
    assert.equal(hits.length, 1);
    assert.equal(hits[0].isAccurate(), true);
    assert.equal(hits[0].getTotalDamage(), 5);
    assert.equal(hits[0].getDelay(), 2);
  }
  assert.ok(chat.length === 30 && chat.every(line => line === 'Sallamakar Ro!'));
  assert.deepEqual(animations, []);
});

test('beside him he swings his sword for up to his melee max hit (23; 43 hard)', t => {
  for (const [id, max] of [[KAMIL_IDS.quest, 23], [KAMIL_IDS.nightmareZoneHard, 43]]) {
    const { player, npc } = actors(t, id);
    assert.equal(npc.getDefinition().getMaxHit(), max);
    withRandom(t, 0.99);
    const method = core.CombatFactory.getMethod(npc);
    method.start(npc, player);
    assert.equal(method.type(), core.CombatType.MELEE);
    const hits = method.hits(npc, player);
    assert.equal(hits.length, 1);
    assert.ok(hits[0].getTotalDamage() <= max);
    t.mock.restoreAll();
  }
});

test('diagonal is not melee range', t => {
  const { player, npc } = actors(t, KAMIL_IDS.quest, [3223, 3219]);
  assert.equal(Kamil._test.inMeleeRange(npc, player), false);
  player.setLocation(new core.Location(3223, 3218));
  assert.equal(Kamil._test.inMeleeRange(npc, player), true);
});

test('the cast encases the player at once: stunned (no moving, attacking or eating), frozen graphic and message, no teleport', t => {
  const { player, npc } = actors(t, KAMIL_IDS.quest, [3225, 3218]);
  const graphics = [];
  t.mock.method(player, 'performGraphic', g => graphics.push([g.id, g.delay]));
  const messages = [];
  t.mock.method(player, 'sendMessage', m => messages.push(m));
  const method = core.CombatFactory.getMethod(npc);
  method.start(npc, player);
  assert.deepEqual(graphics, [[369, 10]]);
  assert.deepEqual(messages, ["You've been frozen!"]);
  assert.equal(player.getTimers().has(core.TimerKey.STUN), true);
  assert.equal(player.getTimers().getTicks(core.TimerKey.STUN), Kamil._test.ENCASED_TICKS);
  assert.equal(Kamil._test.encased(player), true);
  const restriction = { player, destination: new core.Location(3222, 3222), allow: null };
  PluginManager.emitCustomEvent('teleport:can-start', restriction);
  assert.equal(restriction.allow, false);
  const [hit] = method.hits(npc, player);
  assert.equal(hit.getHandleAfterHitEffects(), false, 'the hit itself carries nothing');
});

test('the teleport refusal ends with the encasing', t => {
  const { player } = actors(t);
  player.setAttribute(Kamil._test.ENCASED_ATTRIBUTE, core.World.getProcessCycle() - 1);
  const restriction = { player, destination: new core.Location(3222, 3222), allow: null };
  PluginManager.emitCustomEvent('teleport:can-start', restriction);
  assert.equal(restriction.allow, null);
});

test('a stuck Kamil who cannot hit his target teleports to the free side beside them nearest him', t => {
  const { player, npc } = actors(t, KAMIL_IDS.quest, [3226, 3218]);
  player.setLocation(new core.Location(3222, 3218));
  npc.getCombat().setAttackDelay(0);
  t.mock.method(core.CombatRange, 'canReach', () => true);
  assert.equal(Kamil._test.teleportIfStuck(npc), false, 'he can hit them: he stays');
  t.mock.restoreAll();
  t.mock.method(core.CombatRange, 'canReach', () => false);
  npc.getCombat().setAttackDelay(2);
  assert.equal(Kamil._test.teleportIfStuck(npc), false, 'not until his attack is due');
  npc.getCombat().setAttackDelay(0);
  const expected = Kamil._test.landingTile(npc, player);
  assert.ok(expected, 'a free tile beside the player');
  assert.equal(Math.abs(expected.getX() - 3222) + Math.abs(expected.getY() - 3218), 1, 'a side, not a corner');
  assert.equal(Kamil._test.teleportIfStuck(npc), true);
  assert.ok(npc.getLocation().equals(expected), `landed at ${npc.getLocation()}`);
});

test('a target beyond his spell reach is not teleported to', t => {
  const { player, npc } = actors(t, KAMIL_IDS.quest, [3235, 3218]);
  player.setLocation(new core.Location(3222, 3218));
  npc.getCombat().setAttackDelay(0);
  t.mock.method(core.CombatRange, 'canReach', () => false);
  assert.equal(Kamil._test.teleportIfStuck(npc), false);
  assert.equal(npc.getLocation().getX(), 3235);
});
