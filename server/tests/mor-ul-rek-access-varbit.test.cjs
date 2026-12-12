// Mor Ul Rek access varbit 5646 (INFERNO_SACRIFICED_FIRECAPE): 0 none, 1 cape shown to the guard,
// 2 cape sacrificed to the Inferno. RuneLite's Shortest Path opens the hot vent doors from it.
const assert = require('node:assert/strict');
const path = require('node:path');
const { before, after, test } = require('node:test');
require('../dist/Server').Server.installProductionPathResolver();
const { CachePipeline } = require('../dist/game/cache/CachePipeline');
const { PluginManager: PM } = require('../dist/plugins/PluginManager');
const { Player } = require('../dist/game/entity/impl/player/Player');
const { PlayerSession } = require('../dist/net/PlayerSession');

before(async () => {
  await CachePipeline.initialize(path.resolve(__dirname, '..'));
  PM.loadFromDirectory(path.resolve(__dirname, '../plugins'));
  PM.emitServerStartup({});
});
after(() => PM.emitServerShutdown({}));

function player(name) {
  const channel = { kind: 'test', remoteAddress: '127.0.0.1', isOpen: () => true, send: () => true, close() {}, onData() {}, onError() {}, onClose() {} };
  const p = new Player(new PlayerSession(channel)); p.setUsername(name);
  const sent = [];
  const sender = p.getPacketSender();
  sender.sendVarbit = (id, value) => { if (id === 5646) sent.push(value); };
  return { p, sent };
}

test('login sends 0 without access, 1 after showing the cape, 2 after the Inferno sacrifice', () => {
  const none = player('mur-none');
  PM.emitPlayerLogin({ player: none.p, username: none.p.getUsername() });
  assert.deepEqual(none.sent, [0]);

  const shown = player('mur-shown');
  shown.p.setAttribute('mor-ul-rek:access', true);
  PM.emitPlayerLogin({ player: shown.p, username: shown.p.getUsername() });
  assert.deepEqual(shown.sent, [1]);

  const sacrificed = player('mur-sacrificed');
  sacrificed.p.setAttribute('mor-ul-rek:access', true);
  sacrificed.p.setAttribute('inferno:cape-sacrificed', true);
  PM.emitPlayerLogin({ player: sacrificed.p, username: sacrificed.p.getUsername() });
  // The Inferno's own login sync grants access again, so 2 can arrive more than once.
  assert.ok(sacrificed.sent.length > 0 && sacrificed.sent.every((v) => v === 2), String(sacrificed.sent));
});

test('granting access sends the varbit straight away', () => {
  const { p, sent } = player('mur-grant');
  PM.emitCustomEvent('mor-ul-rek:grant-access', { player: p });
  assert.equal(p.getAttribute('mor-ul-rek:access'), true);
  assert.equal(sent.at(-1), 1);
  p.setAttribute('inferno:cape-sacrificed', true);
  PM.emitCustomEvent('mor-ul-rek:grant-access', { player: p });
  assert.equal(sent.at(-1), 2);
});
