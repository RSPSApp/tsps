// Run after `yarn build`: node --test tests/settings-wired-rows.test.cjs
// All Settings rows whose effect the client scripts (or our own code) already apply. Each row is in
// the cache with the type its handler expects, names the var the cache's own setting reader reads
// (script 6716 for toggles, 3962 for dropdowns), flips or sets it on click, and comes back at login.
const assert = require('node:assert/strict');
const { test, before } = require('node:test');
const { Server } = require('../dist/Server');
Server.installProductionPathResolver();

const { CachePipeline } = require('../dist/game/cache/CachePipeline');
const { CacheDefinitions } = require('../dist/game/cache/CacheDefinitions');
const { CacheIndexDat2 } = require('../dist/game/cache/codec/rs/cache/CacheIndex');
const { PluginManager } = require('../dist/plugins/PluginManager');
const Settings = require('../plugins/interface/Settings.plugin');
const settingsJson = require('../plugins/interface/data/settings.json').settings;
const barracuda = require('../plugins/skills/sailing/barracudatrials/Common.BarracudaTrials');

const TOGGLE = 0;
const DROPDOWN = 2;
// setting id -> the varbit its row sets. Toggles unless listed in DROPDOWNS. One row per line, by id.
const TOGGLES = {
  2: 4609,
  3: 4181,
  4: 5711,
  6: 5712,
  8: 4084,
  9: 10113,
  36: 4089,
  49: 4134,
  50: 5599,
  54: 4611,
  83: 11890,
  111: 12390,
  114: 12344,
  115: 12345,
  123: 12352,
  127: 12383,
  147: 10035,
  148: 12373,
  149: 12374,
  151: 12376,
  163: 12379,
  164: 12380,
  166: 12983,
  181: 13037,
  195: 13120,
  209: 13133,
  234: 13826,
  235: 13827,
  257: 5368,
  265: 14179,
  303: 14709,
  306: 5698,
  311: 14806,
  312: 6580,
  313: 8059,
  314: 8060,
  347: 4100,
  360: 15321,
  362: 15323,
  365: 9597,
  372: 1334,
  386: 10987,
  391: 11520,
  398: 11526,
  402: 11530,
  405: 11533,
  418: 11562,
  419: 71,
  430: 16116,
  441: 16621,
  442: 17772,
  460: 18132,
  461: 18135,
  463: 18137,
  464: 18138,
  465: 18143,
  466: 18140,
  467: 18144,
  472: 19615,
  473: 19646,
  474: 19647,
  476: 19681,
  493: 20158,
  500: 20362,
  501: 11624,
  505: 16774,
};
const DROPDOWNS = {
  1: 6374,
  86: 12135,
  150: 12375,
  207: 13132,
  392: 11522,
  462: 18136,
};
// All Settings rows the cache's own reader names a var for that were not saved at all: the browser client's
// toggle script flips them, and the next login forgot them. docs/settings.md, "Rows saved for the client".
const SAVED_TOGGLES = {
  47: 13036,
  112: 12342,
  116: 12346,
  118: 12347,
  120: 12349,
  121: 12350,
  122: 12351,
  146: 12372,
  172: 12977,
  173: 12980,
  175: 12978,
  176: 12981,
  178: 12979,
  179: 12982,
  182: 13039,
  184: 13082,
  190: 13088,
  210: 13136,
  212: 13666,
  229: 13831,
  230: 13832,
  231: 13833,
  232: 13834,
  242: 14167,
  243: 14165,
  245: 14172,
  247: 14174,
  251: 13982,
  252: 13981,
  260: 14170,
  261: 14168,
  268: 14180,
  269: 14181,
  270: 14189,
  271: 14182,
  272: 14183,
  273: 14185,
  274: 14186,
  275: 14187,
  276: 14188,
  277: 14184,
  317: 6254,
  321: 14869,
  333: 14870,
  335: 14874,
  337: 14876,
  339: 14872,
  343: 14879,
  344: 14878,
  346: 14885,
  366: 9606,
  368: 9622,
  408: 11557,
  409: 16115,
  410: 16112,
  413: 16111,
  414: 11558,
  415: 11559,
  416: 11518,
  417: 11519,
  447: 3212,
  453: 9538,
  475: 19648,
  503: 15913,
};
const SAVED_DROPDOWNS = {
  165: 13135,
  187: 13085,
  188: 13086,
  258: 14169,
  259: 14171,
  264: 14178,
  334: 14873,
  336: 14875,
  338: 14871,
  367: 9619,
  470: 19614,
};
// Live defaults that are not zero: the default-state logins in the rsprox captures.
const LIVE_DEFAULTS = {
  2: 1,
  150: 5,
  207: 3,
  234: 1,
  235: 1,
  257: 1,
  360: 1,
  466: 1,
};

