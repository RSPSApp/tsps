// From server/: node --test tests/lovakengj-minecarts.test.cjs (after yarn build).
//
// The Lovakengj Minecart Network against the OSRS Wiki (Lovakengj_Minecart_Network, the
// conductors' transcripts): the twelve stations, the list, the 20-coin fare and its waiver after
// The Forsaken Tower, the "already there" line and the conductors the spawns lack.
const assert = require('node:assert/strict');
const path = require('node:path');
const { before, beforeEach, test } = require('node:test');
const freeToAct = require('./free-to-act.cjs');
const { Server } = require('../dist/Server');
Server.installProductionPathResolver();
const { PluginManager } = require('../dist/plugins/PluginManager');
const { CachePipeline } = require('../dist/game/cache/CachePipeline');
const core = PluginManager.getCoreApi();
const { Player } = require('../dist/game/entity/impl/player/Player');
const { PlayerSession } = require('../dist/net/PlayerSession');
const { HeadlessBinaryChannel } = require('../dist/net/BinaryChannel');
const { ClientConnection } = require('../dist/net/NetworkBuilder');

let Common, Travel, QuestRuntime, tasks, starts, spawned, questDone;

before(async () => {
  await CachePipeline.initialize(path.resolve(__dirname, '..'));
  Common = require('../plugins/world/lovakengjminecarts/Common.LovakengjMinecarts');
  Travel = require('../plugins/world/lovakengjminecarts/Travel.LovakengjMinecarts');
  QuestRuntime = require('../plugins/quests/QuestRuntime');
  const api = new Proxy({
    ...PluginManager.createApi('LovakengjMinecartsTest'),
    core: { ...core, TaskManager: { submit: (task) => { task.setRunning(true); tasks.push(task); } } },
    emitCustomEvent(name, event) { if (name === 'npc-dialogue:start') starts.push(event); },
    spawnNpc: (def) => { spawned.push(def); return def; },
  }, { get: (target, key) => target[key] ?? (() => {}) });
  require('../plugins/world/LovakengjMinecarts.plugin').register(api);
  const original = QuestRuntime.getRegisteredQuests;
  QuestRuntime.getRegisteredQuests = () => [{ name: 'The Forsaken Tower', isComplete: () => questDone }, ...original()];
});

beforeEach(() => {
  tasks = [];
  starts = [];
  spawned = [];
  questDone = false;
});

function flush() {
  for (let i = 0; i < 8 && tasks.length; i++) {
    const due = tasks;
    tasks = [];
    for (const task of due) if (task.tick()) tasks.push(task);
  }
}

const loc = (x, y) => new core.Location(x, y, 0);

function fakePlayer(x = 1519, y = 3732, coins = 100) {
  let tile = loc(x, y);
  let money = coins, mount;
  const player = {
    messages: [], scripts: [], dialogues: [], interface: -1, blocked: false,
    getLocation: () => tile,
    moveTo: (to) => { tile = to; },
    isRegistered: () => true,
    getSession: () => ({ getChannel: () => ({ readyState: 1 }) }),
    getHitpoints: () => 99,
    sendMessage: (m) => player.messages.push(m),
    getInterfaceId: () => player.interface,
    setInterfaceId: (id) => { player.interface = id; },
    getMovementQueue: () => ({ isMovementBlocked: () => player.blocked, setBlockMovement: (b) => { player.blocked = b; }, reset() {} }),
    getDialogueManager: () => ({ startDialogues: (chain) => player.dialogues.push(chain) }),
    getPacketSender: () => ({
      // This legacy mock models main-slot occupancy; native lifetime identity is checked in npc-services-room.
      getSubInterfaceAt: (targetUid) => mount?.targetUid === targetUid ? mount : undefined,
      closeSubInterfaceMount: (current) => { if (mount === current) mount = undefined; },
      sendInterfaceRemoval: () => { player.interface = -1; mount = undefined; },
      sendInterface: (id) => {
        player.interface = id;
        mount = { targetUid: (161 << 16) | 16, groupId: id, type: 0 };
      },
      sendClientScript: (...args) => player.scripts.push(args),
      sendSoundEffect() {}, sendString() {}, getVarp: () => 0, getVarbit: () => 0, sendVarbit() {}, getBusyWrites: () => 1, isBusyModal: () => false,
      sendInterfaceFlagsRange() {}, sendSubInterface() {}, closeSubInterface() {},
      mountSubInterface: (targetUid, groupId) => (mount = { targetUid, groupId }),
    }),
    getInventory: () => ({
      getAmount: (id) => (id === 995 ? money : 0),
      delete: (id, n) => { if (id === 995) money -= n; },
    }),
    coins: () => money,
  };
  return freeToAct(player);
}

const station = (key) => Common.data.stations.find((s) => s.key === key);
const at = (player) => [player.getLocation().getX(), player.getLocation().getY()];

