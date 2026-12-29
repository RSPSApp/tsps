// Run after `yarn build`: node --test tests/pyramid-entrance-door.test.cjs
//
// The four-diamonds pyramid entrance (four_diamonds_door_mirror 6547 at 3232,2899, face 1,
// shape 10): a pass-through gate with no inviswall. Live (rsprox 3017 rev 231): southbound
// ticks 1012-1016 and northbound ticks 1212-1214 (and 954-957): the leaf swaps in place to
// four_diamonds_dooropen_mirror (6548) on the doorway tile as the player steps through, with
// synth 62 on the swap tick, and the closed door is back two ticks later, silent. The
// crossing boundary is between y2899 and y2900 in both directions. Real plugins, cache map
// and Players; input goes through ClientConnection and actual World turns, under the
// isolated plugin runtime.
const assert = require("node:assert/strict");
const path = require("node:path");
const { before, after, test, mock } = require("node:test");
process.env.DISABLE_PLAYER_BOTS = "1";
require("../dist/Server").Server.installProductionPathResolver();
require("./helpers/isolated-plugin-runtime.cjs")("pyramid-entrance-door");
const { CachePipeline } = require("../dist/game/cache/CachePipeline");
const { PluginManager } = require("../dist/plugins/PluginManager");
const { Player } = require("../dist/game/entity/impl/player/Player");
const { PlayerSession } = require("../dist/net/PlayerSession");
const { ClientConnection } = require("../dist/net/NetworkBuilder");

const CLOSED = 6547, OPEN = 6548;

let core;
let next = 6600;

before(async () => {
  const worldConfig = require("../dist/game/definition/WorldDefinition");
  const readConfig = worldConfig.readWorldConfig;
  const config = mock.method(worldConfig, "readWorldConfig", (...args) => {
    const actual = readConfig(...args);
    return { ...actual, plugins: { ...actual.plugins, WorldAdmin: false } };
  });
  try {
    await CachePipeline.initialize(path.resolve(__dirname, ".."));
    PluginManager.loadFromDirectory(path.resolve(__dirname, "../plugins"));
    core = PluginManager.getCoreApi();
    core.ObjectDefinition.init();
    core.RegionManager.init();
    core.RegionManager.loadMapFiles(3232, 2899);
    PluginManager.emitServerStartup({});
  } finally { config.mock.restore(); }
});
after(() => PluginManager.emitServerShutdown({}));

const settle = () => { for (let i = 0; i < 8; i++) core.World.process(); };
const locAt = (id, x, y) => core.MapObjects.get(id, new core.Location(x, y, 0), null);
const isShut = () => locAt(CLOSED, 3232, 2899) != null && locAt(OPEN, 3232, 2899) == null;
const at = (player) => [player.getLocation().getX(), player.getLocation().getY()];

function nativeActor(t, from) {
  const channel = {
    kind: "test", remoteAddress: "127.0.0.1", isOpen: () => true, send: () => true,
    close() {}, onData() {}, onError() {}, onClose() {},
  };
  const session = new PlayerSession(channel);
  const player = new Player(session, new core.Location(...from, 0));
  const name = "pyrdoor" + next++;
  player.setUsername(name);
  player.setLongUsername(core.Misc.stringToLongBigInt(name));
  player.setAttribute("bot-skip-persistence", true);
  assert.equal(core.World.getPlayers().add(player), true);
  const connection = new ClientConnection(channel);
  connection.player = player;
  session.setPlayer(player);
  session.setTurnPacketProcessor(() => connection.processTurnPackets());
  for (let turns = 0; turns < 3; turns++) core.World.process();
  player.setRunning(true);
  player.setRunEnergyUnits(9000);
  const sounds = [];
  const sender = player.getPacketSender();
  const sendSound = sender.sendSoundEffect.bind(sender);
  t.mock.method(sender, "sendSoundEffect", (...args) => {
    sounds.push([core.World.getProcessCycle(), ...args]);
    return sendSound(...args);
  });
  t.after(() => {
    try {
      player.closeInterruptibleInterfaces();
      PluginManager.emitPlayerLogout({ player, username: player.getUsername() });
    } finally {
      core.TaskManager.cancelTasks(player.getIndex());
      core.TaskManager.cancelTasks(player);
      if (player.isRegistered()) core.World.getPlayers().remove(player);
    }
  });
  return { player, connection, sounds };
}

async function cross(t, { from, dest }) {
  settle();
  assert.ok(isShut(), "the door starts shut");
  const f = nativeActor(t, from);
  await f.connection.dispatch([{ type: "object_option", id: CLOSED, x: 3232, y: 2899, clickType: 1 }]);
  let swapCycle = null, shutCycle = null;
  for (let turns = 0; turns < 20; turns++) {
    core.World.process();
    const cycle = core.World.getProcessCycle();
    if (swapCycle == null && locAt(OPEN, 3232, 2899)) swapCycle = cycle;
    if (swapCycle != null && shutCycle == null && isShut()) shutCycle = cycle;
    if (shutCycle != null) break;
  }
  settle();
  assert.ok(swapCycle != null, "the leaf swaps in place to its open id");
  assert.deepEqual(at(f.player), dest, "the player lands on the exact tile past the crossing boundary");
  assert.deepEqual(f.sounds.filter(([, id]) => id === 62).map(([cycle]) => cycle), [swapCycle],
    "synth 62 plays once, on the swap tick");
  assert.ok(shutCycle != null, "the door shuts itself again");
  assert.equal(shutCycle - swapCycle, 2, "the closed door is back two ticks after the swap");
  assert.deepEqual(f.sounds.filter(([, id]) => id === 62).map(([cycle]) => cycle), [swapCycle],
    "the timed shut is silent");
}

// The recorded players were running through (their destination was past the door), so live
// shows them a tile beyond; a click that ends at the door lands on the boundary tile past
// the crossing, as the bamboo door's westbound landing does.
test("north to south lands on the doorway tile y2899 (rsprox 3017 ticks 1012-1016)", async (t) => {
  await cross(t, { from: [3232, 2902], dest: [3232, 2899] });
});

test("south to north lands at y2900 (rsprox 3017 ticks 1212-1214)", async (t) => {
  await cross(t, { from: [3232, 2896], dest: [3232, 2900] });
});
