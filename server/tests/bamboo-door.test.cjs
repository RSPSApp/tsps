// Run after `yarn build`: node --test tests/bamboo-door.test.cjs
//
// Tai Bwo Wannai bamboo door (tbwt_bamboo_door 779 at 2802,3058, face 2): a pass-through
// gate. Live (rsprox 3030 rev 231 ticks 1225-1229): clicking the door swaps in inviswall on
// the doorway and tbwt_bamboo_door_inactive (780) a tile east, synth 40 on the swap tick as
// the player steps through westward, and the closed door is back two ticks later, silent.
// Real plugins, cache map and Players; input goes through ClientConnection and actual World
// turns, under the isolated plugin runtime.
const assert = require("node:assert/strict");
const path = require("node:path");
const { before, after, test, mock } = require("node:test");
process.env.DISABLE_PLAYER_BOTS = "1";
require("../dist/Server").Server.installProductionPathResolver();
require("./helpers/isolated-plugin-runtime.cjs")("bamboo-door");
const { CachePipeline } = require("../dist/game/cache/CachePipeline");
const { PluginManager } = require("../dist/plugins/PluginManager");
const { Player } = require("../dist/game/entity/impl/player/Player");
const { PlayerSession } = require("../dist/net/PlayerSession");
const { ClientConnection } = require("../dist/net/NetworkBuilder");

const CLOSED = 779, OPEN = 780, INVISWALL = 38848;

let core;
let next = 6400;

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
    core.RegionManager.loadMapFiles(2802, 3058);
    PluginManager.emitServerStartup({});
  } finally { config.mock.restore(); }
});
after(() => PluginManager.emitServerShutdown({}));

const settle = () => { for (let i = 0; i < 8; i++) core.World.process(); };
const locAt = (id, x, y) => core.MapObjects.get(id, new core.Location(x, y, 0), null);
const isShut = () => locAt(CLOSED, 2802, 3058) != null
  && locAt(INVISWALL, 2802, 3058) == null && locAt(OPEN, 2803, 3058) == null;

function nativeActor(t, from) {
  const channel = {
    kind: "test", remoteAddress: "127.0.0.1", isOpen: () => true, send: () => true,
    close() {}, onData() {}, onError() {}, onClose() {},
  };
  const session = new PlayerSession(channel);
  const player = new Player(session, new core.Location(...from, 0));
  const name = "bamboodoor" + next++;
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

test("east to west through the bamboo door (rsprox 3030 ticks 1225-1229)", async (t) => {
  settle();
  assert.ok(isShut(), "the door starts shut");
  const f = nativeActor(t, [2805, 3058]);
  await f.connection.dispatch([{ type: "object_option", id: CLOSED, x: 2802, y: 3058, clickType: 1 }]);
  let swapCycle = null, shutCycle = null;
  for (let turns = 0; turns < 20; turns++) {
    core.World.process();
    const cycle = core.World.getProcessCycle();
    if (swapCycle == null && locAt(INVISWALL, 2802, 3058)) swapCycle = cycle;
    if (swapCycle != null && shutCycle == null && isShut()) shutCycle = cycle;
    if (shutCycle != null) break;
  }
  assert.ok(swapCycle != null, "the door swaps to inviswall plus the open leaf east");
  assert.ok(f.player.getLocation().getX() <= 2802, "the player crossed west through the doorway");
  assert.deepEqual(f.sounds.filter(([, id]) => id === 40).map(([cycle]) => cycle), [swapCycle],
    "synth 40 plays once, on the swap tick");
  assert.ok(shutCycle != null, "the door shuts itself again");
  assert.equal(shutCycle - swapCycle, 2, "the closed door is back two ticks after the swap");
  assert.deepEqual(f.sounds.filter(([, id]) => id === 40).map(([cycle]) => cycle), [swapCycle],
    "the timed shut is silent");
});
