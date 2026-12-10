const assert = require('node:assert/strict');
const { before, test } = require('node:test');
const { Server } = require('../dist/Server');
Server.installProductionPathResolver();
const { CachePipeline } = require('../dist/game/cache/CachePipeline');
const { PluginManager } = require('../dist/plugins/PluginManager');
const { Player } = require('../dist/game/entity/impl/player/Player');
const core = PluginManager.getCoreApi();
const Settings = require('../plugins/minigames/castlewars/Settings.CastleWars');
let game;
let prompt;
let playing = true;
let queued = 0;

before(async () => {
  await CachePipeline.initialize(process.cwd());
  game = {
    PHASE: { IDLE: 'idle' }, getPhase: () => 'idle', queueCounts: () => ({ a: queued, b: 0 }),
    gameArea: { getPlayers: () => [{ getAttribute: () => true }] }, TEAM: {}, inGameProcessors: [], isPlaying: (player) => playing && player?.getArea?.() === game.gameArea,
    getCarriedFlagTeam: () => null, equipTeamColours() {}, refreshPlayerAppearance() {}, showBraceletCharges() {}, getTeamId: () => 'a', isBarricade: (npc) => npc.cade === true,
    spawnBounds: { inside: () => false },
    getTeamData: () => ({ respawnBounds: game.spawnBounds }),
    teamBarricadeCount: () => 0,
  };
  const api = PluginManager.createApi('CastleWarsPracticeTest');
  Settings({ ...api, sendMultiChatboxPrompt: (player, title, ...pairs) => { prompt = { player, title, pairs }; } }, game);
});

function player(t, x = 2426, y = 3082) {
  const p = new Player(null);
  t.mock.method(p, 'getSession', () => ({ sendClientPacket: () => true }));
  t.mock.method(p, 'getArea', () => game.gameArea);
  p.setLocation(new core.Location(x, y, 1));
  p.setRegistered(true);
  return p;
}

function barricade(x, y, burning = false) {
  const npc = new core.NPC(core.NpcIdentifiers.BARRICADE, new core.Location(x, y, 1));
  npc.cade = true;
  npc.setRegistered(true);
  npc.getNpcTransformationId = () => burning ? 1 : -1;
  return npc;
}

function queueRoute(p, x, y, z = 1) {
  p.getMovementQueue().reset(false);
  p.getMovementQueue().addCheckpoint(new core.Location(x, y, z));
}

function clearRoute(p) {
  p.getMovementQueue().reset(false);
}

function pick(text) {
  const index = prompt.pairs.findIndex((value, i) => i % 2 === 0 && value.startsWith(text));
  assert.notEqual(index, -1, `${text} is available`);
  prompt.pairs[index + 1]();
}

test('Lanthus settings retain team sizes and barricade caps without the removed custom controls, and reject stale callbacks', (t) => {
  const p = player(t);
  const messages = [];
  t.mock.method(p, 'sendMessage', (m) => messages.push(m));
  Settings.openSettings({ player: p });
  pick('Teams:');
  assert.deepEqual(prompt.pairs.filter((_, i) => i % 2 === 0), ['1 vs 1', '3 vs 3', '5 vs 5', '10 vs 10', '30 vs 30']);
  pick('1 vs 1');
  assert.equal(game.settings.teamSize, 1);
  pick('More settings');
  assert.deepEqual(prompt.pairs.filter((_, i) => i % 2 === 0), ['Barricades per team: 10', 'Bracelet charges', 'Back']);
  pick('Barricades per team:');
  pick('20');
  // The limit belongs to a "Join practice" match.
  const practice = game.practice;
  t.after(() => { game.practice = practice; });
  game.practice = true;
  assert.equal(game.getBarricadeLimit(), 20);
  pick('Back');
  const stale = prompt.pairs[7];
  queued = 1;
  stale();
  assert.equal(game.getBarricadeLimit(), 20);
  assert.match(messages.at(-1), /locked/);
  queued = 0;
});

