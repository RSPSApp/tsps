// #8317: login at stage 3/4 with no Crandor blockage progress must not store NaN (unsaveable).
const assert = require('node:assert/strict');
const path = require('node:path');
const { before, after, test } = require('node:test');
require('../dist/Server').Server.installProductionPathResolver();
const { CachePipeline } = require('../dist/game/cache/CachePipeline');
const { PluginManager: PM } = require('../dist/plugins/PluginManager');
const { Player } = require('../dist/game/entity/impl/player/Player');
const { PlayerSave } = require('../dist/game/entity/impl/player/persistence/PlayerSave');
const { PlayerSession } = require('../dist/net/PlayerSession');
const runtime = require('../plugins/quests/QuestRuntime');

const ATTR = 'dragon-slayer-ii:crandor-blockage-progress';
let core, next = 15400;

before(async () => {
  await CachePipeline.initialize(path.resolve(__dirname, '..'));
  core = PM.getCoreApi();
  core.RegionManager.init();
  const api = PM.createApi('Ds2LoginProgress');
  runtime.registerQuestWidgets(api);
  require('../plugins/quests/quests/DragonSlayerII.Quest')(api);
  PM.emitServerStartup({ timestamp: Date.now() });
});
after(() => PM.emitServerShutdown({ timestamp: Date.now() }));

function login(stage, progress) {
  const channel = { kind: 'test', remoteAddress: '127.0.0.1', isOpen: () => true, send: () => true, close() {}, onData() {}, onError() {}, onClose() {} };
  const player = new Player(new PlayerSession(channel), new core.Location(3222, 3218, 0));
  player.setIndex(next++);
  player.setRegistered(true);
  player.setUsername('ds2nan' + next);
  player.setAttribute('bot-skip-persistence', true);
  PlayerSave.applyAttributeDefaults(player);
  runtime.getRegisteredQuests().find((q) => q.key === 'dragon_slayer_ii').setStage(player, stage);
  if (progress !== undefined) player.setAttribute(ATTR, progress);
  PM.emitPlayerLogin({ player, username: player.getUsername() });
  const value = player.getAttribute(ATTR);
  PM.emitPlayerLogout({ player, username: player.getUsername() });
  player.setRegistered(false);
  core.TaskManager.cancelTasks(player);
  return value;
}

test('unset progress stays unset at stages 3 and 4', () => {
  for (const stage of [3, 4]) {
    const value = login(stage);
    assert.ok(value === undefined || value === null, `stage ${stage}: ${value}`);
  }
});

test('old compact values still migrate at stage 3', () => {
  assert.equal(login(3, 20), 16);
  assert.equal(login(3, 25), 17);
  assert.equal(login(4, 22), 22);
});
