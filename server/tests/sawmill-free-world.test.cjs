// Run from server/ after the normal build: node --test tests/sawmill-free-world.test.cjs
// The real plugin loader in free-world mode, then the Varrock sawmill operator through packets.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { test, before, after, mock } = require('node:test');

const temp = fs.mkdtempSync(path.join(os.tmpdir(), 'sawmill-f2p-'));
process.env.PLAYER_SAVE_DATABASE_PATH = path.join(temp, 'players.sqlite');
process.env.PLAYER_SAVE_IMPORT_LEGACY_JSON = '0';
process.env.DISABLE_PLAYER_BOTS = '1';

// Load the real world configuration parser against a private F2P world before loading plugins.
const worldFile = path.join(temp, 'data', 'definitions', 'world.json');
fs.mkdirSync(path.dirname(worldFile), { recursive: true });
const shippedWorld = require('../data/definitions/world.json');
fs.writeFileSync(worldFile, JSON.stringify({ ...shippedWorld, plugins: { ...shippedWorld.plugins, FreeToPlay: true } }));
const previousCwd = process.cwd();
let world;
try {
  process.chdir(temp);
  world = require('../dist/game/definition/WorldDefinition');
} finally {
  process.chdir(previousCwd);
}
require('../dist/Server').Server.installProductionPathResolver();
const { CachePipeline } = require('../dist/game/cache/CachePipeline');
const { PluginManager: PM } = require('../dist/plugins/PluginManager');
const { Player } = require('../dist/game/entity/impl/player/Player');
const { PlayerSession } = require('../dist/net/PlayerSession');
const { ClientConnection } = require('../dist/net/NetworkBuilder');
let core;
let savedPersistence;

before(async () => {
  await CachePipeline.initialize(path.resolve(__dirname, '..'));
  assert.equal(world.isMembersWorld(), false, 'configure the free world before the real plugin loader');
  core = PM.getCoreApi();
  const read = fs.readFileSync, exists = fs.existsSync;
  const worldPath = path.resolve('data/definitions/world.json');
  const localPath = path.resolve('data/definitions/world.local.json');
  const worldRead = mock.method(fs, 'readFileSync', (file, ...args) => read(file === worldPath ? worldFile : file, ...args));
  const localExists = mock.method(fs, 'existsSync', file => file !== localPath && exists(file));
  try {
    PM.loadFromDirectory(path.resolve(__dirname, '../plugins'));
  } finally {
    worldRead.mock.restore();
    localExists.mock.restore();
    savedPersistence = core.GameConstants.PLAYER_PERSISTENCE;
  }
  core.RegionManager.init();
  core.GameConstants.PLAYER_PERSISTENCE = { requestSave() {}, flush: () => Promise.resolve() };
  PM.emitServerStartup({});
});

after(async () => {
  try {
    if (core && savedPersistence) core.GameConstants.PLAYER_PERSISTENCE = savedPersistence;
    PM.emitServerShutdown({});
    await savedPersistence?.flush();
  } finally {
    try {
      const writer = savedPersistence?.writer;
      if (writer) {
        savedPersistence.writer = null; // Prevent the exit handler restarting the worker.
        await writer.terminate();
      }
    } finally {
      try {
        savedPersistence?.database?.close();
      } finally {
        fs.rmSync(temp, { recursive: true, force: true });
      }
    }
  }
});

const OPERATOR = 3101, AT = [3302, 3492], LOGS = 1511, OAK_LOGS = 1521, PLANK = 960, COINS = 995;
const IGNORED = "The sawmill operator pays you no attention, it doesn't seem like he'll help you.";
const BOUGHT_SHIP = 3, COMPLETE = 10;
let nextIndex = 1200;

