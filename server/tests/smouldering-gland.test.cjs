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

test('Crush takes the gland and restores 8 Prayer now and every 4 ticks, 20 times, as rsprox.net 1756 has it', (t) => {
  const { p, messages } = player(t, 10);
  const { handled, removed, groundItem } = crush(t, p);
  assert.equal(handled, true);
  assert.deepEqual(removed, [groundItem]);
  assert.deepEqual(messages, ['You crush the gland, releasing its unholy blessing.']);
  assert.equal(p.getPacketSender().getVarbit(Gland.BLESSING_VARBIT), 20);
  assert.equal(prayer(p), 18);
  pulse();
  assert.equal(p.getPacketSender().getVarbit(Gland.BLESSING_VARBIT), 19);
  assert.equal(prayer(p), 26);
  for (let n = 2; n < 20; n++) pulse();
  assert.equal(p.getPacketSender().getVarbit(Gland.BLESSING_VARBIT), 1);
  assert.equal(prayer(p), 99, '20 restores of 8 from 10, capped at the base level');
  pulse();
  assert.equal(p.getPacketSender().getVarbit(Gland.BLESSING_VARBIT), 0);
  assert.equal(messages.at(-1), "The gland's unholy blessing dissipates.");
});

test('a restore never takes Prayer above the base level', (t) => {
  const { p } = player(t, 95);
  crush(t, p);
  assert.equal(prayer(p), 99);
  for (let n = 0; n < 25; n++) pulse();
});

test('teleporting away ends the blessing', (t) => {
  const { p, messages } = player(t, 10);
  crush(t, p);
  p.setLocation(new Location(3222, 3218, 0));
  pulse();
  assert.equal(p.getPacketSender().getVarbit(Gland.BLESSING_VARBIT), 0);
  assert.equal(prayer(p), 18, 'no restore after the teleport');
  assert.equal(messages.length, 1);
});

test('the gland cannot be telegrabbed', () => {
  const event = { groundItem: { getItem: () => new core.Item(core.ItemIdentifiers.SMOULDERING_GLAND, 1) }, allow: true };
  PluginManager.emitCustomEvent('magic:can-telekinetic-grab', event);
  assert.equal(event.allow, false);
});