const CLIENT_SCRIPTS = 12;
const TOGGLE_READER = 6716;
const DROPDOWN_READER = 3962;
const PUSH_VARP = 1;
const PUSH_VARBIT = 25;
const GOSUB = 40;
const SWITCH = 60;

const handlers = {};
const catalog = new Map();
const slots = new Map();

/** A client script's instructions and switch tables, as the client decodes them. */
function readScript(id) {
  const data = Buffer.from(CacheIndexDat2.fromStore(CLIENT_SCRIPTS, CachePipeline.getStore()).getArchive(id).getFile(0).data);
  const switchLength = data.readUInt16BE(data.length - 2);
  const end = data.length - 2 - switchLength - 16; // rev 241 scripts carry long local/argument counts
  let at = end + 16;
  const switches = [];
  for (let i = 0, n = data[at++]; i < n; i++) {
    const cases = new Map();
    for (let count = data.readUInt16BE(at), k = (at += 2, 0); k < count; k++, at += 8) cases.set(data.readInt32BE(at), data.readInt32BE(at + 4));
    switches.push(cases);
  }
  const ops = [];
  const operands = [];
  at = data.indexOf(0) + 1; // after the script's name
  while (at < end) {
    const op = data.readUInt16BE(at);
    at += 2;
    let operand = 0;
    if (op === 3) at = data.indexOf(0, at) + 1;
    else if (op === 61) at += 8;
    else if (op === 21 || op === 38 || op === 39 || op === 62 || op === 63 || op >= 100) operand = data[at++];
    else { operand = data.readInt32BE(at); at += 4; }
    ops.push(op);
    operands.push(operand);
  }
  return { ops, operands, switches };
}

/** The first instructions a reader script runs for one setting id. */
function readerCase(scriptId, settingId) {
  const script = readScript(scriptId);
  const pc = script.ops.indexOf(SWITCH);
  const offset = script.switches[script.operands[pc]].get(settingId);
  assert.notEqual(offset, undefined, `script ${scriptId} has a case for setting ${settingId}`);
  const start = pc + offset + 1;
  return script.ops.slice(start, start + 3).map((op, i) => [op, script.operands[start + i]]);
}

before(async () => {
  await CachePipeline.initialize();
  const api = {
    core: PluginManager.getCoreApi(),
    onInterfaceActionButton: (_id, fn) => { handlers[fn.name] = fn; },
    onPlayerLogin: (fn) => { handlers[fn.name] = fn; },
    onCustomEvent: (_name, fn) => { handlers[fn.name] = fn; },
    emitCustomEvent: () => {},
  };
  Settings.register(new Proxy(api, { get: (t, p) => (p in t ? t[p] : () => {}) }));
  for (const [, structId] of [...CacheDefinitions.getEnumValues(422)].sort(([a], [b]) => a - b)) {
    const category = CacheDefinitions.getStructParams(Number(structId));
    const settings = Settings.settingsEnumEntries(Number(category.get(745)));
    settings.forEach(([, s], slot) => {
      const params = CacheDefinitions.getStructParams(Number(s));
      const id = Number(params.get(1077));
      catalog.set(id, Number(params.get(1078) ?? 0));
      slots.set(id, { category: Number(category.get(743)), slot });
    });
  }
});

