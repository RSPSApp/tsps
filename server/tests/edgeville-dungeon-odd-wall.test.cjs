// Run after `yarn build`: node --test tests/edgeville-dungeon-odd-wall.test.cjs
// Edgeville Dungeon's odd looking wall (oddwall_l 1736 / oddwall_r 1734) to the rats' room west of it.
// rsprox 321 (rev 230), ticks 1187-1190: Push from the west tile, the wall opens on the next tick with
// scrape (2410): inviswall on both wall tiles, openoddwall_l/_r one tile west. The player is across a
// tick later and the wall is back two ticks after it opened. Ticks 172-177 are the same swap from the east side.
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

const WALL_L = { id: 1736, x: 3094, y: 9895 };
const WALL_R = { id: 1734, x: 3094, y: 9896 };
const OPEN_L = 1737;
const OPEN_R = 1735;
const INVISWALL = 38848;
const SCRAPE = 2410;
let core;
let next = 7300;
const hookErrors = [];
const originalError = console.error;
console.error = (...args) => { hookErrors.push(args.map(String)); originalError(...args); };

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
    core.RegionManager.loadMapFiles(WALL_L.x, WALL_L.y);
    PluginManager.emitServerStartup({});
  } finally { config.mock.restore(); }
});

after(() => {
  try { PluginManager.emitServerShutdown({}); }
  finally { console.error = originalError; assert.deepEqual(hookErrors, [], "no runtime hook errors"); }
});

const at = (player) => [player.getLocation().getX(), player.getLocation().getY()];
const locAt = (id, x, y) => {
  for (const list of core.MapObjects.mapObjects.values()) {
    for (const object of list) {
      const where = object.getLocation();
      if (object.getId() === id && where.getX() === x && where.getY() === y && where.getZ() === 0) return object;
    }
  }
  return null;
};
const isOpen = () => locAt(INVISWALL, WALL_L.x, WALL_L.y) != null && locAt(INVISWALL, WALL_R.x, WALL_R.y) != null
  && locAt(OPEN_L, WALL_L.x - 1, WALL_L.y) != null && locAt(OPEN_R, WALL_R.x - 1, WALL_R.y) != null
  && locAt(WALL_L.id, WALL_L.x, WALL_L.y) == null && locAt(WALL_R.id, WALL_R.x, WALL_R.y) == null;
const isShut = () => locAt(WALL_L.id, WALL_L.x, WALL_L.y) != null && locAt(WALL_R.id, WALL_R.x, WALL_R.y) != null
  && locAt(INVISWALL, WALL_L.x, WALL_L.y) == null && locAt(OPEN_L, WALL_L.x - 1, WALL_L.y) == null
  && locAt(OPEN_R, WALL_R.x - 1, WALL_R.y) == null;

function actor(t, from, running = false) {
  const channel = {
    kind: "test", remoteAddress: "127.0.0.1", isOpen: () => true, send: () => true,
    close() {}, onData() {}, onError() {}, onClose() {},
  };
  const session = new PlayerSession(channel);
  const player = new Player(session, new core.Location(...from, 0));
  const name = "oddwall" + next++;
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
  const messages = [];
  const sender = player.getPacketSender();
  const sendSound = sender.sendSoundEffect.bind(sender);
  t.mock.method(sender, "sendSoundEffect", (...args) => {
    sounds.push([core.World.getProcessCycle(), ...args]);
    return sendSound(...args);
  });
  const sendMessage = player.sendMessage.bind(player);
  t.mock.method(player, "sendMessage", (...args) => { messages.push(String(args[0])); return sendMessage(...args); });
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
  return { player, connection, sounds, messages };
}

const settle = () => { for (let i = 0; i < 12; i++) core.World.process(); };

async function pushAndCross(t, { from, to, wall = WALL_L, stand, running = false }) {
  settle();
  assert.ok(isShut(), "the wall starts shut");
  const f = actor(t, from, running);
  const inputCycle = core.World.getProcessCycle();
  await f.connection.dispatch([{ type: "object_option", id: wall.id, x: wall.x, y: wall.y, clickType: 1 }]);
  let arrivalCycle = from[0] === stand[0] && from[1] === stand[1] ? inputCycle : undefined;
  let openCycle, crossCycle, closeCycle;
  for (let turns = 0; turns < 25 && closeCycle == null; turns++) {
    core.World.process();
    const cycle = core.World.getProcessCycle();
    const position = at(f.player);
    if (arrivalCycle == null && position[0] === stand[0] && position[1] === stand[1]) arrivalCycle = cycle;
    if (isOpen() && openCycle == null) openCycle = cycle;
    if (position[0] === to[0] && position[1] === to[1] && crossCycle == null) crossCycle = cycle;
    if (openCycle != null && isShut()) closeCycle = cycle;
  }
  assert.ok(Number.isInteger(openCycle), "Push swaps both wall leaves for inviswall and the open leaves");
  assert.equal(crossCycle, openCycle + 1, "the player is across the tick after it opens (t1189)");
  assert.equal(closeCycle, openCycle + 2, "the wall is back two ticks after opening");
  assert.deepEqual(f.sounds.filter(([, id]) => id === SCRAPE).map(([cycle]) => cycle), [openCycle],
    "one scrape (2410) on the opening tick");
  assert.deepEqual(f.messages.filter((m) => /nothing interesting/i.test(m)), [], "no fallback message");
  settle();
  assert.deepEqual(at(f.player), to, "the player stays on the far side");
  assert.ok(isShut());
  return { f, arrivalCycle, openCycle };
}

test("Odd looking wall: Push from the rats' room (west) crosses east", async (t) => {
  const { arrivalCycle, openCycle } = await pushAndCross(t, {
    from: [WALL_L.x - 1, WALL_L.y], stand: [WALL_L.x - 1, WALL_L.y], to: [WALL_L.x, WALL_L.y],
  });
  assert.equal(openCycle, arrivalCycle + 1, "an in-reach Push opens on the next tick (rsprox 321 t1187-1188)");
});

test("Odd looking wall: Push from the dungeon (east) crosses west into the rats' room", async (t) => {
  await pushAndCross(t, { from: [WALL_L.x, WALL_L.y], stand: [WALL_L.x, WALL_L.y], to: [WALL_L.x - 1, WALL_L.y] });
});

test("Odd looking wall: the right leaf opens the same pair, and a walked approach crosses", async (t) => {
  await pushAndCross(t, {
    from: [WALL_R.x + 1, WALL_R.y + 4], wall: WALL_R, stand: [WALL_R.x, WALL_R.y], to: [WALL_R.x - 1, WALL_R.y],
    running: true,
  });
});
