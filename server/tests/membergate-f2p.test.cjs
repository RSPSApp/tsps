// Run after `yarn build`: node --test tests/membergate-f2p.test.cjs
//
// On a free-to-play world the members' gate at its ordinary placements (2935,3450-3451 and
// 2816,3182-3183) refuses a free player with "You need to be on a members' world to go through
// here." and stays shut, through real dispatch. The generic border-object refusal alone does
// not cover 2816 (every neighbouring tile there is free land), so Doors refuses these two
// placements explicitly; the existing restrictions (the border-object refusal where it fires,
// and eviction from members land) are unchanged. The world runs as a free one with every plugin
// loaded, on the real cache map; clicks are packets and each tick is World.process.
const assert = require("node:assert/strict");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const { test, before, after, mock } = require("node:test");

const temp = fs.mkdtempSync(path.join(os.tmpdir(), "membergate-f2p-"));
process.env.PLAYER_SAVE_DATABASE_PATH = path.join(temp, "players.sqlite");
process.env.PLAYER_SAVE_IMPORT_LEGACY_JSON = "0";
process.env.DISABLE_PLAYER_BOTS = "1";
const worldFile = path.join(temp, "data", "definitions", "world.json");
fs.mkdirSync(path.dirname(worldFile), { recursive: true });
const shipped = require("../data/definitions/world.json");
fs.writeFileSync(worldFile, JSON.stringify({ ...shipped, plugins: { ...shipped.plugins, FreeToPlay: true } }));
const cwd = process.cwd();
let world;
try {
  process.chdir(temp);
  world = require("../dist/game/definition/WorldDefinition");
} finally {
  process.chdir(cwd);
}
require("../dist/Server").Server.installProductionPathResolver();
const { CachePipeline } = require("../dist/game/cache/CachePipeline");
const { PluginManager: PM } = require("../dist/plugins/PluginManager");
const { Player } = require("../dist/game/entity/impl/player/Player");
const { PlayerSession } = require("../dist/net/PlayerSession");
const { ClientConnection } = require("../dist/net/NetworkBuilder");

const REFUSAL = "You need to be on a members' world to go through here.";
const LEFT = 1727, RIGHT = 1728, OPEN_L = 1571, OPEN_R = 1572;
let core;
let persistence;
let next = 1;

before(async () => {
  await CachePipeline.initialize(path.resolve(__dirname, ".."));
  assert.equal(world.isMembersWorld(), false, "a free world");
  core = PM.getCoreApi();
  const read = fs.readFileSync, exists = fs.existsSync;
  const shippedPath = path.resolve(__dirname, "../data/definitions/world.json");
  const localPath = path.resolve(__dirname, "../data/definitions/world.local.json");
  const reads = mock.method(fs, "readFileSync", (file, ...args) => read(file === shippedPath ? worldFile : file, ...args));
  const files = mock.method(fs, "existsSync", (file) => file !== localPath && exists(file));
  try {
    PM.loadFromDirectory(path.resolve(__dirname, "../plugins"));
  } finally {
    reads.mock.restore();
    files.mock.restore();
    persistence = core.GameConstants.PLAYER_PERSISTENCE;
  }
  core.ObjectDefinition.init();
  core.RegionManager.init();
  core.RegionManager.loadMapFiles(2935, 3450);
  core.RegionManager.loadMapFiles(2816, 3183);
  core.GameConstants.PLAYER_PERSISTENCE = { requestSave() {}, flush: () => Promise.resolve() };
  PM.emitServerStartup({});
});

after(async () => {
  if (persistence) core.GameConstants.PLAYER_PERSISTENCE = persistence;
  PM.emitServerShutdown({});
  const writer = persistence?.writer;
  if (writer) {
    persistence.writer = null;
    await writer.terminate();
  }
  persistence?.database?.close();
  fs.rmSync(temp, { recursive: true, force: true });
});

function actor(t, at) {
  const channel = { kind: "test", remoteAddress: "127.0.0.1", isOpen: () => true, send: () => true, close() {}, onData() {}, onError() {}, onClose() {} };
  const session = new PlayerSession(channel);
  const player = new Player(session);
  session.setPlayer(player);
  player.setUsername(`freegate${next++}`);
  player.setLongUsername(core.Misc.stringToLongBigInt(player.getUsername()));
  player.setAttribute("bot-skip-persistence", true);
  player.setLocation(new core.Location(...at));
  player.needsPlacement = false;
  assert.equal(core.World.getPlayers().add(player), true);
  const connection = new ClientConnection(channel);
  connection.player = player;
  connection.sendPlayerBootstrap();
  player.setNeedsPlacement?.(false);
  session.setTurnPacketProcessor(() => connection.processTurnPackets());
  const messages = [];
  const send = player.sendMessage.bind(player);
  player.sendMessage = (text, ...rest) => { messages.push(text); return send(text, ...rest); };
  t.after(() => {
    core.World.getPlayers().remove(player);
    core.TaskManager.cancelTasks(player.getIndex());
    core.TaskManager.cancelTasks(player);
  });
  const f = { player, connection, messages };
  process_(3);
  return f;
}
const process_ = (ticks) => { for (let i = 0; i < ticks; i++) core.World.process(); };
const at = (f) => { const l = f.player.getLocation(); return [l.getX(), l.getY(), l.getZ()]; };
const locAt = (id, x, y) => core.MapObjects.get(id, new core.Location(x, y, 0), null);
async function click(f, id, x, y, ticks = 12) {
  await f.connection.dispatch([{ type: "object_option", id, x, y, action: "Open" }]);
  process_(ticks);
}

test("the 2935 members' gate refuses a free player from either leaf and stays shut", async (t) => {
  for (const [id, y] of [[RIGHT, 3450], [LEFT, 3451]]) {
    const f = actor(t, [2938, y, 0]);
    await click(f, id, 2935, y);
    assert.deepEqual(f.messages.filter((m) => m === REFUSAL).length >= 1, true, `leaf ${id} refused: ${f.messages}`);
    assert.ok(locAt(id, 2935, y), `leaf ${id} still stands shut`);
    assert.equal(locAt(id === RIGHT ? OPEN_R : OPEN_L, 2936, y), null, "no open leaf east");
    assert.ok(at(f)[0] >= 2936, "the free player stays east of the gate");
  }
});

test("the 2816 members' gate refuses a free player and stays shut", async (t) => {
  const f = actor(t, [2818, 3183, 0]);
  await click(f, RIGHT, 2816, 3183);
  assert.deepEqual(f.messages.filter((m) => m === REFUSAL).length >= 1, true, `refused: ${f.messages}`);
  assert.ok(locAt(RIGHT, 2816, 3183), "the north leaf still stands shut");
  assert.equal(locAt(OPEN_R, 2815, 3183), null, "no open leaf west");
  assert.ok(at(f)[0] >= 2816, "the free player stays east of the gate");
});
