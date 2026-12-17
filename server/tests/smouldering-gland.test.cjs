// Run after `yarn build`: node --test tests/smouldering-gland.test.cjs
const assert = require('node:assert/strict');
const path = require('node:path');
const { before, test } = require('node:test');
const { Server } = require('../dist/Server');
Server.installProductionPathResolver();
const { CachePipeline } = require('../dist/game/cache/CachePipeline');
const { PluginManager } = require('../dist/plugins/PluginManager');
const { Player } = require('../dist/game/entity/impl/player/Player');
const Gland = require('../plugins/bosses/tormenteddemons/Gland.TormentedDemons');
const core = PluginManager.getCoreApi();
const { Location, Skill, TaskManager } = core;
const TEMPLE = new Location(4119, 4383, 0);

before(async () => {
  await CachePipeline.initialize(path.resolve(__dirname, '..'));
  Gland.attach(PluginManager.createApi('SmoulderingGlandTest'));
});

function player(t, prayer) {
  const p = new Player(null, TEMPLE.clone());
  p.setRegistered(true);
  t.mock.method(p, 'getSession', () => ({ sendClientPacket: () => true, write() {} }));
  p.getSkillManager().setMaxLevel(Skill.PRAYER, 99, false);
  p.getSkillManager().setCurrentLevel(Skill.PRAYER, prayer, false);
  const messages = [];
  t.mock.method(p, 'sendMessage', (message) => messages.push(message));
  return { p, messages };
}

function crush(t, p) {
  const removed = [];
  t.mock.method(core.ItemOnGroundManager, 'deregister', (item) => removed.push(item));
  const groundItem = { getItem: () => new core.Item(core.ItemIdentifiers.SMOULDERING_GLAND, 1), isPendingRemoval: () => false };
  const handled = PluginManager.emitGroundItemInteraction({ player: p, groundItem, groundItemId: core.ItemIdentifiers.SMOULDERING_GLAND, clickType: 3, handled: false });
  return { handled, removed, groundItem };
}

const prayer = (p) => p.getSkillManager().getCurrentLevel(Skill.PRAYER);
const pulse = () => { for (let tick = 0; tick < Gland.PULSE_TICKS; tick++) TaskManager.process(); };

test('Crush takes the gland and restores Prayer now and every 4 ticks, 20 times, as rsprox.net 1756 has it', (t) => {
  t.mock.method(Math, 'random', () => 0);
  const { p, messages } = player(t, 10);
  const { handled, removed, groundItem } = crush(t, p);
  assert.equal(handled, true);
  assert.deepEqual(removed, [groundItem]);
  assert.deepEqual(messages, ['You crush the gland, releasing its unholy blessing.']);
  assert.equal(p.getPacketSender().getVarbit(Gland.BLESSING_VARBIT), 20);
  assert.equal(prayer(p), 20, 'the Wiki\'s low end, 10');
  pulse();
  assert.equal(p.getPacketSender().getVarbit(Gland.BLESSING_VARBIT), 19);
  assert.equal(prayer(p), 30);
  for (let n = 2; n < 20; n++) pulse();
  assert.equal(p.getPacketSender().getVarbit(Gland.BLESSING_VARBIT), 1);
  assert.equal(prayer(p), 99, '20 restores from 10, capped at the base level');
  pulse();
  assert.equal(p.getPacketSender().getVarbit(Gland.BLESSING_VARBIT), 0);
  assert.equal(messages.at(-1), "The gland's unholy blessing dissipates.");
  assert.equal(Gland.blessed(p), false);
});

test('each restore is a whole number from the Wiki\'s 10-15, never above the base level', (t) => {
  const { p } = player(t, 10);
  for (const [roll, gained] of [[0, 10], [0.5, 13], [0.999, 15]]) {
    p.getSkillManager().setCurrentLevel(Skill.PRAYER, 10, false);
    Gland.restore(p, () => roll);
    assert.equal(prayer(p) - 10, gained);
  }
  p.getSkillManager().setCurrentLevel(Skill.PRAYER, 95, false);
  Gland.restore(p, () => 0.999);
  assert.equal(prayer(p), 99);
});

test('a teleport\'s landing ends the blessing; a ladder or a long walk does not', (t) => {
  t.mock.method(Math, 'random', () => 0);
  const { p, messages } = player(t, 10);
  crush(t, p);
  p.setLocation(new Location(4119, 4383, 1));
  pulse();
  assert.equal(p.getPacketSender().getVarbit(Gland.BLESSING_VARBIT), 19, 'still running after a plane change');
  assert.equal(prayer(p), 30);
  PluginManager.emitCustomEvent('teleport:landed', { player: p, to: new Location(3222, 3218, 0) });
  assert.equal(p.getPacketSender().getVarbit(Gland.BLESSING_VARBIT), 0);
  pulse();
  assert.equal(prayer(p), 30, 'no restore after the teleport');
  assert.equal(messages.length, 1);
  assert.equal(Gland.blessed(p), false);
});

test('a logout mid-blessing drops the player', (t) => {
  const { p } = player(t, 10);
  crush(t, p);
  assert.equal(Gland.blessed(p), true);
  TaskManager.cancelTasks(p);
  PluginManager.emitPlayerLogout({ player: p, username: 'gland' });
  for (let n = 0; n < 25; n++) pulse();
  assert.equal(Gland.blessed(p), false);
});

test('the gland cannot be telegrabbed', () => {
  const event = { groundItem: { getItem: () => new core.Item(core.ItemIdentifiers.SMOULDERING_GLAND, 1) }, allow: true };
  PluginManager.emitCustomEvent('magic:can-telekinetic-grab', event);
  assert.equal(event.allow, false);
});
