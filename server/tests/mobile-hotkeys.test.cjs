// Run after `yarn build`: node --test tests/mobile-hotkeys.test.cjs
// Mobile hotkeys: login sends the live packed defaults (or the saved varps), the client
// transmits assignment and setting changes, and Customise opens Hotkey Settings.
const assert = require('node:assert/strict');
const { test, before } = require('node:test');
const { Server } = require('../dist/Server');
Server.installProductionPathResolver();

const { CachePipeline } = require('../dist/game/cache/CachePipeline');
const { CacheDefinitions } = require('../dist/game/cache/CacheDefinitions');
const { PluginManager } = require('../dist/plugins/PluginManager');
const { MOBILE_CLIENT_ATTRIBUTE } = require('../dist/net/protocol/ClientProtocol');
const Hotkeys = require('../plugins/interface/Hotkeys.plugin');
const Settings = require('../plugins/interface/Settings.plugin');

const handlers = { login: [], bootstrap: [], transmit: [], click: [] };
const settingsHandlers = {};
const clickedHandlers = [];
const slots = new Map();

before(async () => {
  await CachePipeline.initialize();
  const hotkeysApi = {
    core: PluginManager.getCoreApi(),
    persistAttribute() {},
    onPlayerLogin: (fn) => handlers.login.push(fn),
    onCustomEvent: (name, fn) => {
      if (name === 'player:bootstrap-complete') handlers.bootstrap.push(fn);
      if (name === 'player:varp-transmit') handlers.transmit.push(fn);
    },
    onInterfaceActionClick: (fn) => handlers.click.push(fn),
  };
  Hotkeys.register(hotkeysApi);

  const settingsApi = {
    core: PluginManager.getCoreApi(),
    persistAttribute() {},
    onInterfaceActionButton: (_id, fn) => { settingsHandlers[fn.name] = fn; },
    onPlayerLogin: (fn) => { settingsHandlers[fn.name] = fn; },
    onCustomEvent: (name, fn) => {
      settingsHandlers[fn.name] = fn;
      if (name === 'settings:setting-clicked') clickedHandlers.push(fn);
    },
    emitCustomEvent: (name, request) => {
      if (name === 'settings:setting-clicked') for (const fn of clickedHandlers) fn(request);
    },
  };
  Settings.register(new Proxy(settingsApi, { get: (t, p) => (p in t ? t[p] : () => {}) }));
  for (const [, structId] of [...CacheDefinitions.getEnumValues(422)].sort(([a], [b]) => a - b)) {
    const category = CacheDefinitions.getStructParams(Number(structId));
    const settings = [...CacheDefinitions.getEnumValues(Number(category.get(745)))].sort(([a], [b]) => a - b);
    settings.forEach(([, s], slot) => {
      const id = Number(CacheDefinitions.getStructParams(Number(s)).get(1077));
      slots.set(id, { category: Number(category.get(743)), slot });
    });
  }
});

function player(attributes = new Map(), mobile = false) {
  const varps = new Map();
  const opened = [];
  const scripts = [];
  const bits = (id) => {
    const { baseVar, startBit, endBit } = CacheDefinitions.getVarbit(id);
    return { baseVar, startBit, mask: (2 ** (endBit - startBit + 1) - 1) };
  };
  const sender = {
    getVarp: (id) => varps.get(id) ?? 0,
    sendConfig(id, value) { varps.set(id, value); return sender; },
    noteClientVarp(id, value) { varps.set(id, value); },
    getVarbit(id) { const b = bits(id); return ((varps.get(b.baseVar) ?? 0) >>> b.startBit) & b.mask; },
    sendVarbit(id, value) {
      const b = bits(id);
      varps.set(b.baseVar, ((varps.get(b.baseVar) ?? 0) & ~(b.mask << b.startBit)) | ((value & b.mask) << b.startBit));
      return sender;
    },
    sendInterface(id) { opened.push(id); return sender; },
    sendClientScript(...args) { scripts.push(args); return sender; },
    sendClientScriptLater() { return sender; },
    sendMessage() { return sender; },
  };
  if (mobile) attributes.set(MOBILE_CLIENT_ATTRIBUTE, true);
  return {
    varps, opened, scripts, attributes,
    getAttribute: (k) => attributes.get(k),
    setAttribute: (k, v) => attributes.set(k, v),
    getPacketSender: () => sender,
    sendMessage() {},
  };
}

function restore(p) {
  for (const fn of handlers.login) fn({ player: p });
  settingsHandlers.restoreSettings({ player: p });
}

function transmit(p, varpId) {
  const value = p.getPacketSender().getVarp(varpId);
  const transmission = { player: p, varpId, value, handled: false };
  for (const fn of handlers.transmit) fn(transmission);
  settingsHandlers.handleSettingsVarpTransmit(transmission);
}

test('the hotkey varbits sit on the varps live sends at login', () => {
  assert.equal(CacheDefinitions.getVarbit(11534).baseVar, 4504);
  assert.equal(CacheDefinitions.getVarbit(11539).baseVar, 4504);
  assert.equal(CacheDefinitions.getVarbit(11540).baseVar, 4505);
  assert.equal(CacheDefinitions.getVarbit(11545).baseVar, 4506);
  assert.equal(CacheDefinitions.getVarbit(11550).baseVar, 4507);
  assert.equal(CacheDefinitions.getVarbit(11555).baseVar, 4507);
  assert.equal(CacheDefinitions.getVarbit(11557).baseVar, 3053);
  assert.equal(CacheDefinitions.getVarbit(11558).baseVar, 3053);
  assert.equal(CacheDefinitions.getVarbit(11559).baseVar, 3053);
  assert.equal(CacheDefinitions.getComponentId('osm_hotkeys:master_toggle'), (892 << 16) | 16);
  assert.equal(CacheDefinitions.getInterfaceId('hotkey_settings_new'), 891);
  assert.equal(CacheDefinitions.getComponentId('toplevel_osm:hotkeys'), (601 << 16) | 40);
});