test('the twelve stations in the Wiki\'s order, each conductor from the cache with an "already there" line', () => {
  assert.deepEqual(Common.data.stations.map((s) => s.label), [
    'Arceuus', 'Farming Guild', 'Hosidius South', 'Hosidius West', 'Kingstown', 'Kourend Woodland',
    'Lovakengj', 'Mount Quidamortem', 'Northern Tundras', 'Port Piscarilius', 'Shayzien East', 'Shayzien West',
  ]);
  assert.deepEqual(Common.data.stations.map((s) => s.npcId), [7231, 12702, 12703, 7228, 12704, 12705, 7227, 7619, 12706, 7229, 7230, 12707]);
  assert.ok(Common.data.stations.every((s) => s.alreadyThere), 'every conductor has the transcript line');
  assert.equal(station('lovakengj').alreadyThere, 'standard-dialogue-attempting-to-travel-to-lovakengj-while-already-there');
  assert.equal(Common.ids.menu, 187);
  assert.equal(Common.ids.minecart, 28835);
});

test('Travel on a conductor opens the list; a pick rides there for 20 coins', () => {
  const player = fakePlayer();
  assert.equal(Travel.travelNpc({ player, npc: { getId: () => 7227 } }), true);
  assert.equal(player.interface, Common.ids.menu);
  const [script, title, labels, numbered] = player.scripts.at(-1);
  assert.deepEqual([script, title, numbered], [217, 'Minecart rides: 20 coins', 1]);
  assert.equal(labels.split('|').length, 13);
  assert.equal(labels.split('|').at(-1), '(Cancel)');
  const pick = { player, groupId: Common.ids.menu, childId: 3, slot: 0, handled: false };
  Travel.chooseOption(pick);
  assert.equal(pick.handled, true);
  assert.equal(player.blocked, true);
  assert.equal(Travel.ride(player, station('lovakengj'), station('portPiscarilius')), false, 'one ride at a time');
  assert.equal(player.coins(), 80, 'paid on selection');
  flush();
  assert.equal(player.coins(), 80);
  assert.deepEqual(at(player), [1669, 3833], 'beside the Arceuus cart');
  assert.equal(player.blocked, false);
});

test('free once The Forsaken Tower is done; without 20 coins the conductor says so and nothing moves', () => {
  questDone = true;
  const free = fakePlayer(1519, 3732, 0);
  assert.equal(Travel.ride(free, station('lovakengj'), station('farmingGuild')), true);
  flush();
  assert.deepEqual(at(free), [1218, 3737]);
  questDone = false;
  const broke = fakePlayer(1519, 3732, 19);
  assert.equal(Travel.ride(broke, station('lovakengj'), station('arceuus')), false);
  assert.equal(broke.dialogues.length, 1, '"Minecart rides are 20 coins."');
  assert.equal(broke.coins(), 19);
  assert.equal(tasks.length, 0);
});

test('the station the player is at: the conductor\'s "already there" line, no charge', () => {
  const player = fakePlayer();
  assert.equal(Travel.ride(player, station('lovakengj'), station('lovakengj')), false);
  assert.equal(starts.at(-1).variant, 'standard-dialogue-attempting-to-travel-to-lovakengj-while-already-there');
  assert.equal(starts.at(-1).npcId, 7227);
  assert.equal(player.coins(), 100);
});

test("the transcript's fare conditions and its \"interface opens\" action", () => {
  const player = fakePlayer(1519, 3732, 20);
  const ask = (text, coins) => Travel.answerCondition({ player: fakePlayer(1519, 3732, coins), npcId: 7227, text });
  assert.equal(ask('If the player has 20 coins in their inventory:', 20), true);
  assert.equal(ask('If the player does not have 20 coins in their inventory:', 19), true);
  assert.equal(ask('If the player has 20 coins in their inventory:', 19), false);
  assert.equal(Travel.answerCondition({ player, npcId: 1, text: 'If the player has 20 coins in their inventory:' }), null);
  const action = { player, startedOn: player.getLocation(), npcId: 7227, text: '(Lovakengj Minecart Network interface opens.)', handled: false };
  Travel.onAction(action);
  assert.equal(action.handled, true);
  flush();
  assert.equal(player.interface, Common.ids.menu);
  Travel.chooseOption({ player, groupId: Common.ids.menu, childId: 3, slot: 6, handled: false });
  assert.equal(starts.at(-1).npcId, 7227, 'from Lovakengj, Lovakengj is "already here"');
});

test("a station's minecart has Travel too, from the station it stands at", () => {
  const player = fakePlayer(1655, 3541);
  assert.equal(Travel.travelCart({ player, objectId: 28835, location: { x: 1655, y: 3542, z: 0 } }), true);
  Travel.chooseOption({ player, groupId: Common.ids.menu, childId: 3, slot: 3, handled: false });
  assert.equal(starts.at(-1).npcId, 7228, 'Traxi: already at Hosidius West');
  assert.equal(Travel.travelCart({ player, objectId: 1 }), false);
});

