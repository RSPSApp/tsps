// Run after `yarn build`: node --test tests/npc-dialogue-wiki-notes.test.cjs
// The Wiki's transcripts annotate some conversations with a "Note" line (Transcript:Darve: "Talking to Movario or Darve
// yields the following conversation:"). NpcDialogues.plugin.js skips them: nobody in the game says them. Real engine:
// every plugin loaded, a real Player and NPC, Talk-to through PluginManager's NPC interaction dispatch.
const assert = require('node:assert/strict');
const path = require('node:path');
const { before, after, test } = require('node:test');
process.env.DISABLE_PLAYER_BOTS = '1';
require('../dist/Server').Server.installProductionPathResolver();
const { CachePipeline } = require('../dist/game/cache/CachePipeline');
const { PluginManager: PM } = require('../dist/plugins/PluginManager');
const { Player } = require('../dist/game/entity/impl/player/Player');
const { PlayerSession } = require('../dist/net/PlayerSession');

let core;
let next = 2600;
before(async () => {
  await CachePipeline.initialize(path.resolve(__dirname, '..'));
  PM.loadFromDirectory(path.resolve(__dirname, '../plugins'));
  core = PM.getCoreApi();
  PM.emitServerStartup({});
});
after(() => PM.emitServerShutdown({}));

function player(t) {
  const channel = { kind: 'test', remoteAddress: '127.0.0.1', isOpen: () => true, send: () => true, close() {}, onData() {}, onError() {}, onClose() {} };
  const p = new Player(new PlayerSession(channel));
  p.setIndex(next++);
  p.setUsername('noteqa' + p.getIndex());
  p.setRegistered(true);
  p.setAttribute('bot-skip-persistence', true);
  p.setLocation(new core.Location(2707, 5241, 3));
  t.after(() => { p.closeInterruptibleInterfaces(); p.setRegistered(false); core.TaskManager.cancelTasks(p.getIndex()); });
  return p;
}

test('the Wiki transcripts carry "Note" lines (the data this test is about)', () => {
  const data = require('../data/definitions/npc-dialogues.json');
  const notes = [];
  const walk = (node, page) => {
    if (Array.isArray(node)) return node.forEach((child) => walk(child, page));
    if (!node || typeof node !== 'object') return;
    if (node.type === 'line' && node.speaker === 'Note') notes.push(page);
    Object.values(node).forEach((child) => walk(child, page));
  };
  for (const [page, body] of Object.entries(data)) walk(body, page);
  assert.ok(notes.includes('Darve'), notes.join(', '));
  assert.ok(notes.length >= 10, `${notes.length} Note lines`);
});

test("Darve's Talk-to opens on his own line, not the transcript's Note", (t) => {
  const p = player(t);
  const darve = core.CacheDefinitions.getNpcId('dorgesh_khazard_bodyguard_there');
  const npc = core.NPC.create(darve, new core.Location(2707, 5239, 3));
  PM.emitNpcInteraction({ player: p, npc, npcId: darve, action: 'Talk-to', clickType: 1, handled: false });
  const current = p.getDialogueManager().getCurrent();
  assert.ok(current, 'a dialogue opened');
  assert.equal(current.getText().replace(/\s+/g, ' '), "What's the device saying now?");
});