/** A player beside him at `stage` of Dragon Slayer I; `f.menu` is the plank menu last sent. */
function visitor(t, stage, items) {
  const channel = { kind: 'test', remoteAddress: '127.0.0.1', isOpen: () => true,
    send: () => true, close() {}, onData() {}, onError() {}, onClose() {} };
  const player = new Player(new PlayerSession(channel));
  player.setIndex(nextIndex++);
  player.setUsername(`sawyer${nextIndex}`);
  player.setRegistered(true);
  player.setLocation(new core.Location(AT[0], AT[1] - 1, 0));
  player.needsPlacement = false;
  const connection = new ClientConnection(channel);
  connection.player = player;
  const npc = core.NPC.create(OPERATOR, new core.Location(...AT, 0));
  core.World.getNpcs().add(npc);
  t.after(() => core.World.getNpcs().remove(npc));
  player.setAttribute('quest.dragon_slayer_i.stage', stage);
  for (const [id, amount] of items) for (let i = 0; i < (id === COINS ? 1 : amount); i++) player.getInventory().adds(id, id === COINS ? amount : 1);
  const f = { player, npc, menu: null, messages: [] };
  const sender = player.getPacketSender();
  t.mock.method(sender, 'sendCreationMenu', (menu) => { f.menu = menu; return sender; });
  t.mock.method(player, 'sendMessage', (text) => { f.messages.push(text); return player; });
  f.tick = () => {
    core.TaskManager.processWalkTo(player.getIndex());
    player.getMovementQueue().process();
    core.TaskManager.process();
  };
  f.send = async (packet) => {
    await connection.dispatch([packet]);
    connection.processTurnPackets();
    for (let i = 0; i < 3; i++) f.tick();
    await new Promise((resolve) => setImmediate(resolve));
  };
  f.option = (name) => {
    const clickType = npc.getDefinition().getActions().indexOf(name) + 1;
    assert.ok(clickType > 0, name);
    return f.send({ type: 'npc_option', index: npc.getIndex(), clickType });
  };
  /** Every line of the talk to its end. */
  f.talk = () => {
    const lines = [], manager = player.getDialogueManager();
    for (let i = 0; i < 40 && manager.isActive(); i++) {
      const text = manager.getCurrent()?.getText?.();
      if (text) lines.push(text);
      manager.advance();
    }
    for (let i = 0; i < 3; i++) f.tick();
    return lines;
  };
  f.held = (id) => player.getInventory().getAmount(id);
  return f;
}

test('nobody else gets his attention: every option and a log used on him give the one message', async (t) => {
  for (const stage of [0, BOUGHT_SHIP - 1, COMPLETE]) {
    const f = visitor(t, stage, [[LOGS, 2], [COINS, 1000]]);
    for (const option of ['Talk-to', 'Buy-plank', 'Trade']) {
      f.messages.length = 0;
      await f.option(option);
      assert.deepEqual([f.messages, f.talk(), f.menu, f.player.getInterfaceId() > 0], [[IGNORED], [], null, false], `${option} at ${stage}`);
    }
    f.messages.length = 0;
    await f.send({ type: 'item_on_npc', targetIndex: f.npc.getIndex(), itemId: LOGS, slot: 0, widgetId: 149 << 16 });
    assert.deepEqual([f.messages, f.held(LOGS), f.held(COINS)], [[IGNORED], 2, 1000], `a log at ${stage}`);
  }
});

test('with the Lady Lumbridge bought he makes nine regular planks in all, a log and 100 coins each', async (t) => {
  const f = visitor(t, BOUGHT_SHIP, [[LOGS, 12], [OAK_LOGS, 2], [COINS, 5000]]);
  await f.option('Buy-plank');
  const lines = f.talk();
  assert.equal(lines[0], 'Hello there. Are you in need of planks or construction supplies?');
  assert.equal(lines.at(-1), "As a reminder, I can't make you very many without risking an audit, so I'll have to stop at nine planks.");
  assert.ok(f.menu, 'the plank menu follows the talk');
  assert.deepEqual([f.menu.getItems(), f.menu.getOptions().labels, f.menu.getOptions().maxAmount], [[LOGS], ['Wood - 100gp'], 9]);
  f.menu.execute(LOGS, 4);
  assert.deepEqual([f.held(PLANK), f.held(LOGS), f.held(OAK_LOGS), f.held(COINS)], [4, 8, 2, 4600]);

  const again = f.menu;
  f.menu = null;
  await f.option('Talk-to');
  f.talk();
  assert.equal(f.menu.getOptions().maxAmount, 5);
  f.menu.execute(LOGS, 28);
  assert.deepEqual([f.held(PLANK), f.held(LOGS), f.held(COINS)], [9, 3, 4100]);
  again.execute(LOGS, 4);
  assert.equal(f.held(PLANK), 9, 'an old menu makes no tenth');

  f.menu = null;
  await f.option('Talk-to');
  const done = f.talk();
  assert.equal(done.at(-1), "Unfortunately I can't make any more planks for you without drawing attention to myself. You're going to have to source them elsewhere.");
  assert.equal(f.menu, null);
});

test('without logs or the coins for one plank he says so and opens nothing', async (t) => {
  for (const [items, line] of [
    [[[COINS, 1000]], "You'll need to bring me some more logs."],
    [[[LOGS, 3]], "You'll need to bring me some more logs."],
    [[[LOGS, 3], [COINS, 99]], "Those planks cost 100 coins. You don't have enough money for all of them."],
  ]) {
    const f = visitor(t, BOUGHT_SHIP, items);
    await f.option('Talk-to');
    assert.equal(f.talk().at(-1), line);
    assert.equal(f.menu, null, line);
  }
});
