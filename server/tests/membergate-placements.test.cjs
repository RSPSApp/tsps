// Run after `yarn build`: node --test tests/membergate-placements.test.cjs
//
// The members' gate (membergatel/r 1727/1728) at its non-Edgeville placements is a pass-through
// gate like the Edgeville one: 2935,3450-3451 (face 2) opens eastward (submission 20261024T220030
// rev 241 click t1657 on 1728 at 2935,3450, swap and synth 71 t1661; priest-in-peril scrubbed
// rev 241 click t20395 on 1727 at 2935,3451, swap and synth 71 the same tick) and 2816,3182-3183
// (face 0) opens westward (20261024T220030 click t6319 on 1728 at 2816,3183, swap and synth 71
// t6323): inviswalls on both gate tiles, metalgateopen leaves (1571/1572) on the far tiles, the
// player steps across on the opening tick and the gate is back two ticks later.
//
// Real plugins, cache map and Players; input goes through ClientConnection and actual World turns.
const assert = require("node:assert/strict");
const path = require("node:path");
const { before, after, test, mock } = require("node:test");
process.env.DISABLE_PLAYER_BOTS = "1";
require("../dist/Server").Server.installProductionPathResolver();
const { CachePipeline } = require("../dist/game/cache/CachePipeline");
const { PluginManager } = require("../dist/plugins/PluginManager");
const { Player } = require("../dist/game/entity/impl/player/Player");
const { PlayerSession } = require("../dist/net/PlayerSession");
const { ClientConnection } = require("../dist/net/NetworkBuilder");
const { MovementQueue } = require("../dist/game/model/movement/MovementQueue");

const LEFT = 1727, RIGHT = 1728, OPEN_L = 1571, OPEN_R = 1572, INVISWALL = 38848;

let core;
let next = 5900;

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
    core.RegionManager.loadMapFiles(2935, 3450);
    core.RegionManager.loadMapFiles(2816, 3183);
    PluginManager.emitServerStartup({});
  } finally { config.mock.restore(); }
});
after(() => PluginManager.emitServerShutdown({}));

const locAt = (id, x, y) => {
  for (const list of core.MapObjects.mapObjects.values()) {
    for (const object of list) {
      const where = object.getLocation();
      if (object.getId() === id && where.getX() === x && where.getY() === y && where.getZ() === 0) return object;
    }
  }
  return null;
};
const at = (player) => [player.getLocation().getX(), player.getLocation().getY()];

function gateState(gateX, farX, rows) {
  return {
    isOpen: () => rows.every(([id, , y]) => locAt(id, farX, y) != null)
      && rows.every(([, , y]) => locAt(INVISWALL, gateX, y) != null),
    isShut: () => rows.every(([id, , y]) => locAt(id, farX, y) == null)
      && rows.every(([, closedId, y]) => locAt(closedId, gateX, y) != null),
    faces: () => rows.map(([id, , y]) => locAt(id, farX, y)?.getFace()),
  };
}
// rows: [openId, closedId, y]
const eastGate = gateState(2935, 2936, [[OPEN_R, RIGHT, 3450], [OPEN_L, LEFT, 3451]]);
const westGate = gateState(2816, 2815, [[OPEN_L, LEFT, 3182], [OPEN_R, RIGHT, 3183]]);

