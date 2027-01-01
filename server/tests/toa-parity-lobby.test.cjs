// Run after `yarn build`: node --test tests/toa-parity-lobby.test.cjs
const assert = require('node:assert/strict');
const { test } = require('node:test');

const { Server } = require('../dist/Server');
Server.installProductionPathResolver();

const { PluginManager } = require('../dist/plugins/PluginManager');
const { TaskManager } = require('../dist/game/task/TaskManager');
const Shared = require('../plugins/minigames/toa/Shared.TombsOfAmascut');

const bind = () => Shared.bind({ core: PluginManager.getCoreApi(), emitCustomEvent: () => {} });

test('a room change: minimap a tick after the fade out, the move on the third, the fade in on the fourth', () => {
  bind();
  const log = [];
  let tick = 0;
  const note = (what) => log.push([tick, what]);
  const player = {
    getPacketSender: () => ({
      mountSubInterface: (uid, group, type, options) => note(options.postScripts[0].args[1] === 255 ? 'fade out' : 'fade in'),
      sendVarbit: (id, value) => note(`${id}=${value}`),
      closeSubInterfaceMount: () => note('close'),
    }),
  };
  Shared.fadeMove(player, () => note('move'));
  for (tick = 1; tick <= 8; tick++) TaskManager.process();
  assert.deepEqual(log, [
    [0, 'fade out'], [0, '12393=1'], [1, '6719=2'], [3, 'move'],
    [4, 'fade in'], [4, '6719=0'], [4, '12393=0'], [6, 'close'],
  ]);
});

test('a jingle silences area music first and has the area track started again; other modes keep theirs', () => {
  const { PlayerSession } = require('../dist/net/PlayerSession');
  const { Music } = require('../dist/game/Music');
  const session = Object.create(PlayerSession.prototype);
  let mode = Music.AREA_MODE;
  const sent = [];
  Object.assign(session, {
    player: { getAudioSettings: () => ({ [Music.MODE_VARP]: mode }) },
    sendClientPacket: (packet) => sent.push(packet),
    startingAreaTrack: false, lastMusicTrack: 740, lastResolvedMusicTracks: [730],
  });
  assert.equal(session.silenceForJingle(), true);
  assert.equal(sent.length, 1, 'silence');
  assert.equal(session.getCurrentMusicTrack(), -1);
  assert.equal(session.lastResolvedMusicTracks, undefined, 'the next flush starts the area track');
  mode = Music.AREA_MODE + 1;
  session.lastMusicTrack = 740;
  assert.equal(session.silenceForJingle(), false);
  assert.equal(sent.length, 1);
  assert.equal(session.getCurrentMusicTrack(), 740);
});

test('the invocation board survives a save: it is registered, and saves as plain bitmaps', () => {
  const { PlayerSave } = require('../dist/game/entity/impl/player/persistence/PlayerSave');
  const { InvocationSettings } = require('../plugins/minigames/toa/Invocations.TombsOfAmascut');
  const board = new InvocationSettings([5, 0, 1], 3);
  assert.deepEqual(PlayerSave.cloneAttribute('toa:invocation-settings', board), { bitmaps: [5, 0, 1], kcRequirement: 3 });
  const keys = [];
  const noop = () => {};
  const api = new Proxy({ core: PluginManager.getCoreApi(), persistAttribute: (key) => keys.push(key) }, {
    get: (target, key) => (key in target ? target[key] : noop),
  });
  require('../plugins/minigames/toa/Lobby.TombsOfAmascut')(api);
  assert.ok(keys.includes('toa:invocation-settings'));
});

test('the Nexus and the burial chamber name their own music', () => {
  bind();
  const State = require('../plugins/minigames/toa/RaidState.TombsOfAmascut');
  const rooms = new Map();
  const original = State.registerRoom;
  State.registerRoom = (key, Room) => rooms.set(key, Room);
  const noop = () => {};
  const api = new Proxy({ core: PluginManager.getCoreApi() }, { get: (target, key) => (key in target ? target[key] : noop) });
  for (const unit of ['Nexus', 'Rewards']) require(`../plugins/minigames/toa/${unit}.TombsOfAmascut`)(api);
  State.registerRoom = original;
  assert.equal(Object.create(rooms.get('MAIN_HALL').prototype).getMusicTrack(), 730);
  assert.equal(Object.create(rooms.get('REWARD').prototype).getMusicTrack(), 731);
});

