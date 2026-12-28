// Run after `yarn build`: node --test tests/red-reef-seabed-run.test.cjs
// Nothing makes a player run on the Red Reef seabed (rsprox 241/900144: run goes off with the dive at tick 4664, and
// the orb is refused at 4815, 4820 and 4822). A real Player in the World and the packets the client sends.
const assert = require("node:assert/strict");
const path = require("node:path");
const { before, after, test } = require("node:test");
require("../dist/Server").Server.installProductionPathResolver();
const { CachePipeline } = require("../dist/game/cache/CachePipeline");
const { PluginManager: PM } = require("../dist/plugins/PluginManager");
const { Player } = require("../dist/game/entity/impl/player/Player");
const { PlayerSession } = require("../dist/net/PlayerSession");
const { ClientConnection } = require("../dist/net/NetworkBuilder");

const SEABED = [2846, 8941, 1]; // where the recording's orb clicks were
const ASHORE = [3103, 3424, 0];
const CTRL = 1;
const RUN_INVERT_MODE_VARBIT = 13132;
let core, next = 8800;
const previousBots = process.env.DISABLE_PLAYER_BOTS;

before(async () => {
  process.env.DISABLE_PLAYER_BOTS = "1";
  await CachePipeline.initialize(path.resolve(__dirname, ".."));
  PM.loadFromDirectory(path.resolve(__dirname, "../plugins"));
  core = PM.getCoreApi();
  core.RegionManager.init();
  for (const [x, y] of [SEABED, ASHORE]) core.RegionManager.loadMapFiles(x, y);
  PM.emitServerStartup({});
});
after(() => {
  try { PM.emitServerShutdown({}); } finally {
    if (previousBots === undefined) delete process.env.DISABLE_PLAYER_BOTS;
    else process.env.DISABLE_PLAYER_BOTS = previousBots;
  }
});

function actor(t, [x, y, z], running) {
  const channel = { kind: "test", remoteAddress: "127.0.0.1", isOpen: () => true, send: () => true, close() {}, onData() {}, onError() {}, onClose() {} };
  const p = new Player(new PlayerSession(channel));
  p.setUsername("seabed" + next++);
  p.setAttribute("bot-skip-persistence", true);
  p.setLocation(new core.Location(x, y, z));
  p.setRunning(running);
  p.getPacketSender().sendVarbit(RUN_INVERT_MODE_VARBIT, 3);
  assert.equal(core.World.getPlayers().add(p), true);
  p.needsPlacement = false;
  const c = new ClientConnection(channel);
  c.player = p;
  t.after(() => {
    core.TaskManager.cancelTasks(p.getIndex());
    if (p.isRegistered()) core.World.getPlayers().removes(p);
  });
  core.World.process();
  p.needsPlacement = false;
  return { p, c };
}

/** The most tiles covered in one tick of a walk click `dx` tiles east. */
async function stride({ p, c }, modifierFlags, dx = 4) {
  await c.dispatch([{ type: "move", worldX: p.getLocation().getX() + dx, worldY: p.getLocation().getY(), modifierFlags, run: false }]);
  c.processTurnPackets();
  let most = 0;
  for (let i = 0; i < 6; i++) {
    const from = p.getLocation().clone();
    core.World.process();
    most = Math.max(most, from.getDistance(p.getLocation()));
  }
  return most;
}

test("a Ctrl-click walks on the seabed, and runs again once ashore", async (t) => {
  const f = actor(t, SEABED, false);
  assert.equal(await stride(f, CTRL), 1);
  f.p.moveTo(new core.Location(...ASHORE));
  core.World.process();
  f.p.needsPlacement = false;
  assert.equal(await stride(f, CTRL), 2);
});

test("a player who logs in on the seabed with run on walks, and the run orb goes off", async (t) => {
  const f = actor(t, SEABED, true);
  assert.equal(await stride(f, 0), 1);
  assert.equal(f.p.isRunningReturn(), false);
});