/** A player whose varbits live in their varps, as the client keeps them. */
function player(attributes = new Map()) {
  const varps = new Map();
  const bits = (id) => {
    const { baseVar, startBit, endBit } = CacheDefinitions.getVarbit(id);
    return { baseVar, startBit, mask: (2 ** (endBit - startBit + 1) - 1) };
  };
  const sender = {
    getVarp: (id) => varps.get(id) ?? 0,
    sendConfig(id, value) { varps.set(id, value); return sender; },
    getVarbit(id) { const b = bits(id); return ((varps.get(b.baseVar) ?? 0) >>> b.startBit) & b.mask; },
    sendVarbit(id, value) {
      const b = bits(id);
      varps.set(b.baseVar, ((varps.get(b.baseVar) ?? 0) & ~(b.mask << b.startBit)) | ((value & b.mask) << b.startBit));
      return sender;
    },
    sendClientScript() { return sender; },
    sendSubInterface() { return sender; },
    closeSubInterface() { return sender; },
  };
  return { varps, attributes, getAttribute: (k) => attributes.get(k), setAttribute: (k, v) => attributes.set(k, v), getPacketSender: () => sender };
}

/** Clicks a setting's row in its own category. */
function click(p, settingId) {
  const { category, slot } = slots.get(settingId);
  p.setAttribute('settings-view', category);
  return handlers.clickSetting({ player: p, slot });
}

function choose(p, settingId, option) {
  click(p, settingId);
  return handlers.clickDropdownOption({ player: p, slot: option * 3 });
}

test('every wired row is in the cache, is the type its handler expects, and names the var the cache reads', () => {
  for (const [rows, type, reader] of [[{ ...TOGGLES, ...SAVED_TOGGLES }, TOGGLE, TOGGLE_READER], [{ ...DROPDOWNS, ...SAVED_DROPDOWNS }, DROPDOWN, DROPDOWN_READER]]) {
    for (const [id, varbit] of Object.entries(rows)) {
      assert.equal(catalog.get(Number(id)), type, `setting ${id} is ${type === TOGGLE ? 'a toggle' : 'a dropdown'} in the cache`);
      assert.equal(settingsJson[id]?.varbit, varbit, `settings.json row ${id}`);
      assert.deepEqual(readerCase(reader, Number(id))[0], [PUSH_VARBIT, varbit], `script ${reader} reads varbit ${varbit} for setting ${id}`);
      assert.equal(settingsJson[id].default, LIVE_DEFAULTS[id], `setting ${id} default matches the captures`);
    }
  }
});

test('snow overlays show the inverse of the disabled varbit, and a click keeps that choice', () => {
  const SNOW = 436;
  const DISABLED = 16236;
  assert.equal(catalog.get(SNOW), TOGGLE);
  assert.equal(settingsJson[SNOW].varbit, DISABLED);
  assert.deepEqual(readerCase(TOGGLE_READER, SNOW), [[0, 1], [PUSH_VARBIT, DISABLED], [4001, 0]]);
  const p = player();
  assert.equal(p.getPacketSender().getVarbit(DISABLED), 0, 'a fresh account still shows the snow');
  assert.equal(click(p, SNOW), true);
  assert.equal(p.getPacketSender().getVarbit(DISABLED), 1, 'the click turns the overlays off');
  const next = player(p.attributes);
  handlers.restoreSettings({ player: next });
  assert.equal(next.getPacketSender().getVarbit(DISABLED), 1, 'the choice comes back at login');
});

