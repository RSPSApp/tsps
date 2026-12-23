// Monkey Madness II, the tortured gorillas that break into the Stronghold (Chapter IV).
// Run after the server build: node --test --test-concurrency=1 tests/mm2-stronghold-native.test.cjs
// Real Player, World, NPC, combat, tasks and movement; the world steps as the server does.
process.env.DISABLE_PLAYER_BOTS = '1';
const assert = require('node:assert/strict');
const path = require('node:path');
const { before, after, test } = require('node:test');
require('../dist/Server').Server.installProductionPathResolver();
const { CachePipeline } = require('../dist/game/cache/CachePipeline');
const { PluginManager: PM } = require('../dist/plugins/PluginManager');
const { Player } = require('../dist/game/entity/impl/player/Player');
const { PlayerSession } = require('../dist/net/PlayerSession');
const { ClientConnection } = require('../dist/net/NetworkBuilder');
const Runtime = require('../plugins/quests/QuestRuntime');

const NIEVE = 7108, GORILLA = 7097, STAGE_KING_TOLD = 120, STAGE_RECRUITED = 140, STAGE_KILLED = 145;
const RECRUIT_LINE = 'Wait, look! Some of those things have broken into the Stronghold! We have to stop them, let\'s go!';
let core, quest, serial = 0;

before(async () => {
  await CachePipeline.initialize(path.resolve(__dirname, '..'));
  PM.loadFromDirectory(path.resolve(__dirname, '../plugins'));
  core = PM.getCoreApi();
  core.RegionManager.init();
  const { NpcDefinitionLoader } = require('../dist/game/definition/loader/impl/NpcDefinitionLoader');
  assert.equal(new NpcDefinitionLoader().load(), true);
  core.RegionManager.loadMapFiles(2440, 3440, 0);
  core.RegionManager.loadMapFiles(2440, 3460, 0);
  PM.emitServerStartup({});
  quest = Runtime.getRegisteredQuests().find(q => q.key === 'monkey_madness_ii');
});
after(() => PM.emitServerShutdown({}));

function tick(n = 1) { for (let i = 0; i < n; i++) core.World.process(); }
function actor(t, stage = STAGE_KING_TOLD, at = [2447, 3443, 0]) {
  const channel = { kind: 'test', remoteAddress: '127.0.0.1', isOpen: () => true,
    send: () => true, close() {}, onData() {}, onError() {}, onClose() {} };
  const session = new PlayerSession(channel), p = new Player(session), c = new ClientConnection(channel);
  c.player = p; session.setPlayer(p); session.setTurnPacketProcessor(() => c.processTurnPackets());
  p.setUsername(`stronghold${++serial}`); p.setLongUsername(core.Misc.stringToLongBigInt(p.getUsername()));
  p.setAttribute('bot-skip-persistence', true);
  assert.equal(core.World.getPlayers().add(p), true);
  for (const skill of [core.Skill.ATTACK, core.Skill.STRENGTH, core.Skill.DEFENCE, core.Skill.HITPOINTS]) {
    p.getSkillManager().setMaxLevels(skill, 99, false).setCurrentLevels(skill, 99, false);
  }
  quest.setStage(p, stage);
  p.moveTo(new core.Location(...at));
  tick(3);
  const f = { p, c };
  t.after(() => {
    PM.emitPlayerLogout({ player: p, username: p.getUsername() });
    for (const npc of [...core.World.getNpcs()]) if (npc?.getOwner?.() === p) PM.removeNpc(npc);
    core.TaskManager.cancelTasks(p); core.TaskManager.cancelTasks(p.getIndex());
    core.World.getPlayers().remove(p);
  });
  return f;
}
const gorillas = f => [...core.World.getNpcs()].filter(n => n?.getId() === GORILLA && n.getOwner() === f.p);
function recruit(f) {
  PM.emitCustomEvent('npc-dialogue:line', { npcId: NIEVE, text: RECRUIT_LINE, player: f.p, playing: { variant: 'chapter-iv-talking-to-nieve' }, step: { npc: RECRUIT_LINE } });
}

