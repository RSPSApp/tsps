// Run after `yarn build`: node --test tests/ruff-guard-while-leading.test.cjs
const assert = require('node:assert/strict');
const { test, before } = require('node:test');
const { Server } = require('../dist/Server');
Server.installProductionPathResolver();
const { PluginManager } = require('../dist/plugins/PluginManager');
const { DialogueManager } = require('../dist/game/model/dialogues/DialogueManager');
const { getRegisteredQuests } = require('../plugins/quests/QuestRuntime');
const playRequest = require('./helpers/ruff-talks-stand-in.cjs');
const core = PluginManager.getCoreApi();
const QUEST_GUARD = 16493, STAGE_LEADING = 20;
before(async () => require('../dist/game/cache/CachePipeline').CachePipeline.initialize(require('node:path').resolve(__dirname, '..')));

function register() {
  const named = new Map();
  const api = new Proxy({
    core: { ...core, TaskManager: { submit(task) { task.setRunning(true); } } },
    onNpcInteraction(name, actions) { named.set(name, actions); },
    emitCustomEvent(name, event) { if (name === 'npc-dialogue:start') playRequest(api, event); },
    log() {}, persistAttribute() {},
  }, { get: (target, key) => key in target ? target[key] : () => {} });
  require('../plugins/quests/quests/ARuffSituation.Quest')(api);
  return { named, quest: getRegisteredQuests().find(q => q.key === 'a_ruff_situation') };
}

function player() {
  const attrs = new Map();
  const sender = new Proxy({}, { get: (_, method) => method === 'getVarp' ? () => 0 : playRequest.sender[method] ?? (() => sender) });
  const p = {
    getAttribute: key => attrs.get(key), setAttribute: (key, value) => attrs.set(key, value),
    getUsername: () => 'RuffTester', getDisplayName: () => 'RuffTester', getIndex: () => 1, isPlayerBot: () => false,
    getPacketSender: () => sender, ...playRequest.player, getInventory: () => ({ getAmount: () => 0 }),
    getLocation: () => new core.Location(3180, 3425, 0), getMovementQueue: () => ({ reset() {} }), setPositionToFace() {},
    sendMessage() {}, getDialogueManager: () => manager,
  };
  const manager = new DialogueManager(p);
  return p;
}

test('the guard, talked to again while the stray dog should be leading, says she is on the move (her walk starts again)', () => {
  // Quest Helper's step: "If she isn't there, return to the guard just south of the western Varrock bank." Live 2026-12-22: at this
  // stage the guard had no handler and fell through to Chase's dog-shelter lines, so a dog left at the bank never walked again.
  const { named, quest } = register();
  const p = player();
  quest.setStage(p, STAGE_LEADING);
  const handled = named.get('Guard')['Talk-to']({ player: p, npcId: QUEST_GUARD });
  assert.notEqual(handled, false, 'the quest answers for its guard at this stage');
  assert.equal(p.getDialogueManager().getCurrent()?.getText?.(), "You'd better be quick! She's already on the move.");
});