test('the six 2024 stations\' conductors are placed (the generated spawns lack them)', () => {
  Travel.spawnConductors();
  assert.deepEqual(spawned.map((s) => s.id).sort((a, b) => a - b), [12702, 12703, 12704, 12705, 12706, 12707]);
  spawned = [];
  Travel.spawnConductors(new Set([12702, 12703, 12704, 12705, 12706, 12707]));
  assert.equal(spawned.length, 0, 'not twice, once the generated spawns have them');
  assert.ok(spawned.every((s) => s.wanderRadius === 0 && s.z === 0));
});

test('after The Forsaken Tower the talk is the free one, and the fare conditions answer "has the coins"', () => {
  const player = fakePlayer(1519, 3732, 0);
  assert.equal(Travel.chooseVariant({ player, npcId: 7227 }), null, 'before the quest: the default (paid) talk');
  questDone = true;
  assert.equal(Travel.chooseVariant({ player, npcId: 7227 }), 'standard-dialogue-after-completing-the-forsaken-tower');
  assert.equal(Travel.chooseVariant({ player, npcId: 1 }), null);
  assert.equal(Travel.answerCondition({ player, npcId: 7227, text: 'If the player does not have 20 coins in their inventory:' }), false);
});

test('a death on the way: no arrival, fare retained, the screen back; a closed list forgets its pick', () => {
  const player = fakePlayer();
  Travel.ride(player, station('lovakengj'), station('arceuus'));
  player.getHitpoints = () => 0;
  flush();
  assert.deepEqual(at(player), [1519, 3732]);
  assert.equal(player.coins(), 80);
  assert.equal(player.getPacketSender().getSubInterfaceAt((161 << 16) | 1), undefined);

  const other = fakePlayer();
  Travel.travelNpc({ player: other, npc: { getId: () => 7227 } });
  Travel.menuClosed({ player: other, interfaceId: Common.ids.menu });
  const pick = { player: other, groupId: Common.ids.menu, childId: 3, slot: 0, handled: false };
  Travel.chooseOption(pick);
  assert.equal(pick.handled, false, 'another menu on the same interface keeps its own pick');
});

test('the real server startup event spawns all six missing conductors without hook errors', (t) => {
  const errors = [];
  t.mock.method(console, 'error', (...args) => errors.push(args));
  PluginManager.emitServerStartup({ timestamp: Date.now() });
  assert.deepEqual(errors, []);
  assert.deepEqual(spawned.map((npc) => npc.id).sort((a, b) => a - b), [12702, 12703, 12704, 12705, 12706, 12707]);
  assert.ok(spawned.every((npc) => npc.wanderRadius === 0 && npc.z === 0));
});

test('a paid passenger lands when combat delays logout after the connection closes', () => {
  const channel = new HeadlessBinaryChannel();
  const connection = new ClientConnection(channel);
  const player = new Player(new PlayerSession(channel));
  player.setUsername('minecart-close');
  player.setRegistered(true);
  player.moveTo(loc(1519, 3732));
  player.getInventory().adds(995, 100);
  player.getCombat().setUnderAttack(new Player(null));
  connection.player = player;
  Travel.ride(player, station('lovakengj'), station('arceuus'));
  try {
    channel.close();
    assert.equal(core.World.isPlayerSessionConnected(player), false);
    assert.ok(core.World.getRemovePlayerQueue().includes(player));
    assert.equal(player.readyToLeaveWorld(), false);
    assert.equal(player.isRegistered(), true);
    flush();
    assert.deepEqual(at(player), [1669, 3833]);
    assert.equal(player.getInventory().getAmount(995), 80);
    assert.equal(player.getMovementQueue().isMovementBlocked(), false);
    assert.equal(player.getPacketSender().getSubInterfaceAt((161 << 16) | 1), undefined);
  } finally {
    const queue = core.World.getRemovePlayerQueue();
    const index = queue.indexOf(player);
    if (index >= 0) queue.splice(index, 1);
  }
});

test('native task order lets a death cancel the three-tick ride before respawn', (t) => {
  t.mock.method(Common.core.TaskManager, 'submit', (task) => core.TaskManager.submit(task));
  const player = new Player(new PlayerSession(new HeadlessBinaryChannel()));
  const sender = new Proxy({}, { get: () => () => sender });
  player.getPacketSender = () => sender;
  player.setUsername('minecart-death');
  player.setRegistered(true);
  player.moveTo(loc(1519, 3732));
  player.getInventory().adds(995, 100);
  Travel.ride(player, station('lovakengj'), station('arceuus'));
  player.setHitpoints(0);
  player.appendDeath();
  core.TaskManager.process();
  core.TaskManager.process();
  core.TaskManager.process();
  assert.equal(player.isDyingReturn(), true, 'the death task is still pending after states 4, 3 and 2');
  // The native death task completes at state 0, the seventh cycle after the blow.
  for (let i = 0; i < 10 && player.isDyingReturn(); i++) core.TaskManager.process();
  assert.equal(player.isDyingReturn(), false, 'the actual death task completed');
  const spawn = core.GameConstants.DEFAULT_LOCATION;
  assert.deepEqual(at(player), [spawn.getX(), spawn.getY()], 'the death respawn owns the final position');
  assert.equal(player.getInventory().getAmount(995), 80, 'no second charge or refund');
});