test('the tortured gorillas come in at the recorded tile, walk to the player and fight them', async t => {
  const f = actor(t); recruit(f);
  assert.equal(quest.getStage(f.p), STAGE_RECRUITED);
  const first = gorillas(f);
  assert.equal(first.length, 4);
  assert.ok(first.some(g => g.getLocation().getX() === 2438 && g.getLocation().getY() === 3455), 'one comes in at the recorded tile (2438, 3455)');
  const hits = [];
  const observe = PM.createApi('StrongholdObservation');
  observe.onCustomEvent('combat:damage-applied', e => { if (e.target === f.p && gorillas(f).includes(e.hit.getSource?.())) hits.push(e.hit.getDamage()); });
  const near = () => gorillas(f).filter(g => Math.max(Math.abs(g.getLocation().getX() - 2447), Math.abs(g.getLocation().getY() - 3443)) <= 3);
  for (let i = 0; i < 60 && near().length < 4; i++) tick();
  assert.equal(near().length, 4, 'all four have walked up to the player');
  for (let i = 0; i < 60 && !hits.length; i++) tick();
  assert.ok(hits.length > 0, 'and they hit');
});

test('a gorilla beaten in the Stronghold still counts, and the assault ends with the fourth', async t => {
  const f = actor(t); recruit(f);
  for (const g of gorillas(f)) {
    PM.emitNpcDeath({ killer: f.p, npc: g, npcId: GORILLA, location: { x: 2447, y: 3443, z: 0 }, remains: null });
    PM.removeNpc(g);
  }
  assert.equal(quest.getStage(f.p), STAGE_KILLED);
  tick(3);
  assert.equal(gorillas(f).length, 0);
});

test('two players side by side each have their own four, and the other\'s are not theirs to fight', async t => {
  const a = actor(t), b = actor(t, STAGE_KING_TOLD, [2446, 3443, 0]);
  recruit(a); recruit(b);
  assert.equal(gorillas(a).length, 4); assert.equal(gorillas(b).length, 4);
  for (let i = 0; i < 40; i++) tick();
  for (const g of gorillas(a)) assert.equal(g.getOwner(), a.p);
  const close = (g, p) => Math.max(Math.abs(g.getLocation().getX() - p.getLocation().getX()), Math.abs(g.getLocation().getY() - p.getLocation().getY())) <= 4;
  assert.ok(gorillas(a).every(g => close(g, a.p)) && gorillas(b).every(g => close(g, b.p)), 'each walks to its own player');
});

test('a half-way player is only given the gorillas still to be beaten', async t => {
  const f = actor(t, STAGE_KING_TOLD); f.p.setAttribute('quest.monkey_madness_ii.stronghold-kills', 3);
  recruit(f);
  assert.equal(gorillas(f).length, 1);
});

test('a death takes the gorillas away and Nieve brings them again', async t => {
  const f = actor(t); recruit(f);
  tick(5);
  f.p.setHitpoints(0);
  tick(4);
  assert.equal(gorillas(f).length, 0, 'none left behind');
  for (let i = 0; i < 40 && (f.p.getHitpoints() <= 0 || f.p.isDyingReturn()); i++) tick();
  f.p.setHitpoints(99); f.p.moveTo(new core.Location(2447, 3443, 0)); tick(3);
  const nieve = core.NPC.create(NIEVE, new core.Location(2447, 3441, 0)); core.World.getNpcs().add(nieve);
  await f.c.dispatch([{ type: 'npc_option', index: nieve.getIndex(), clickType: 1 }]); tick(6);   assert.equal(gorillas(f).length, 4, 'the fight can be started again');
});

test('a teleport away and a logout leave none behind', async t => {
  const f = actor(t); recruit(f); tick(5);
  f.p.moveTo(new core.Location(3222, 3218, 0)); tick(4);
  assert.equal(gorillas(f).length, 0);
  const g = actor(t); recruit(g); tick(3);
  PM.emitPlayerLogout({ player: g.p, username: g.p.getUsername() });
  tick(2);
  assert.equal(gorillas(g).length, 0);
});

test('a player on another floor is not walked at, and the gorillas wait', async t => {
  const f = actor(t); recruit(f); tick(3);
  f.p.moveTo(new core.Location(2447, 3443, 1)); tick(25); // the walks already begun end
  const before = gorillas(f).map(g => g.getLocation().getX() + ',' + g.getLocation().getY()).join(' ');
  tick(10);
  assert.equal(gorillas(f).length, 4);
  assert.equal(gorillas(f).map(g => g.getLocation().getX() + ',' + g.getLocation().getY()).join(' '), before);
});
