// Run after `yarn build`: node --test tests/temple-of-ikov-lucien-spawns.test.cjs
// Lucien is two world NPCs on ikov_lucien_vis (varbit 10753), as live has him (the user's rev 243
// capture TempleOfIkov ticks 212-3173, rsprox 1001578/1001663/1002171): ikov_lucien1 (13645) wanders
// the Flying Horse Inn and shows as 13609 at 0; ikov_lucien2 (13644) wanders his house and shows as
// 13608 (Talk-to) at 1 and 13607 (Talk-to, Attack) at 2; 3 hides both. Old saves move to the live stages.
const assert = require('node:assert/strict');
const { test, before } = require('node:test');
const path = require('node:path');
const { Server } = require('../dist/Server');
Server.installProductionPathResolver();
const { PluginManager } = require('../dist/plugins/PluginManager');
const { getRegisteredQuests } = require('../plugins/quests/QuestRuntime');
const register = require('../plugins/quests/quests/TempleOfIkov.Quest');

const VIS = 10753;
let login, stageChanged;
let quest, CacheDefinitions;
const spawned = [];

before(async () => {
  await require('../dist/game/cache/CachePipeline').CachePipeline.initialize(path.resolve(__dirname, '..'));
  CacheDefinitions = PluginManager.getCoreApi().CacheDefinitions;
  const api = new Proxy({
    core: PluginManager.getCoreApi(),
    onPlayerLogin: (fn) => { login = fn; },
    onCustomEvent: (name, fn) => { if (name === 'quest:stage-changed') stageChanged = fn; },
    emitCustomEvent: (name, event) => { if (name === 'quest:stage-changed') stageChanged?.(event); },
    spawnNpc: (spec) => { spawned.push(spec); return { id: spec.id }; },
    removeNpc() {},
  }, { get: (t, p) => (p in t ? t[p] : () => {}) });
  register(api);
  quest = getRegisteredQuests().findLast((entry) => entry.key === 'temple_of_ikov');
});

function player(attributes = {}) {
  const stored = new Map(Object.entries(attributes)), varps = new Map(), varbits = new Map();
  const sender = new Proxy({
    sendConfig(id, value) { varps.set(id, value); return sender; },
    getVarp: (id) => varps.get(id) ?? 0,
    sendVarbit(id, value) { varbits.set(id, value); return sender; },
    getVarbit: (id) => varbits.get(id) ?? 0,
  }, { get: (t, p) => (p in t ? t[p] : () => sender) });
  return {
    getAttribute: (key) => stored.get(key),
    setAttribute: (key, value) => stored.set(key, value),
    getPacketSender: () => sender,
    getUsername: () => 'ikovtester',
    isRegistered: () => true,
    sendMessage() {},
    varbits,
    varps,
  };
}

const shown = (p, base) => CacheDefinitions.resolveNpc(base, p.getPacketSender())?.id ?? -1;

test('the world spawns are the live multinpcs at the inn and the house, not private copies', () => {
  const spawns = require('../data/definitions/npc-spawns.json');
  const inn = spawns.filter((s) => s.id === 13645), house = spawns.filter((s) => s.id === 13644);
  assert.deepEqual(inn.map((s) => [s.x, s.y, s.level]), [[2574, 3322, 0]]);
  assert.deepEqual(house.map((s) => [s.x, s.y, s.level]), [[3122, 3484, 0]]);
  spawned.length = 0;
  login({ player: player() });
  assert.equal(spawned.length, 0, 'login spawns no Lucien of its own');
});

test('each stage shows the Lucien live shows', () => {
  const p = player();
  login({ player: p });
  const at = (stage) => { quest.setStage(p, stage); return [p.varbits.get(VIS), shown(p, 13645), shown(p, 13644)]; };
  assert.deepEqual([p.varbits.get(VIS), shown(p, 13645), shown(p, 13644)], [0, 13609, -1], 'before the start: the inn');
  assert.deepEqual(at(10), [0, 13609, -1], 'started: still at the inn');
  assert.deepEqual(at(20), [1, -1, 13608], 'the trap found: gone home, Talk-to only');
  assert.deepEqual(at(60), [1, -1, 13608]);
  assert.deepEqual(at(70), [2, -1, 13607], 'helping the Guardians: attackable');
  assert.deepEqual(at(80), [3, -1, -1], 'complete: neither');
});

test('old saves move to the live stages once', () => {
  const cases = [
    [{}, 10, 10],
    [{ 'temple-of-ikov:trap-disarmed': 1 }, 10, 20],
    [{ 'temple-of-ikov:trap-disarmed': 1, 'temple-of-ikov:trap-door-unlocked': 1 }, 10, 30],
    [{ 'temple-of-ikov:fire-warrior-defeated': 1 }, 10, 40],
    [{ 'temple-of-ikov:fire-warrior-defeated': 1, 'temple-of-ikov:met-winelda': 1 }, 10, 50],
    [{}, 50, 60],
    [{}, 60, 60],
    [{ 'quest.temple_of_ikov.side': 2 }, 70, 60],
    [{ 'quest.temple_of_ikov.side': 1 }, 60, 70],
    [{}, 80, 80],
    [{}, 0, 0],
  ];
  for (const [flags, old, expected] of cases) {
    const p = player({ ...flags, 'quest.temple_of_ikov.stage': old });
    login({ player: p });
    assert.equal(quest.getStage(p), expected, `${JSON.stringify(flags)} at ${old}`);
    assert.equal(p.getAttribute('temple-of-ikov:stage-layout'), 2);
    quest.setStage(p, 10);
    login({ player: p });
    assert.equal(quest.getStage(p), 10, 'a migrated save is not moved again');
  }
});

// The user's rev 243 capture TempleOfIkov: the journal at ikov 10 (tick 525), 50 (1504), 60 (1918) and 70 (2531).
test('the journal reads as live at each recorded stage', () => {
  const p = player({ 'temple-of-ikov:stage-layout': 2 });
  const plain = (stage) => {
    quest.setStage(p, stage);
    return quest.buildJournal(p, quest).map((line) => line.replace(/<col=800000>|<\/col>/g, ''));
  };
  const start = [
    'Lucien has asked me to retrieve the Staff of Armadyl from',
    'the Temple of Ikov. The entrance is near Hemenster. He has',
    'given me a pendant so I can enter the chamber of fear.',
  ];
  const dungeon = [
    'I have entered the chamber of fear. I found a trap on a lever',
    'and have disabled it. I pulled the lever; I went into another',
    'chamber and was attacked by a Fire Warrior! I killed it using',
    'arrows made of ice and my trusty bow.',
  ];
  const str = (lines) => lines.map((line) => `<str>${line}</str>`);
  assert.deepEqual(plain(10), start);
  assert.deepEqual(plain(50), [...str(start), ...str(dungeon), '',
    'My path is blocked by lava. Winelda will teleport me across if I', 'first get her twenty limpwurt roots']);
  assert.deepEqual(plain(60), [...str(start), ...str(dungeon), '',
    ...str(['My path was blocked by lava. Winelda teleported me across', 'after I got her twenty limpwurt roots.'])]);
  p.setAttribute('quest.temple_of_ikov.side', 1);
  assert.deepEqual(plain(70), [...str(start), ...str(dungeon), '',
    'I agreed to help the Guardians of Armadyl, I will kill Lucien. The',
    'guardians gave me a pendant that I will need to enable me to', 'attack him']);
  assert.equal(quest.buildJournal(p, quest)[8].includes('<col=800000>Guardians of Armadyl</col>'), true, 'highlighted as live');
});