test('Osmumten faces as live in each boss room', () => {
  const { APMEKEN_BOSS, SCABARAS_BOSS, HET_BOSS, CRONDIS_BOSS } = Shared.ROOMS;
  assert.deepEqual([APMEKEN_BOSS, SCABARAS_BOSS, HET_BOSS, CRONDIS_BOSS].map((room) => room.osmumten.face), [3, 3, 4, 4]);
});

test('a noted common is kept unnoted in the chest and comes out as a note', (t) => {
  bind();
  const { ItemIdentifiers: I } = require('../dist/util/ItemIdentifiers');
  const { CachePipeline } = require('../dist/game/cache/CachePipeline');
  CachePipeline.initialize();
  const Loot = require('../plugins/minigames/toa/Loot.TombsOfAmascut');
  const note = Loot.notedId(I.FOSSILISED_DUNG);
  assert.notEqual(note, I.FOSSILISED_DUNG);
  const Rewards = require('../plugins/minigames/toa/Rewards.TombsOfAmascut');
  const added = [];
  const attributes = new Map([['toa:loot', [{ id: I.FOSSILISED_DUNG, amount: 1, noted: true }]]]);
  const player = {
    getAttribute: (key) => attributes.get(key), setAttribute: (key, value) => attributes.set(key, value),
    getInventory: () => ({ getAddableAmount: () => 1, add: (item) => added.push(item.getId()), refreshItems() {} }),
    getPacketSender: () => new Proxy({}, { get: (_, key) => (key === 'isSubInterfaceOpen' ? () => true : () => {}) }),
  };
  const buttons = [];
  const noop = () => {};
  const api = new Proxy({ core: PluginManager.getCoreApi() }, {
    get: (target, key) => key in target ? target[key]
      : key === 'onInterfaceActionButton' ? (uid, handler) => buttons.push(handler) : noop,
  });
  Rewards(api);
  const takeAll = buttons.find((handler) => handler.name === 'clickInventoryAll');
  takeAll({ player });
  assert.deepEqual(added, [note]);
});

test('a boss that raises path levels plays the rumbling with its message', () => {
  bind();
  const { Raid } = require('../plugins/minigames/toa/RaidState.TombsOfAmascut');
  const sounds = [];
  const player = { getPacketSender: () => ({ sendSound: (...args) => sounds.push(args) }) };
  const raid = Object.assign(Object.create(Raid.prototype), {
    settings: { isActive: (key) => key === 'WALK_THE_PATH' }, players: [player], pathsCompleted: [], pathLevels: [0, 0, 0, 0],
    broadcast: () => {}, sendPathLevels: () => {},
  });
  raid.completePath('CRONDIS');
  assert.deepEqual(sounds, [[1678, 20, 90]], 'once, though two paths rose');
});

test('a boss kill restores spec, run, poison and every drained level, and keeps boosts', () => {
  bind();
  const State = require('../plugins/minigames/toa/RaidState.TombsOfAmascut');
  const { Skill } = require('../dist/game/model/Skill');
  const { CombatSpecial } = require('../dist/game/content/combat/CombatSpecial');
  const levels = new Map([[Skill.HITPOINTS, 18], [Skill.PRAYER, 0], [Skill.MAGIC, 89], [Skill.ATTACK, 125]]);
  const done = [];
  const player = {
    isFinishingDeath: () => false,
    getSkillManager: () => ({
      getRestingLevel: () => 99,
      getCurrentLevel: (skill) => levels.get(skill) ?? 99,
      setCurrentLevels: (skill, level) => levels.set(skill, level),
    }),
    setSpecialPercentage: (value) => done.push(['spec', value]),
    setPoisonDamage: (value) => done.push(['poison', value]),
    setVenomed: (value) => done.push(['venom', value]),
    setRunEnergy: (value) => done.push(['run', value]),
    getPacketSender: () => ({ sendRunEnergy: () => {} }),
  };
  const update = CombatSpecial.updateBar;
  CombatSpecial.updateBar = () => {};
  try {
    State.restoreAfterBoss(player);
  } finally {
    CombatSpecial.updateBar = update;
  }
  assert.deepEqual([...levels.values()], [99, 99, 99, 125]);
  assert.deepEqual(done, [['spec', 100], ['poison', 0], ['venom', false], ['run', 100]]);
});

