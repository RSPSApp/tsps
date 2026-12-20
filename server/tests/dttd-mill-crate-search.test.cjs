// Run after `yarn build`: node --test tests/dttd-mill-crate-search.test.cjs
// Death to the Dorgeshuun's empty crates beside the Lumbridge water mill (loc dttd_machine_crate_open_with_lid,
// 15704) searched after the quest: rsprox 232/03179 (world 367, flags 1, revision 232, dttd_main 13 = complete)
// tick 13284 oploc1 on the crate at 3228,3280, tick 13286 the game message "The crate is empty." with no Zanik line.
// Real engine: every plugin loaded, the cache map at the mill, a real Player, the click through
// ObjectActionPacketListener, tick by tick. No client ran.
const assert = require('node:assert/strict');
const path = require('node:path');
const { before, after, test } = require('node:test');
process.env.DISABLE_PLAYER_BOTS = '1';
require('../dist/Server').Server.installProductionPathResolver();
const { CachePipeline } = require('../dist/game/cache/CachePipeline');
const { PluginManager: PM } = require('../dist/plugins/PluginManager');
const { Player } = require('../dist/game/entity/impl/player/Player');
const { PlayerSession } = require('../dist/net/PlayerSession');
const { ObjectActionPacketListener } = require('../dist/net/packet/impl/ObjectActionPacketListener');

const STAGE_KEY = 'quest.death_to_the_dorgeshuun.stage';
const CRATE = 15704;
const CRATE_AT = [3228, 3280];
let core;
let next = 3300;

before(async () => {
  await CachePipeline.initialize(path.resolve(__dirname, '..'));
  PM.loadFromDirectory(path.resolve(__dirname, '../plugins'));
  core = PM.getCoreApi();
  core.ObjectDefinition.init();
  core.RegionManager.init();
  core.RegionManager.loadMapFiles(...CRATE_AT);
  PM.emitServerStartup({});
});
after(() => PM.emitServerShutdown({}));

/** A real player on 3228,3281 (where the recording's player searched from) at the quest's internal `stage`. */
function actor(t, stage) {
  const channel = { kind: 'test', remoteAddress: '127.0.0.1', isOpen: () => true, send: () => true, close() {}, onData() {}, onError() {}, onClose() {} };
  const p = new Player(new PlayerSession(channel));
  p.setIndex(next++);
  p.setUsername('dttdcrate' + p.getIndex());
  p.setRegistered(true);
  p.setAttribute('bot-skip-persistence', true);
  p.setLocation(new core.Location(3228, 3281, 0));
  p.needsPlacement = false;
  p.setAttribute(STAGE_KEY, stage);
  const log = [];
  const sender = p.getPacketSender();
  t.mock.method(sender, 'sendMessage', (text) => { log.push(text); return sender; });
  t.mock.method(sender, 'sendTypedMessage', (_type, text) => { log.push(text); return sender; });
  t.after(() => {
    core.World.unregisterPlayerPosition(p);
    p.setRegistered(false);
    core.TaskManager.cancelTasks(p.getIndex());
    core.TaskManager.cancelTasks(p);
  });
  return { p, log };
}

function search(f) {
  new ObjectActionPacketListener().executeAction(f.p, CRATE, ...CRATE_AT, 1);
  for (let i = 0; i < 4; i++) {
    core.World.processCycle++;
    core.TaskManager.process();
    f.p.setNeedsPlacement(false);
    f.p.getMovementQueue().process();
    core.TaskManager.processWalkTo(f.p.getIndex());
  }
}

test('after the quest the empty mill crate says "The crate is empty." (rsprox 232/03179 tick 13286)', (t) => {
  const f = actor(t, 14);
  search(f);
  assert.deepEqual(f.log, ['The crate is empty.']);
  assert.equal(f.p.getDialogueManager().isActive?.() ?? false, false, 'no Zanik line');
});

test('before the quest (unrecorded) the crate keeps the plain crate line', (t) => {
  const f = actor(t, 0);
  search(f);
  assert.deepEqual(f.log, ['You search the crate but find nothing.']);
});