test('practice and human games retain normal ice and bind durations and immunity', (t) => {
  const caster = player(t), victim = player(t, 2427);
  t.mock.method(victim, 'sendMessage', () => {});
  for (const practice of [true, false]) {
    t.mock.method(game.gameArea, 'getPlayers', () => practice ? [{ getAttribute: () => true }] : []);
    for (const [ticks, kind] of [[8, 'ice'], [16, 'ice'], [24, 'ice'], [32, 'ice'], [8, 'bind']]) {
      victim.getTimers().cancel(core.TimerKey.FREEZE);
      victim.getTimers().cancel(core.TimerKey.FREEZE_IMMUNITY);
      core.CombatFactory.freezeTicks(victim, ticks, null, caster, kind);
      assert.equal(victim.getTimers().getTicks(core.TimerKey.FREEZE), ticks);
      assert.equal(victim.getTimers().getTicks(core.TimerKey.FREEZE_IMMUNITY), ticks + core.Misc.getTicks(3));
    }
  }
});

test('Castle Wars Shove animates once, prevents instant chaining and keeps the normal attack delay', (t) => {
  const attacker = player(t), victim = player(t, 2427);
  attacker.getEquipment().setItem(core.Equipment.WEAPON_SLOT, new core.Item(core.ItemIdentifiers.ZAMORAKIAN_HASTA, 1));
  attacker.setSpecialPercentage(100);
  let definition, attackerAnimations = 0, victimAnimations = 0;
  t.mock.method(attacker, 'performAnimation', () => { attackerAnimations++; });
  t.mock.method(victim, 'performAnimation', () => { victimAnimations++; });
  t.mock.method(victim, 'sendMessage', () => {});
  t.mock.method(core.TaskManager, 'submit', () => {});
  t.mock.method(core.Sounds, 'sendSound', () => {});
  t.mock.method(core.CombatSpecial, 'drain', (p, amount) => p.setSpecialPercentage(p.getSpecialPercentage() - amount));
  t.mock.method(core.CombatSpecial, 'updateBar', () => {});
  require('../plugins/combat/specials/Shove.SpecialAttack')({ core, emitCustomEvent: PluginManager.emitCustomEvent.bind(PluginManager), registerCombatSpecial: (value) => { definition = value; } });
  for (let i = 0; i < 4; i++) definition.combatMethod.start(attacker, victim);
  assert.equal(attacker.getSpecialPercentage(), 75);
  assert.equal(attackerAnimations, 1);
  assert.equal(victimAnimations, 1);
  assert.equal(attacker.getCombat().getAttackDelay(), attacker.getBaseAttackSpeed() + 1);
  assert.equal(victim.getTimers().has(core.TimerKey.FREEZE_IMMUNITY), false);
  playing = false;
  attacker.setSpecialPercentage(100);
  definition.combatMethod.start(attacker, victim);
  assert.equal(attacker.getSpecialPercentage(), 100, 'normal immunity prevents chaining outside the game');
  playing = true;
});

test('human games ignore custom barricade limits, and Lanthus offers no bots', (t) => {
  const p = player(t);
  t.mock.method(game.gameArea, 'getPlayers', () => []);
  game.settings.barricades = 20;
  assert.equal(game.getBarricadeLimit(), 10);
  let joined;
  game.joinFromLobby = (...args) => { joined = args; };
  Settings.openSettings({ player: p });
  assert.equal(prompt.pairs.some((v, i) => i % 2 === 0 && /^Bots/.test(v)), false, 'Lanthus offers no bots');
  pick('Join practice');
  assert.equal(joined[3], true, 'joins a practice match');
});

test('a public game with fill bots keeps the default barricade limit; only a practice match uses its own', (t) => {
  t.mock.method(game.gameArea, 'getPlayers', () => [{ getAttribute: () => false }]);
  const practice = game.practice;
  t.after(() => { game.practice = practice; game.settings.barricades = 10; });
  game.settings.barricades = 20;
  game.practice = false;
  assert.equal(game.getBarricadeLimit(), 10, 'lobby fill bots do not make a public game a practice match');
  game.practice = true;
  assert.equal(game.getBarricadeLimit(), 20);
});