function nativeActor(t, from, running) {
  const channel = {
    kind: "test", remoteAddress: "127.0.0.1", isOpen: () => true, send: () => true,
    close() {}, onData() {}, onError() {}, onClose() {},
  };
  const session = new PlayerSession(channel);
  const player = new Player(session, new core.Location(...from, 0));
  const name = "membergate" + next++;
  player.setUsername(name);
  player.setLongUsername(core.Misc.stringToLongBigInt(name));
  player.setAttribute("bot-skip-persistence", true);
  assert.equal(core.World.getPlayers().add(player), true);
  const connection = new ClientConnection(channel);
  connection.player = player;
  session.setPlayer(player);
  session.setTurnPacketProcessor(() => connection.processTurnPackets());
  player.setRunning(running);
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

const settle = () => { for (let i = 0; i < 12; i++) core.World.process(); };

async function cross(t, { id, x, y, from, stand, to, running, gate }) {
  settle();
  assert.ok(gate.isShut(), "the gate starts shut");
  const f = nativeActor(t, from, running);
  const sentCycle = core.World.getProcessCycle();
  await f.connection.dispatch([{ type: "object_option", id, x, y, clickType: 1 }]);
  let arrivalCycle = from[0] === stand[0] && from[1] === stand[1] ? sentCycle : undefined;
  let openCycle, crossCycle, closeCycle;
  for (let turns = 0; turns < 20 && closeCycle == null; turns++) {
    core.World.process();
    const cycle = core.World.getProcessCycle();
    const position = at(f.player);
    if (arrivalCycle == null && position[0] === stand[0] && position[1] === stand[1]) arrivalCycle = cycle;
    if (gate.isOpen() && openCycle == null) openCycle = cycle;
    if (position[0] === to[0] && position[1] === to[1] && crossCycle == null) crossCycle = cycle;
    if (openCycle != null && gate.isShut()) closeCycle = cycle;
  }
  assert.ok(Number.isInteger(openCycle), "Open swaps in the inviswall and the open leaves");
  assert.equal(crossCycle, openCycle, "the player steps across on the opening tick");
  assert.equal(openCycle, arrivalCycle + 1, "the gate opens the tick after the player reaches it");
  assert.equal(closeCycle, openCycle + 2, "the gate is back two ticks after opening and never stays open");
  assert.deepEqual(f.sounds.filter(([, sound]) => sound === 71).map(([cycle]) => cycle), [openCycle],
    "one iron_door_open (71) on the opening tick");
  assert.equal(f.player.hasFlag(MovementQueue.IGNORE_CLIPPING_FLAG), false, "crossing permission is released");
  for (let turns = 0; turns < 4; turns++) core.World.process();
  assert.deepEqual(at(f.player), to, "the player stays across");
  return f;
}

test("2935 gate: south leaf from the west opens eastward for two ticks and walks the player across (20261024T220030)", async (t) => {
  await cross(t, {
    id: RIGHT, x: 2935, y: 3450, from: [2935, 3450], stand: [2935, 3450], to: [2936, 3450], running: false, gate: eastGate,
  });
  settle();
  const f = nativeActor(t, [2934, 3450], false);
  await f.connection.dispatch([{ type: "object_option", id: RIGHT, x: 2935, y: 3450, clickType: 1 }]);
  for (let turns = 0; turns < 4 && !eastGate.isOpen(); turns++) core.World.process();
  assert.ok(eastGate.isOpen());
  assert.deepEqual(eastGate.faces(), [3, 1], "metalgateopenr (1572) face 3 south-east, metalgateopenl (1571) face 1 north-east");
  settle();
  assert.ok(eastGate.isShut());
});

test("2935 gate: north leaf from the west opens the same leaves eastward (priest-in-peril scrubbed)", async (t) => {
  await cross(t, {
    id: LEFT, x: 2935, y: 3451, from: [2935, 3451], stand: [2935, 3451], to: [2936, 3451], running: false, gate: eastGate,
  });
});

test("2816 gate: north leaf from the east opens westward for two ticks and walks the player across (20261024T220030)", async (t) => {
  await cross(t, {
    id: RIGHT, x: 2816, y: 3183, from: [2816, 3183], stand: [2816, 3183], to: [2815, 3183], running: false, gate: westGate,
  });
  settle();
  const f = nativeActor(t, [2817, 3183], false);
  await f.connection.dispatch([{ type: "object_option", id: RIGHT, x: 2816, y: 3183, clickType: 1 }]);
  for (let turns = 0; turns < 4 && !westGate.isOpen(); turns++) core.World.process();
  assert.ok(westGate.isOpen());
  assert.deepEqual(westGate.faces(), [3, 1], "metalgateopenl (1571) face 3 south-west, metalgateopenr (1572) face 1 north-west");
  settle();
  assert.ok(westGate.isShut());
});
