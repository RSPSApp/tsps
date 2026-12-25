// Run after `yarn build`: node --test tests/wgs-silif-follower.test.cjs
// While Guthix Sleeps: Silif follows the player out of the Black Knights' catacombs, and live names him in follower_npc
// (varp 447) as wgs_silif_follower_armour (13522) from "Very well. I'm right behind you." (rsprox 1698 tick 4692) until the
// teleorb is handed over (tick 4739). Real engine: every plugin loaded and a real Player.
const assert = require('node:assert/strict');
const path = require('node:path');
const { before, after, test } = require('node:test');
process.env.DISABLE_PLAYER_BOTS = '1';
require('../dist/Server').Server.installProductionPathResolver();
const { CachePipeline } = require('../dist/game/cache/CachePipeline');
const { PluginManager: PM } = require('../dist/plugins/PluginManager');
const { Player } = require('../dist/game/entity/impl/player/Player');
const { PlayerSession } = require('../dist/net/PlayerSession');
const QuestRuntime = require('../plugins/quests/QuestRuntime');

const FOLLOWER_VARP = 447;
const SILIF_FOLLOWER = 13522;
const JAIL_SILIF = 13524;
let core;
let next = 2900;

before(async () => {
  await CachePipeline.initialize(path.resolve(__dirname, '..'));
  PM.loadFromDirectory(path.resolve(__dirname, '../plugins'));
  core = PM.getCoreApi();
  PM.emitServerStartup({});
});
after(() => PM.emitServerShutdown({}));

function actor(t, stage) {
  const channel = { kind: 'test', remoteAddress: '127.0.0.1', isOpen: () => true, send: () => true, close() {}, onData() {}, onError() {}, onClose() {} };
  const p = new Player(new PlayerSession(channel));
  p.setIndex(next++);
  p.setUsername('silifqa' + p.getIndex());
  p.setRegistered(true);
  p.setAttribute('bot-skip-persistence', true);
  p.setAttribute('quest.while_guthix_sleeps.stage', stage);
  p.setLocation(new core.Location(4135, 4795, 2));
  p.needsPlacement = false;
  PM.emitPlayerLogin({ player: p, username: p.getUsername(), isNewAccount: false });
  t.after(() => {
    PM.emitPlayerLogout({ player: p, username: p.getUsername() });
    p.setRegistered(false);
    core.TaskManager.cancelTasks(p.getIndex());
  });
  return p;
}
const varp = (p) => p.getPacketSender().getVarp(FOLLOWER_VARP) | 0;
const follow = (p) => {
  const request = { player: p, npcId: JAIL_SILIF, text: "Very well. I'm right behind you.", step: {}, skip: false };
  PM.emitCustomEvent('npc-dialogue:line', request);
  request.after();
};
const action = (p, stepId) => PM.emitCustomEvent('npc-dialogue:action', { player: p, npcId: 13521, stepId, pages: [{ page: 'While Guthix Sleeps' }] });

test('Silif is the follower from "I\'m right behind you." until the teleorb, and a pet keeps its slot', (t) => {
  const p = actor(t, 550);
  assert.equal(varp(p), -1);
  follow(p);
  assert.equal(p.getPacketSender().getVarp(FOLLOWER_VARP) >>> 16, SILIF_FOLLOWER);
  assert.ok((varp(p) & 0xffff) > 0, 'names the NPC index');
  p.getPacketSender().sendConfig(FOLLOWER_VARP, (12345 << 16) | 7);
  action(p, 'IjPhKv');
  assert.equal(varp(p), (12345 << 16) | 7, 'the teleorb does not clear another follower');
  follow(p);
  assert.equal(varp(p), (12345 << 16) | 7, 'a pet is not replaced');
  p.getPacketSender().sendConfig(FOLLOWER_VARP, -1);
  follow(p);
  action(p, 'IjPhKv');
  assert.equal(varp(p), -1, 'cleared as the teleorb is handed over');
});

test('Silif leaves the slot when the player logs out', (t) => {
  const p = actor(t, 550);
  follow(p);
  assert.equal(p.getPacketSender().getVarp(FOLLOWER_VARP) >>> 16, SILIF_FOLLOWER);
  PM.emitPlayerLogout({ player: p, username: p.getUsername() });
  assert.equal(varp(p), -1);
});
