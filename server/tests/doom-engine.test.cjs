// The Doom of Mokhaiotl on the real engine. Larvae: every larva, melee ones included, crawls one tile every
// 2 ticks (every larva step in rsprox 1164, 1168, 3285, 3340 and 3342).
//   Run after `yarn build`: node --test tests/doom-engine.test.cjs
const assert = require('node:assert/strict');
const path = require('node:path');
const { before, test } = require('node:test');
const { Server } = require('../dist/Server');
Server.installProductionPathResolver();
const { PluginManager } = require('../dist/plugins/PluginManager');
require('../plugins/bosses/doom/Records.DoomOfMokhaiotl').resetWorld();

before(async () => {
  await require('../dist/game/cache/CachePipeline').CachePipeline.initialize(path.resolve(__dirname, '..'));
  new (require('../dist/game/definition/loader/impl/NpcDefinitionLoader').NpcDefinitionLoader)().load();
  PluginManager.loadFromDirectory(path.resolve(__dirname, '../plugins'));
  PluginManager.emitServerStartup({});
});

function enterRun(t, username) {
  const core = PluginManager.getCoreApi();
  const { Player } = require('../dist/game/entity/impl/player/Player');
  const { PlayerSession } = require('../dist/net/PlayerSession');
  const Run = require('../plugins/bosses/doom/Run.DoomOfMokhaiotl');
  const channel = { kind: 'test', binaryTransport: true, isOpen: () => true, send: () => true, close() {}, onData() {}, onClose() {}, onError() {} };
  const session = new PlayerSession(channel);
  const p = new Player(session); session.setPlayer(p);
  p.setUsername(username); p.setLocation(new core.Location(1311, 9556, 0));
  p.setNeedsPlacement(false); p.setRunning(false);
  t.mock.method(p, 'onAdd', () => {}); t.mock.method(p, 'onRemove', () => {});
  assert.equal(core.World.getPlayers().add(p), true); core.World.refreshActiveRegions();
  const turn = () => { core.World.process(); session.flushPackets(); };
  const run = Run.start(p);
  t.after(() => { run.end('exit'); core.World.getPlayers().remove(p); });
  for (let i = 0; i < 3; i++) turn();
  p.moveTo(p.getLocation().transform(0, 1)); p.setNeedsPlacement(false);
  for (let i = 0; i < 3 && !run.boss; i++) turn();
  assert.ok(run.boss, 'the Doom surfaced');
  return { core, p, run, turn };
}

test('a melee larva crawls a tile every 2 ticks on the real engine', (t) => {
  const { run, turn } = enterRun(t, 'doomlarva');
  run.attacks.active = false;
  run.level = 6;
  run.hazards.spawnLarva({ shield: true });
  // Main moved a melee larva every tick whenever this came under one half.
  run.random = () => 0;
  const larva = [...run.hazards.larvae][0];
  assert.ok(larva, 'a larva');
  larva.__doomLarva.style = 'melee';
  const trail = [];
  for (let i = 0; i < 12; i++) {
    turn();
    trail.push(`${larva.getLocation().getX()},${larva.getLocation().getY()}`);
  }
  const steps = trail.map((tile, index) => (index > 0 && tile !== trail[index - 1] ? index : -1)).filter((index) => index > 0);
  assert.ok(steps.length >= 4, `it crawls: ${trail.join(' ')}`);
  for (let index = 1; index < steps.length; index++) assert.equal(steps[index] - steps[index - 1], 2, `a step every 2 ticks: ${trail.join(' ')}`);
  assert.equal(larva.isCrawling(), true, 'sent as crawls');
});

test('delve 6 on the real engine: the burrowed Doom zooms, shoots without its standing anim, slams and surfaces', (t) => {
  const Shared = require('../plugins/bosses/doom/Shared.DoomOfMokhaiotl');
  const { run, turn, p } = enterRun(t, 'doomcar');
  run.level = 6;
  p.getSkillManager().setMaxLevels(PluginManager.getCoreApi().Skill.HITPOINTS, 99, false).setCurrentLevel(PluginManager.getCoreApi().Skill.HITPOINTS, 99, false);
  run.hurt = () => {};
  run.attacks.strike = () => {};
  const projectile = Shared.projectile;
  const orbs = [];
  t.mock.method(Shared, 'projectile', (...args) => {
    if (run.attacks.phase === 'burrow') orbs.push(args[3]);
    return projectile(...args);
  });
  const anims = [];
  const perform = run.boss.performAnimation.bind(run.boss);
  t.mock.method(run.boss, 'performAnimation', (animation) => { anims.push(animation.getId()); return perform(animation); });
  run.attacks.phase = 'shield';
  run.shield.start();
  run.shield.damage(500);
  assert.equal(run.attacks.phase, 'burrow');
  for (let i = 0; i < 90 && run.attacks.phase === 'burrow'; i++) turn();
  assert.equal(run.attacks.phase, 'attacks', 'surfaced');
  assert.ok(orbs.length >= 3 && orbs.every((id) => [3378, 3379, 3380].includes(id)), `burrowed orbs ${orbs}`);
  assert.equal(anims.filter((id) => id === 12419).length, 3, 'three slams');
  assert.ok(!anims.slice(0, anims.lastIndexOf(12418)).includes(12406), 'no standing orb anim while burrowed');
});