test('a wired toggle flips on click, and its choice comes back at the next login', () => {
  for (const [id, varbit] of Object.entries({ ...TOGGLES, ...SAVED_TOGGLES })) {
    const p = player();
    handlers.restoreSettings({ player: p });
    const start = p.getPacketSender().getVarbit(varbit);
    assert.equal(click(p, Number(id)), true, `setting ${id} is handled`);
    assert.equal(p.getPacketSender().getVarbit(varbit), 1 - start, `setting ${id} flips varbit ${varbit}`);
    const next = player(p.attributes);
    handlers.restoreSettings({ player: next });
    assert.equal(next.getPacketSender().getVarbit(varbit), 1 - start, `setting ${id} is restored at login`);
  }
});

test('a wired dropdown sets its var to the option chosen, and keeps it at the next login', () => {
  for (const [id, varbit] of Object.entries({ ...DROPDOWNS, ...SAVED_DROPDOWNS })) {
    const p = player();
    assert.equal(choose(p, Number(id), 1), true);
    assert.equal(p.getPacketSender().getVarbit(varbit), 1);
    const next = player(p.attributes);
    handlers.restoreSettings({ player: next });
    assert.equal(next.getPacketSender().getVarbit(varbit), 1);
  }
});

test('a fresh account starts with the side panel setting live sends', () => {
  const p = player();
  handlers.restoreSettings({ player: p });
  assert.equal(p.getPacketSender().getVarbit(4609), 1);
});

test('dialogue catalog extension preserves cache data, is idempotent, and rejects ambiguous native metadata', t => {
  const native = new Map(CacheDefinitions.getEnumValues(1561));
  assert.deepEqual(Settings.settingsEnumEntries(1561, true), [...native], 'native clients use their raw cache rows');
  const extended = Settings.settingsEnumEntries(1561);
  assert.deepEqual([...CacheDefinitions.getEnumValues(1561)], [...native], 'the cache itself is never patched');
  const getEnums = CacheDefinitions.getEnumValues.bind(CacheDefinitions);
  t.mock.method(CacheDefinitions, 'getEnumValues', id => id === 1561 ? new Map(extended) : getEnums(id));
  assert.deepEqual(Settings.settingsEnumEntries(1561), extended, 'a future cache already listing303 needs no duplicate');
  t.mock.method(CacheDefinitions, 'getEnumValues', id => id === 1561 ? new Map([...extended, [extended.at(-1)[0] + 1, 4452]]) : getEnums(id));
  assert.throws(() => Settings.settingsEnumEntries(1561), /Ambiguous native dialogue-display/);
  const getStruct = CacheDefinitions.getStructParams.bind(CacheDefinitions);
  t.mock.method(CacheDefinitions, 'getStructParams', id => id === 4452 ? new Map([[1077,303],[1078,2]]) : getStruct(id));
  assert.throws(() => Settings.settingsEnumEntries(1561), /Unsupported native dialogue-display/);
});

test('Single mouse button mode flips varp 170, the var the cache reads it from, and keeps it at the next login', () => {
  const VARP_MOUSE_BUTTONS = 170;
  assert.equal(catalog.get(48), TOGGLE);
  assert.equal(settingsJson[48]?.varp, VARP_MOUSE_BUTTONS);
  assert.deepEqual(readerCase(TOGGLE_READER, 48)[0], [PUSH_VARP, VARP_MOUSE_BUTTONS]);
  const p = player();
  handlers.restoreSettings({ player: p });
  assert.equal(p.getPacketSender().getVarp(VARP_MOUSE_BUTTONS), 0);
  assert.equal(click(p, 48), true);
  assert.equal(p.getPacketSender().getVarp(VARP_MOUSE_BUTTONS), 1);
  const next = player(p.attributes);
  handlers.restoreSettings({ player: next });
  assert.equal(next.getPacketSender().getVarp(VARP_MOUSE_BUTTONS), 1);
});

const LOGINLOGOUT_PERMANENT = 1627;
const LOGINLOGOUT_SETTING = 12274;

