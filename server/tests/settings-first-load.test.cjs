// Run after `yarn build`: node --test tests/settings-first-load.test.cjs
// The first All Settings open of a session sends settings_category 0->4 and settings_first_load 0->1
// before the interface opens, whatever category was shown last; later opens send neither
// (normal world: rsprox_transcripts/242/900232.txt tick 272 by the side button, 242/900308.txt tick 39
// by the quest list button).
const assert = require('node:assert/strict');
const path = require('node:path');
const { test, before } = require('node:test');
require('../dist/Server').Server.installProductionPathResolver();
const { CachePipeline } = require('../dist/game/cache/CachePipeline');
const { PluginManager } = require('../dist/plugins/PluginManager');
const { Player } = require('../dist/game/entity/impl/player/Player');
const { PlayerSession } = require('../dist/net/PlayerSession');

let core;
before(async () => {
  await CachePipeline.initialize(path.resolve(__dirname, '..'));
  PluginManager.loadFromDirectory(path.resolve(__dirname, '../plugins'));
  core = PluginManager.getCoreApi();
});

function newPlayer(index) {
  const channel = { kind: 'test', remoteAddress: '127.0.0.1', isOpen: () => true, send: () => true, close() {}, onData() {}, onError() {}, onClose() {} };
  const player = new Player(new PlayerSession(channel));
  player.setIndex(index);
  player.setUsername(`firstload${index}`);
  return player;
}

function click(player, name, slot = -1) {
  const buttonId = core.CacheDefinitions.getComponentId(name);
  PluginManager.emitInterfaceActionClick({
    player, buttonId, groupId: buttonId >>> 16, componentId: buttonId & 65535,
    action: 1, slot, itemId: -1, handled: false,
  });
}

test('the first All Settings open of a session shows category 4 and sets settings_first_load; later opens do not', (t) => {
  const player = newPlayer(741);
  const out = player.getPacketSender();
  const category = core.CacheDefinitions.getVarbitId('settings_category');
  const firstLoad = core.CacheDefinitions.getVarbitId('settings_first_load');
  const settings = core.CacheDefinitions.getInterfaceId('settings');
  // Last session ended on another category: live still opens on 4 (old=0 in every first open).
  player.setAttribute('settings:values', { [`varbit:${category}`]: 6 });
  PluginManager.emitCustomEvent('player:bootstrap-complete', { player });
  const order = [];
  const varbit = out.sendVarbit.bind(out);
  const mount = out.sendSubInterface.bind(out);
  t.mock.method(out, 'sendVarbit', (...a) => { order.push(`varbit:${a[0]}=${a[1]}`); return varbit(...a); });
  t.mock.method(out, 'sendSubInterface', (...a) => { if (a[1] === settings) order.push('mount'); return mount(...a); });

  click(player, 'settings_side:settings_open');
  const flow = order.filter((e) => e === 'mount' || e.startsWith(`varbit:${category}=`) || e.startsWith(`varbit:${firstLoad}=`));
  assert.deepEqual(flow, [`varbit:${category}=4`, `varbit:${firstLoad}=1`, 'mount']);
  assert.equal(player.getAttribute('settings-view'), 4, 'rows are read in the category shown');

  // A category picked, All Settings closed and opened again: no first-load sends, the category stays.
  click(player, 'settings:categories_clickzone', 6);
  PluginManager.emitCustomEvent('interface:closed', { player, interfaceId: settings });
  order.length = 0;
  click(player, 'settings_side:settings_open');
  assert.deepEqual(order.filter((e) => e.startsWith(`varbit:${category}=`) || e.startsWith(`varbit:${firstLoad}=`)), []);
  assert.equal(out.getVarbit(category), 6);
});

test('the quest list button sends the first-load varbits before the search varbits', (t) => {
  const player = newPlayer(742);
  const out = player.getPacketSender();
  const order = [];
  const varbit = out.sendVarbit.bind(out);
  t.mock.method(out, 'sendVarbit', (...a) => { order.push(a[0]); return varbit(...a); });
  const ids = ['settings_category', 'settings_first_load', 'floater_is_searching', 'floater_search_listen_for_keyboard']
    .map((name) => core.CacheDefinitions.getVarbitId(name));
  click(player, 'questlist:settings_button');
  assert.deepEqual(order.filter((id) => ids.includes(id)), ids);
});