test('a new login receives the live packed hotkey defaults', () => {
  const p = player();
  restore(p);
  for (const [varp, value] of Object.entries(Hotkeys.DEFAULT_VARPS)) {
    assert.equal(p.getPacketSender().getVarp(Number(varp)), value, `varp ${varp}`);
  }
  assert.equal(p.getPacketSender().getVarbit(11557), 0, 'Show hotkeys stays on');
  assert.equal(p.getPacketSender().getVarbit(11558), 0, 'left-side panels stay off');
  assert.equal(p.getPacketSender().getVarbit(11559), 0, 'empty slots stay hidden');
});

test('saved assignments and settings come back at the next login', () => {
  const p = player();
  restore(p);
  p.getPacketSender().sendVarbit(11534, 6);
  p.getPacketSender().sendVarbit(11558, 1);
  transmit(p, 4504);
  transmit(p, 3053);
  const next = player(p.attributes);
  restore(next);
  assert.equal(next.getPacketSender().getVarbit(11534), 6);
  assert.equal(next.getPacketSender().getVarbit(11558), 1, 'left-side panels follow saved varbit 11558');
  assert.equal(next.getPacketSender().getVarp(4505), Hotkeys.DEFAULT_VARPS[4505], 'untouched loadouts keep the live default');
});

test('All Settings 408 flipped in the client is kept and is not toggled twice', () => {
  const p = player();
  restore(p);
  p.getPacketSender().sendVarbit(11557, 1);
  transmit(p, 3053);
  const { category, slot } = slots.get(408);
  p.setAttribute('settings-view', category);
  settingsHandlers.clickSetting({ player: p, slot });
  assert.equal(p.getPacketSender().getVarbit(11557), 1, 'the click does not undo the transmitted flip');
  const next = player(p.attributes);
  restore(next);
  assert.equal(next.getPacketSender().getVarbit(11557), 1);
});

test('All Settings 413 and a hotkey tap-to-drop toggle share varp 4507 and survive relog', () => {
  const p = player();
  restore(p);
  p.getPacketSender().sendVarbit(16111, 1);
  transmit(p, 4507);
  const { category, slot } = slots.get(413);
  p.setAttribute('settings-view', category);
  settingsHandlers.clickSetting({ player: p, slot });
  assert.equal(p.getPacketSender().getVarbit(16111), 1, 'the click does not undo the transmitted flip');
  const next = player(p.attributes);
  restore(next);
  assert.equal(next.getPacketSender().getVarbit(16111), 1, 'saved tap-to-drop comes back on 4507');
  next.getPacketSender().sendVarbit(16111, 0);
  transmit(next, 4507);
  const afterHotkey = player(next.attributes);
  restore(afterHotkey);
  assert.equal(afterHotkey.getPacketSender().getVarbit(16111), 0, 'a later hotkey toggle is not overwritten by the old All Settings value');
});

test('hotkey NPC tagging and tile highlighting survive relog from the transmitted varps', () => {
  const p = player();
  restore(p);
  p.getPacketSender().sendVarbit(11518, 1);
  p.getPacketSender().sendVarbit(14168, 1);
  p.getPacketSender().sendVarbit(14169, 1);
  p.getPacketSender().sendVarbit(14170, 1);
  p.getPacketSender().sendVarbit(14171, 2);
  p.getPacketSender().sendVarbit(16112, 1);
  transmit(p, 3416);
  transmit(p, 4660);
  const next = player(p.attributes);
  restore(next);
  assert.equal(next.getPacketSender().getVarbit(11518), 1, 'saved NPC tagging comes back on 3416');
  assert.equal(next.getPacketSender().getVarbit(14168), 1, 'saved NPC highlight mode comes back on 3416');
  assert.equal(next.getPacketSender().getVarbit(14169), 1, 'saved NPC highlight name comes back on 3416');
  assert.equal(next.getPacketSender().getVarbit(14170), 1, 'saved NPC highlight outline comes back on 3416');
  assert.equal(next.getPacketSender().getVarbit(14171), 2, 'saved NPC highlight tile comes back on 3416');
  assert.equal(next.getPacketSender().getVarbit(16112), 1, 'saved tile highlighting comes back on 4660');
});

test('Customise on the mobile hotkey button opens Hotkey Settings and runs its init script', () => {
  const p = player(new Map(), true);
  const event = { player: p, buttonId: CacheDefinitions.getComponentId('osm_hotkeys:master_toggle'), action: 2, handled: false };
  for (const fn of handlers.click) fn(event);
  assert.equal(event.handled, true);
  assert.deepEqual(p.opened, [891]);
  assert.deepEqual(p.scripts, [[2095]]);
});

test('Customise on a desktop client does not open Hotkey Settings', () => {
  const p = player();
  const event = { player: p, buttonId: CacheDefinitions.getComponentId('osm_hotkeys:master_toggle'), action: 2, handled: false };
  for (const fn of handlers.click) fn(event);
  assert.equal(event.handled, false);
  assert.deepEqual(p.opened, []);
});