test('Friend Login/Logout messages sets the two vars the cache reads it from, for each option', () => {
  assert.equal(catalog.get(44), DROPDOWN);
  assert.deepEqual(readerCase(DROPDOWN_READER, 44)[0], [GOSUB, 4487]);
  const reads = readScript(4487);
  const varbits = reads.ops.map((op, i) => op === PUSH_VARBIT && reads.operands[i]).filter(Boolean);
  assert.deepEqual([...new Set(varbits)].sort(), [LOGINLOGOUT_PERMANENT, LOGINLOGOUT_SETTING].sort());
  // Script 4487: loginlogout_permanent when it is set, else loginlogout_setting.
  const shown = (p) => p.getPacketSender().getVarbit(LOGINLOGOUT_PERMANENT) || p.getPacketSender().getVarbit(LOGINLOGOUT_SETTING);
  for (const option of [2, 1, 0]) {
    const p = player();
    assert.equal(choose(p, 44, option), true);
    assert.equal(shown(p), option, `option ${option} reads back as itself`);
    const next = player(p.attributes);
    handlers.restoreSettings({ player: next });
    assert.equal(shown(next), option, `option ${option} is restored at login`);
  }
});

test('Enable separating hours changes only its bit of the varp it shares with precise timing and the collection log rows', () => {
  const p = player();
  const sender = p.getPacketSender();
  const varp = CacheDefinitions.getVarbit(11890).baseVar;
  assert.equal(varp, CacheDefinitions.getVarbit(11866).baseVar, 'precise timing shares it');
  sender.sendVarbit(11866, 1).sendVarbit(11959, 3);
  const others = () => [sender.getVarbit(11866), sender.getVarbit(11959)];
  click(p, 83);
  assert.equal(sender.getVarbit(11890), 1);
  assert.deepEqual(others(), [1, 3]);
  // The client also flips it locally and transmits the whole varp first: the click must not undo it.
  const transmitted = sender.getVarp(varp) & ~(1 << CacheDefinitions.getVarbit(11890).startBit);
  sender.sendConfig(varp, transmitted);
  handlers.handleSettingsVarpTransmit({ player: p, varpId: varp, value: transmitted });
  click(p, 83);
  assert.equal(sender.getVarbit(11890), 0, 'the transmitted value stands');
  assert.deepEqual(others(), [1, 3]);
  const next = player(p.attributes);
  handlers.restoreSettings({ player: next });
  assert.equal(next.getPacketSender().getVarbit(11890), 0);
});

test('a Barracuda Trials "effects off" choice saved before the row existed moves into the setting once', () => {
  const emitted = [];
  barracuda.init({ core: PluginManager.getCoreApi(), emitCustomEvent: (name, event) => emitted.push([name, event.settingId, event.value]) });
  const p = player();
  const [first, second] = barracuda.trials;
  p.setAttribute(barracuda.PROGRESS_ATTRIBUTE, {
    [first.key]: { extra: { effectsOff: true, dontAskEffects: true } },
    [second.key]: { extra: { effectsOff: true } },
  });
  barracuda.sendProgress(p);
  assert.deepEqual(emitted, [['settings:set', 460, 1]]);
  assert.deepEqual(barracuda.trialProgress(p, first).extra, { dontAskEffects: true });
  assert.deepEqual(barracuda.trialProgress(p, second).extra, {});
  barracuda.sendProgress(p);
  assert.equal(emitted.length, 1, 'later progress updates leave the setting to the player');
});

test('Show mouseover text is sent at login as the player left it, shown by default', () => {
  const login = (p) => { handlers.restoreSettings({ player: p }); handlers.sendMouseoverText({ player: p }); };
  const fresh = player();
  fresh.getPacketSender().sendVarbit(10035, 1);
  login(fresh);
  assert.equal(fresh.getPacketSender().getVarbit(10035), 0, 'a fresh account sees the text');
  click(fresh, 147);
  assert.equal(fresh.getPacketSender().getVarbit(10035), 1, 'the row hides it');
  const next = player(fresh.attributes);
  login(next);
  assert.equal(next.getPacketSender().getVarbit(10035), 1, 'and it stays hidden after a relog');
});
