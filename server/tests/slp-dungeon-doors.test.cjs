// Run after `yarn build`: node --test tests/slp-dungeon-doors.test.cjs
//
// Slepe dungeon corridor doors (slp_dungeon_door 39510 / slp_dungeon_door_2 39512, plane 1) are
// pass-through family doors: inviswall on the gate tile, slp_dungeon_door_open (39511) on the tile
// past the door's face turned a quarter, synth 71, the player steps across on the opening tick and
// the door is back two ticks later (rsprox 392 rev 231: clicks t210/t216/t2351/t2363 at
// 3728,9766 face 3, 3728,9775 face 1, 3738,9780 face 0 and 3746,9780 face 2; swaps t214/t220/
// t2357/t2365). Real plugins, cache map and Players; input goes through ClientConnection and
// actual World turns.
const assert = require("node:assert/strict");
const path = require("node:path");
const { before, after, test, mock } = require("node:test");
process.env.DISABLE_PLAYER_BOTS = "1";
require("../dist/Server").Server.installProductionPathResolver();
process.env.TSPS_CLANS_FILE = path.join(require("./helpers/isolated-plugin-runtime.cjs")("slp-dungeon-doors"), "clans.json");
const { CachePipeline } = require("../dist/game/cache/CachePipeline");
const { PluginManager } = require("../dist/plugins/PluginManager");
const { Player } = require("../dist/game/entity/impl/player/Player");
const { PlayerSession } = require("../dist/net/PlayerSession");
const { ClientConnection } = require("../dist/net/NetworkBuilder");
const { MovementQueue } = require("../dist/game/model/movement/MovementQueue");

const DOOR = 39510, DOOR_2 = 39512, OPEN = 39511, INVISWALL = 38848;
const Z = 1;

let core;
let next = 6000;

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
    core.RegionManager.loadMapFiles(3728, 9766);
    core.RegionManager.loadMapFiles(3738, 9780);
    PluginManager.emitServerStartup({});
  } finally { config.mock.restore(); }
});
after(() => PluginManager.emitServerShutdown({}));

const locAt = (id, x, y) => {
  for (const list of core.MapObjects.mapObjects.values()) {
    for (const object of list) {
      const where = object.getLocation();
      if (object.getId() === id && where.getX() === x && where.getY() === y && where.getZ() === Z) return object;
    }
  }
  return null;
};
const at = (player) => [player.getLocation().getX(), player.getLocation().getY()];
const settle = () => { for (let i = 0; i < 12; i++) core.World.process(); };

function nativeActor(t, from) {
  const channel = {
    kind: "test", remoteAddress: "127.0.0.1", isOpen: () => true, send: () => true,
    close() {}, onData() {}, onError() {}, onClose() {},
  };
  const session = new PlayerSession(channel);
  const player = new Player(session, new core.Location(...from, Z));
  const name = "slpdoor" + next++;
  player.setUsername(name);
  player.setLongUsername(core.Misc.stringToLongBigInt(name));
  player.setAttribute("bot-skip-persistence", true);
  assert.equal(core.World.getPlayers().add(player), true);
  const connection = new ClientConnection(channel);
  connection.player = player;
  session.setPlayer(player);
  session.setTurnPacketProcessor(() => connection.processTurnPackets());
  for (let turns = 0; turns < 3; turns++) core.World.process();
  player.setRunEnergyUnits(9000);
  const sounds = [];
  const sendSound = player.getPacketSender().sendSoundEffect.bind(player.getPacketSender());
  t.mock.method(player.getPacketSender(), "sendSoundEffect", (...args) => {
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

async function cross(t, { id, x, y, from, stand, to, leafAt, leafFace }) {
  settle();
  assert.ok(locAt(id, x, y), "the door starts shut");
  const f = nativeActor(t, from);
  const sentCycle = core.World.getProcessCycle();
  await f.connection.dispatch([{ type: "object_option", id, x, y, clickType: 1 }]);
  let arrivalCycle = from[0] === stand[0] && from[1] === stand[1] ? sentCycle : undefined;
  let openCycle, crossCycle, closeCycle, seenFace;
  const isOpen = () => locAt(OPEN, leafAt[0], leafAt[1]) != null && locAt(INVISWALL, x, y) != null;
  const isShut = () => locAt(id, x, y) != null && locAt(OPEN, leafAt[0], leafAt[1]) == null;
  for (let turns = 0; turns < 20 && closeCycle == null; turns++) {
    core.World.process();
    const cycle = core.World.getProcessCycle();
    const position = at(f.player);
    if (arrivalCycle == null && position[0] === stand[0] && position[1] === stand[1]) arrivalCycle = cycle;
    if (isOpen() && openCycle == null) {
      openCycle = cycle;
      seenFace = locAt(OPEN, leafAt[0], leafAt[1]).getFace();
    }
    if (position[0] === to[0] && position[1] === to[1] && crossCycle == null) crossCycle = cycle;
    if (openCycle != null && isShut()) closeCycle = cycle;
  }
  assert.ok(openCycle != null, "Open swaps in the inviswall and the open leaf");
  assert.equal(seenFace, leafFace, "the open leaf stands turned as recorded");
  assert.equal(crossCycle, openCycle, "the player steps across on the opening tick");
  assert.equal(closeCycle, openCycle + 2, "the door is back two ticks after opening");
  assert.deepEqual(f.sounds.filter(([, sound]) => sound === 71).map(([cycle]) => cycle), [openCycle],
    "one iron_door_open (71) on the opening tick");
  assert.equal(f.player.hasFlag(MovementQueue.IGNORE_CLIPPING_FLAG), false, "crossing permission is released");
  for (let turns = 0; turns < 4; turns++) core.World.process();
  assert.deepEqual(at(f.player), to, "the player stays across");
}

test("face 3 door at 3728,9766 opens southward and walks the player across (rsprox 392)", async (t) => {
  await cross(t, {
    id: DOOR, x: 3728, y: 9766, from: [3728, 9767], stand: [3728, 9767], to: [3728, 9765], leafAt: [3728, 9765], leafFace: 0,
  });
});

test("face 1 door_2 at 3728,9752 opens northward and walks the player across (rsprox 392)", async (t) => {
  await cross(t, {
    id: DOOR_2, x: 3728, y: 9752, from: [3728, 9751], stand: [3728, 9751], to: [3728, 9753], leafAt: [3728, 9753], leafFace: 2,
  });
});

test("face 0 door at 3738,9780 opens westward and walks the player across (rsprox 392)", async (t) => {
  await cross(t, {
    id: DOOR, x: 3738, y: 9780, from: [3739, 9780], stand: [3739, 9780], to: [3737, 9780], leafAt: [3737, 9780], leafFace: 1,
  });
});

test("face 2 door at 3746,9780 opens eastward and walks the player across (rsprox 392)", async (t) => {
  await cross(t, {
    id: DOOR, x: 3746, y: 9780, from: [3745, 9780], stand: [3745, 9780], to: [3747, 9780], leafAt: [3747, 9780], leafFace: 3,
  });
});
