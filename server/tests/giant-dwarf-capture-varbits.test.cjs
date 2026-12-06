// Run after `yarn build`: node --test tests/giant-dwarf-capture-varbits.test.cjs
// The Giant Dwarf against capture 105545, a full retail run: varp 482's helper bits (572 Veldaban
// introduced, 573 sculptor introduced, 575 statue invisible, 581/582 after completion, and 576/2781/2782
// cleared on completion), and the spinning machine lit with two chat lines four ticks apart.
const assert = require('node:assert/strict');
const path = require('node:path');
const { before, after, test } = require('node:test');
require('../dist/Server').Server.installProductionPathResolver();
const { CachePipeline } = require('../dist/game/cache/CachePipeline');
const { PluginManager: PM } = require('../dist/plugins/PluginManager');
const { Player } = require('../dist/game/entity/impl/player/Player');
const { PlayerSession } = require('../dist/net/PlayerSession');

let core;
before(async () => {
  await CachePipeline.initialize(path.resolve(__dirname, '..'));
  PM.loadFromDirectory(path.resolve(__dirname, '../plugins')); core = PM.getCoreApi();
  PM.emitServerStartup({});
});
after(() => PM.emitServerShutdown({}));

let nextIndex = 2710;
function makePlayer(t) {
  const channel = { kind: 'test', remoteAddress: '127.0.0.1', isOpen: () => true, send: () => true, close() {}, onData() {}, onError() {}, onClose() {} };
  const p = new Player(new PlayerSession(channel)); p.setIndex(nextIndex++); p.setUsername(`gdvarbits${nextIndex}`);
  p.setRegistered(true); p.setLocation(new core.Location(2885, 10189, 0)); p.needsPlacement = false;
  const varbits = new Map(); const messages = []; const sounds = [];
  const sender = p.getPacketSender();
  const sendVarbit = sender.sendVarbit.bind(sender);
  sender.sendVarbit = (id, value) => { varbits.set(id, value); return sendVarbit(id, value); };
  const sendSound = sender.sendSound.bind(sender);
  sender.sendSound = (id, ...rest) => { sounds.push(id); return sendSound(id, ...rest); };
  const sendMessage = p.sendMessage.bind(p);
  p.sendMessage = (text, ...rest) => { messages.push(String(text)); return sendMessage(text, ...rest); };
  t.after(() => { p.setRegistered(false); core.TaskManager.cancelTasks(p); core.TaskManager.cancelTasks(p.getIndex()); });
  return { p, varbits, messages, sounds };
}

const STAGE = 'quest.giant_dwarf.stage';

test('helper varbits follow the captured varp 482 at each stage', (t) => {
  const { p, varbits } = makePlayer(t);
  p.setAttribute("quest.giant_dwarf.fixed-axe", true);
  p.setAttribute('quest.giant_dwarf.model', 7);
  p.setAttribute('quest.giant_dwarf.pair', true);
  const expect = [
    // stage, 572, 573, 575, 581, 582
    [5, 0, 0, 1, 0, 0],
    [10, 1, 0, 1, 0, 0],
    [20, 1, 1, 1, 0, 0],
    [30, 1, 1, 0, 0, 0],
    [50, 1, 1, 0, 1, 1],
  ];
  for (const [stage, ...want] of expect) {
    p.setAttribute(STAGE, stage);
    PM.emitPlayerLogin({ player: p, username: p.getUsername() });
    assert.deepEqual([572, 573, 575, 581, 582].map((id) => varbits.get(id)), want, `stage ${stage}`);
  }
  assert.equal(varbits.get(576), 0, 'model state is cleared once complete');
  assert.equal(varbits.get(2781), 0);
  assert.equal(varbits.get(2782), 0);
});

test('lighting the spinning machine: two chat lines four ticks apart, sound 2594', (t) => {
  const { p, messages, sounds } = makePlayer(t);
  p.setAttribute(STAGE, 20);
  p.setAttribute('quest.giant_dwarf.clothes', 2);
  p.setAttribute('quest.giant_dwarf.machine', 1);
  p.getSkillManager().setMaxLevel?.(core.Skill.FIREMAKING, 20);
  p.getSkillManager().setCurrentLevel?.(core.Skill.FIREMAKING, 20);
  const event = { player: p, itemId: 590, objectId: 6080, object: { getId: () => 6080 }, handled: false };
  PM.emitItemOnObject ? PM.emitItemOnObject(event) : PM.emitCustomEvent('item-on-object', event);
  assert.equal(event.handled, true);
  assert.deepEqual(messages, ['You bend down to light the logs...']);
  assert.deepEqual(sounds, [2594]);
  for (let i = 0; i < 5; i++) core.TaskManager.process();
  assert.deepEqual(sounds, [2594, 2594]);
  assert.equal(messages[1], '...and successfully start the engine!');
  assert.equal(p.getAttribute('quest.giant_dwarf.machine'), 2);
});
