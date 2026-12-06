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
  core.ObjectDefinition.init();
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

const roll = { value: 0.99 };
function lightAt(t) {
  const { p, varbits, messages, sounds } = makePlayer(t);
  const anims = []; const delays = [];
  const perform = p.performAnimation.bind(p);
  p.performAnimation = (a, ...rest) => { anims.push(a.getId ? a.getId() : a.id); delays.push(a.getDelay ? a.getDelay() : a.delay); return perform(a, ...rest); };
  p.setAttribute(STAGE, 20);
  p.setAttribute('quest.giant_dwarf.clothes', 2);
  p.setAttribute('quest.giant_dwarf.machine', 1);
  p.getSkillManager().setMaxLevel?.(core.Skill.FIREMAKING, 47);
  p.getSkillManager().setCurrentLevel?.(core.Skill.FIREMAKING, 47);
  const random = Math.random; roll.value = 0.99;
  Math.random = () => roll.value;
  t.after(() => { Math.random = random; });
  const object = new core.GameObject(6080, new core.Location(2885, 10188, 0), 10, 0, null);
  const item = new core.Item(590, 1);
  p.getInventory().adds?.(590, 1);
  const event = {
    player: p, object, definition: core.ObjectDefinition.forId(6080), objectId: 6080, item, itemId: 590,
    itemSlot: 0, interfaceType: 149, location: { x: 2885, y: 10188, z: 0 }, handled: false,
  };
  PM.emitItemOnObject(event);
  assert.equal(event.handled, true);
  return { p, varbits, messages, sounds, anims, delays };
}

function ticks(n) { for (let i = 0; i < n; i++) core.TaskManager.process(); }

test('lighting: seq 2143 + sound every 2 ticks, busy, success on a later roll', (t) => {
  const { p, varbits, messages, sounds, anims, delays } = lightAt(t);
  assert.deepEqual(messages, ['You bend down to light the logs...']);
  assert.deepEqual(sounds, [2594]); assert.deepEqual(anims, [2143]); assert.deepEqual(delays, [30]);
  ticks(1); assert.equal(varbits.get(12393), 1, 'busy the next tick');
  ticks(1); assert.equal(sounds.length, 2); assert.equal(anims.length, 2);
  ticks(2); assert.equal(sounds.length, 3);
  assert.equal(messages.length, 1);
  roll.value = 0; // the third roll, at +6, succeeds
  ticks(2);
  assert.equal(messages[1], '...and successfully start the engine!');
  assert.equal(varbits.get(12393), 0);
  assert.equal(p.getAttribute('quest.giant_dwarf.machine'), 2);
});

test('lighting: six failed rolls fail at +12 even at 47 Firemaking', (t) => {
  const { p, varbits, messages, sounds } = lightAt(t);
  ticks(11); assert.equal(messages.length, 1);
  ticks(1);
  assert.deepEqual(messages.slice(1), ['...but fail miserably.', 'Perhaps you should improve your firemaking skill? Or just try again...']);
  assert.equal(sounds.length, 6);
  assert.equal(varbits.get(12393), 0);
  assert.equal(p.getAttribute('quest.giant_dwarf.machine'), 1);
});

test('lighting: a teleport mid-window keeps its movement hold and does not light the machine', (t) => {
  const { p, messages } = lightAt(t);
  ticks(1);
  core.TeleportHandler.teleport(p, new core.Location(3213, 3424, 0), core.TeleportType.NORMAL, false);
  assert.equal(p.getMovementQueue().blockMovement, true);
  roll.value = 0;
  ticks(1);
  if (p.getLocation().getX() !== 3213) assert.equal(p.getMovementQueue().blockMovement, true, 'teleport hold kept mid-cast');
  ticks(12);
  assert.equal(p.getAttribute('quest.giant_dwarf.machine'), 1);
  assert.ok(!messages.includes('...and successfully start the engine!'));
});
