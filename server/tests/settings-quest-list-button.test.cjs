// Run after `yarn build`: node --test tests/settings-quest-list-button.test.cjs
// The quest list settings button turns the client search on, runs clientscript 5968
// settings_search_override("Quest List") and opens All Settings; as the session's first open it also
// shows category 4 (rsprox_transcripts/226/01637.txt, 01662.txt; live order in 242/900308.txt 1974-1991, 242/900231.txt 35465-35503).
const assert = require('node:assert/strict');
const path = require('node:path');
const { test, before } = require('node:test');
require('../dist/Server').Server.installProductionPathResolver();
const { CachePipeline } = require('../dist/game/cache/CachePipeline');
const { PluginManager } = require('../dist/plugins/PluginManager');
const { Player } = require('../dist/game/entity/impl/player/Player');
const { PlayerSession } = require('../dist/net/PlayerSession');
const Settings = require('../plugins/interface/Settings.plugin');

let core;
before(async () => {
  await CachePipeline.initialize(path.resolve(__dirname, '..'));
  PluginManager.loadFromDirectory(path.resolve(__dirname, '../plugins'));
  core = PluginManager.getCoreApi();
});

/** A setting's row in search results: its index in every searchable category's settings in turn (Settings.plugin.js catalog). */
function searchRowOf(settingId) {
  const ids = [];
  for (const [, structId] of [...core.CacheDefinitions.getEnumValues(422)].sort(([a], [b]) => a - b)) {
    const category = core.CacheDefinitions.getStructParams(Number(structId));
    for (const [, setting] of Settings.settingsEnumEntries(Number(category.get(745)))) {
      ids.push(Number(core.CacheDefinitions.getStructParams(Number(setting)).get(1077)));
    }
  }
  return ids.indexOf(settingId);
}

test('quest list settings button searches All Settings for "Quest List"', (t) => {
  const channel = { kind: 'test', remoteAddress: '127.0.0.1', isOpen: () => true, send: () => true, close() {}, onData() {}, onError() {}, onClose() {} };
  const player = new Player(new PlayerSession(channel));
  player.setIndex(731);
  player.setUsername('questset731');
  const out = player.getPacketSender();
  const scripts = [];
  const mounts = [];
  const order = [];
  const script = out.sendClientScript.bind(out);
  const mount = out.sendSubInterface.bind(out);
  const varbit = out.sendVarbit.bind(out);
  t.mock.method(out, 'sendClientScript', (...a) => { scripts.push(a); order.push(`script:${a[0]}`); return script(...a); });
  t.mock.method(out, 'sendSubInterface', (...a) => { mounts.push(a); order.push('mount'); return mount(...a); });
  t.mock.method(out, 'sendVarbit', (...a) => { order.push(`varbit:${a[0]}=${a[1]}`); return varbit(...a); });
  const categoryVarbit = core.CacheDefinitions.getVarbitId('settings_category');
  const searching = core.CacheDefinitions.getVarbitId('floater_is_searching');
  const listening = core.CacheDefinitions.getVarbitId('floater_search_listen_for_keyboard');

  const buttonId = core.CacheDefinitions.getComponentId('questlist:settings_button');
  PluginManager.emitInterfaceActionClick({
    player, buttonId, groupId: buttonId >>> 16, componentId: buttonId & 65535,
    action: 1, slot: -1, itemId: -1, handled: false,
  });

  assert.deepEqual(scripts[0], [5968, 'Quest List']);
  assert.ok(mounts.some((m) => m[1] === core.CacheDefinitions.getInterfaceId('settings')), 'All Settings opens');
  assert.equal(out.getVarbit(categoryVarbit), 4, 'first open of the session shows category 4 (900308 tick 39)');

  // The client only filters rows while its search is on.
  assert.equal(out.getVarbit(searching), 1, 'client search on');
  assert.equal(out.getVarbit(listening), 1, 'search listens for the keyboard');
  const flow = order.filter((e) => e === 'mount' || e.startsWith('script:') || e.startsWith(`varbit:${searching}=`) || e.startsWith(`varbit:${listening}=`));
  assert.deepEqual(flow, [`varbit:${searching}=1`, `varbit:${listening}=1`, 'script:5968', 'mount', 'script:4020']);

  // A row click resolves through the whole search list. Live clicked setting 214 at sub=327 (900308);
  // our slot is 214's index in the shared catalog's search order, looked up rather than hard-coded so a
  // catalog row added ahead of it (e.g. the browser's extra Chat row) cannot break the test.
  const slot = searchRowOf(214);
  assert.ok(slot >= 0, 'setting 214 is in the search list');
  const rows = core.CacheDefinitions.getComponentId('settings:settings_clickzone');
  PluginManager.emitInterfaceActionClick({
    player, buttonId: rows, groupId: rows >>> 16, componentId: rows & 65535,
    action: 1, slot, itemId: -1, handled: false,
  });
  assert.equal(player.getAttribute('settings:selected'), 214);

  // Closing All Settings lets the search go.
  PluginManager.emitCustomEvent('interface:closed', { player, interfaceId: core.CacheDefinitions.getInterfaceId('settings') });
  assert.equal(out.getVarbit(searching), 0);
  assert.equal(out.getVarbit(listening), 0);
});
