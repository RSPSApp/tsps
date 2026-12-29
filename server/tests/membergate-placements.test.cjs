// Run after `yarn build`: node --test tests/membergate-placements.test.cjs
//
// The members' gate (membergatel/r 1727/1728) at its ordinary placements
// (2935,3450-3451 face 2 and 2816,3182-3183 face 0) is an ordinary double door: Open swings
// both leaves to the far side (metalgateopenl/r 1571/1572) with synth 71 and leaves the player
// where they stand; the player crosses on their own subsequent movement. The direction the
// leaves swing is not the direction the player crosses: at 2935 the leaves swing east whether
// the player crosses eastward (priest-in-peril scrubbed rev 241: idle at 2935,3451 on the
// opening tick t20395, running east from t20399) or westward (20261024T220030 rev 241: idle at
// 2936,3450 on t1661, running west from t1666); at 2816 the leaves swing west and the player
// crosses westward from t6326 after the t6323 opening. No timed shut is recorded at either
// placement (the gates shut off-scene before the next recorded clicks), so the shared door
// timer's auto-close is an assumption, not asserted here. Real plugins, cache map and Players;
// input goes through ClientConnection and actual World turns.
const assert = require("node:assert/strict");
const path = require("node:path");
const { before, after, test, mock } = require("node:test");
process.env.DISABLE_PLAYER_BOTS = "1";
require("../dist/Server").Server.installProductionPathResolver();
require("./helpers/isolated-plugin-runtime.cjs")("membergate-placements");
const { CachePipeline } = require("../dist/game/cache/CachePipeline");
const { PluginManager } = require("../dist/plugins/PluginManager");
const { Player } = require("../dist/game/entity/impl/player/Player");
const { PlayerSession } = require("../dist/net/PlayerSession");
const { ClientConnection } = require("../dist/net/NetworkBuilder");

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
const settle = () => { for (let i = 0; i < 12; i++) core.World.process(); };

function nativeActor(t, from) {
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

// rows: [openId, closedId, rowY, face] in south-to-north order.
async function openAndCross(t, { id, x, y, from, farX, rows, moveTo, crossed, stays }) {
  settle();
  const f = nativeActor(t, from);
  const isOpen = () => rows.every(([openId, , rowY]) => locAt(openId, farX, rowY) != null);
  const isShut = () => rows.every(([, closedId, rowY]) => locAt(closedId, x, rowY) != null);
  if (isOpen()) {
    // A previous case left the gate standing open (its timed shut is 500 ticks, beyond settle).
    const [openId, , rowY] = rows[0];
    await f.connection.dispatch([{ type: "object_option", id: openId, x: farX, y: rowY, clickType: 1 }]);
    for (let turns = 0; turns < 16 && !isShut(); turns++) core.World.process();
  }
  assert.ok(isShut(), "the gate starts shut");
  await f.connection.dispatch([{ type: "object_option", id, x, y, clickType: 1 }]);
  let openCycle;
  for (let turns = 0; turns < 16 && openCycle == null; turns++) {
    core.World.process();
    if (isOpen()) openCycle = core.World.getProcessCycle();
  }
  assert.ok(openCycle != null, "Open swings both leaves to the far side");
  assert.deepEqual(rows.map(([openId, , rowY]) => locAt(openId, farX, rowY).getFace()),
    rows.map(([, , , face]) => face), "the open leaves stand turned as recorded");
  assert.ok(rows.every(([, , rowY]) => locAt(LEFT, x, rowY) == null && locAt(RIGHT, x, rowY) == null),
    "no closed leaf stands on the gate tiles");
  assert.ok(rows.every(([, , rowY]) => locAt(INVISWALL, x, rowY) == null),
    "no invisible wall: an ordinary double door, not a pass-through gate");
  assert.ok(stays(at(f.player)), `the player has not crossed when the gate opens (at ${at(f.player)})`);
  assert.deepEqual(f.sounds.filter(([, sound]) => sound === 71).map(([cycle]) => cycle), [openCycle],
    "one iron_door_open (71) on the opening tick");
  // The crossing is the player's own subsequent movement.
  await f.connection.dispatch([{ type: "move", worldX: moveTo[0], worldY: moveTo[1], modifierFlags: 0 }]);
  for (let turns = 0; turns < 16 && !crossed(at(f.player)); turns++) core.World.process();
  assert.ok(crossed(at(f.player)), `the player crosses on their own movement to ${at(f.player)}`);
  assert.ok(isOpen(), "the gate still stands open right after the crossing");
  return f;
}

test("2935 gate: south leaf opens eastward, player stays, then crosses eastward on their own movement (priest-in-peril scrubbed)", async (t) => {
  await openAndCross(t, {
    id: RIGHT, x: 2935, y: 3450, from: [2934, 3450], farX: 2936,
    rows: [[OPEN_R, RIGHT, 3450, 3], [OPEN_L, LEFT, 3451, 1]],
    moveTo: [2938, 3450], crossed: ([px]) => px >= 2936, stays: ([px]) => px <= 2935,
  });
});

test("2935 gate: north leaf opens eastward, player stays, then crosses westward on their own movement (20261024T220030)", async (t) => {
  await openAndCross(t, {
    id: LEFT, x: 2935, y: 3451, from: [2937, 3451], farX: 2936,
    rows: [[OPEN_R, RIGHT, 3450, 3], [OPEN_L, LEFT, 3451, 1]],
    moveTo: [2933, 3451], crossed: ([px]) => px <= 2935, stays: ([px]) => px >= 2936,
  });
});

test("2816 gate: leaves swing west, player stays, then crosses westward on their own movement (20261024T220030)", async (t) => {
  await openAndCross(t, {
    id: RIGHT, x: 2816, y: 3183, from: [2817, 3183], farX: 2815,
    rows: [[OPEN_L, LEFT, 3182, 3], [OPEN_R, RIGHT, 3183, 1]],
    moveTo: [2813, 3183], crossed: ([px]) => px <= 2815, stays: ([px]) => px >= 2816,
  });
});