test('a cache of runes opens into one rune type by the Wiki\'s three tiers', (t) => {
  bind();
  const { ItemIdentifiers: I } = require('../dist/util/ItemIdentifiers');
  const { CachePipeline } = require('../dist/game/cache/CachePipeline');
  const { ItemDefinition } = require('../dist/game/definition/ItemDefinition');
  CachePipeline.initialize();
  const actions = new Map();
  const noop = () => {};
  const api = new Proxy({ core: PluginManager.getCoreApi() }, {
    get: (target, key) => key in target ? target[key]
      : key === 'onItemAction' ? (name, options) => actions.set(name, options) : noop,
  });
  require('../plugins/minigames/toa/Items.TombsOfAmascut')(api);
  const open = actions.get('Cache of runes').Open;
  assert.equal(ItemDefinition.forId(I.CACHE_OF_RUNES).getName(), 'Cache of runes');
  for (const [tier, min, max] of [[0, 500, 1000], [6, 1000, 1500], [9, 3000, 3000]]) {
    const added = [];
    const removed = [];
    let roll = 0;
    t.mock.method(Shared, 'random', (low, high) => (roll++ === 0 ? tier : high));
    t.mock.method(Shared, 'randomOf', (list) => list[1]);
    open({ player: { getInventory: () => ({
      getAmount: () => 0, deleteAtSlot: (slot) => removed.push(slot),
      addItem: (item) => added.push([item.getId(), item.getAmount()]), refreshItems: noop,
    }) }, slot: 4 });
    assert.deepEqual(removed, [4]);
    assert.deepEqual(added, [[I.BLOOD_RUNE, max]]);
    assert.ok(max >= min);
  }
});

function boardPlayer(bitmaps) {
  const attributes = new Map([['toa:invocation-settings', { bitmaps, kcRequirement: 0 }]]);
  return {
    getAttribute: (key) => attributes.get(key),
    setAttribute: (key, value) => attributes.set(key, value),
    getUsername: () => 'raider',
    getDisplayName: () => 'raider',
    getPacketSender: () => ({ sendVarbit() {}, sendString() {} }),
    stored: () => [...attributes.get('toa:invocation-settings').bitmaps],
  };
}

test('a new leader takes the party\'s board without losing their own stored one', () => {
  bind();
  const Parties = require('../plugins/minigames/toa/Parties.TombsOfAmascut');
  const [first, second] = [boardPlayer([1, 0, 0]), boardPlayer([7, 7, 7])];
  const party = Parties.createParty(first);
  party.addPlayer(second);
  party.leave(first, false);
  assert.deepEqual([...party.settings.bitmaps], [1, 0, 0]);
  assert.deepEqual(second.stored(), [7, 7, 7]);
  party.leave(second, false);
});

test('a new leader\'s edits in a raid leave the old leader\'s stored board alone', () => {
  bind();
  const Parties = require('../plugins/minigames/toa/Parties.TombsOfAmascut');
  const [first, second] = [boardPlayer([1, 0, 0]), boardPlayer([4, 0, 0])];
  const party = Parties.createParty(first);
  party.addPlayer(second);
  party.raid = {};
  party.leave(first, false);
  party.settings.clear();
  party.saveBoard(second);
  assert.deepEqual(first.stored(), [1, 0, 0]);
  assert.deepEqual(second.stored(), [0, 0, 0]);
  party.raid = null;
  party.leave(second, false);
});

test('a leader back from a logout saves what they set on their new session', () => {
  bind();
  const Parties = require('../plugins/minigames/toa/Parties.TombsOfAmascut');
  const before = boardPlayer([1, 0, 0]);
  const party = Parties.createParty(before);
  const after = boardPlayer([1, 0, 0]);
  Parties.rejoinParty(party, after, before);
  party.settings.load([64, 0, 0]);
  party.saveBoard(after);
  assert.deepEqual(after.stored(), [64, 0, 0]);
  party.leave(after, false);
});
