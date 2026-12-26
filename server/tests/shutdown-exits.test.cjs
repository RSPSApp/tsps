// Run after `yarn build`: node --test tests/shutdown-exits.test.cjs
// A server stop saves players where they stand (docs/player-saves.md): in the Shellbane gryphon's cave or on the Grotesque
// Guardians' roof, whose exits only know the visit that went with the server. The next login puts the player where the
// exit leads. Real client messages, the real shutdown, SQLite saves, logins and game engine, with every plugin loaded.
process.env.DISABLE_PLAYER_BOTS = "1";
process.env.NODE_ENV = "test";
require("./helpers/isolated-plugin-runtime.cjs")("shutdown-exits");
require("./helpers/clean-hook-log.cjs");
const assert = require("node:assert/strict");
const path = require("node:path");
const { before, beforeEach, afterEach, test } = require("node:test");
const { Server } = require("../dist/Server");
Server.installProductionPathResolver();
const { CachePipeline } = require("../dist/game/cache/CachePipeline");
const { PluginManager: PM } = require("../dist/plugins/PluginManager");
const { ClientConnection } = require("../dist/net/NetworkBuilder");
const { World } = require("../dist/game/World");
const { GameEngine } = require("../dist/game/GameEngine");
const { GameConstants } = require("../dist/game/GameConstants");
const { NpcDefinitionLoader } = require("../dist/game/definition/loader/impl/NpcDefinitionLoader");
const QuestRuntime = require("../plugins/quests/QuestRuntime");
const Gryphon = require("../plugins/bosses/shellbane/Cave.ShellbaneGryphon");
const Guardians = require("../plugins/bosses/grotesqueguardians/Roof.GrotesqueGuardians");

let core, engine, exit;
let next = 0;

before(async () => {
  await CachePipeline.initialize(path.resolve(__dirname, ".."));
  require("./helpers/without-tutorial-island.cjs")();
  new NpcDefinitionLoader().load();
  core = PM.getCoreApi();
  core.ObjectDefinition.init();
  core.RegionManager.init();
  PM.emitServerStartup({});
  engine = new GameEngine();
  engine.scheduleNextRun = () => {}; // ticks are driven by hand
});
beforeEach((t) => {
  // The process lives on here after a stop, so it may not end and the world keeps its objects and NPCs.
  exit = t.mock.method(process, "exit", () => {});
  t.mock.method(core.ObjectManager, "removePluginObjects", () => 0);
  t.mock.method(PM, "removeUnownedPluginNpcs", () => 0);
});
afterEach(async () => {
  goOn();
  for (const player of [...World.getPlayers()]) if (player) await leave(player);
  await saves().flush();
});

const saves = () => GameConstants.PLAYER_PERSISTENCE;
const ticks = async (n) => { for (let i = 0; i < n; i++) await engine.run(); };
const at = ({ player }) => [player.getLocation().getX(), player.getLocation().getY(), player.getLocation().getZ()];
const quest = (key) => QuestRuntime.getRegisteredQuests().findLast((entry) => entry.key === key);

/** After a stop: the world goes on. */
function goOn() {
  Server.shuttingDown = false;
  saves().resumeSaves();
}

async function leave(player) {
  player.getSession().getChannel().close();
  for (let i = 0; i < 200 && player.isRegistered(); i++) { player.getCombat().reset(); await engine.run(); }
  assert.equal(player.isRegistered(), false);
}

function connect(name, save) {
  const listeners = [];
  const connection = new ClientConnection({
    kind: "test", remoteAddress: "127.0.0.1", readyState: 1, connected: true,
    isOpen() { return this.readyState === 1; },
    send() { return true; }, onData() {}, onError() {}, onClose(listener) { listeners.push(listener); },
    close() {
      if (this.readyState !== 1) return;
      this.readyState = 3;
      this.connected = false;
      for (const listener of listeners) listener(1006, "");
    },
    disconnect() { this.close(); },
  });
  connection.pending = {
    username: name, credentialName: name, isNewLoginAccount: !save, profile: "main",
    passwordHash: "x", save, loginTokens: null, reconnect: false,
  };
  connection.enterWorld(0, 0);
  return { name, connection, player: connection.player };
}

async function enter({ tile = [3222, 3218, 0], done = [], stages = {} } = {}) {
  const client = connect(`exit${next++}`, null);
  const { player } = client;
  for (const skill of [core.Skill.HITPOINTS, core.Skill.DEFENCE]) {
    player.getSkillManager().setExperience(skill, core.SkillManager.getExperienceForLevel(99)).setMaxLevels(skill, 99, false).setCurrentLevel(skill, 99, false);
  }
  PM.emitCustomEvent("account:skip-onboarding", { player });
  core.RegionManager.loadMapFiles(tile[0], tile[1], true);
  player.moveTo(new core.Location(...tile));
  player.needsPlacement = false;
  await new Promise((resolve) => setImmediate(resolve));
  player.getPacketSender().sendInterfaceRemoval();
  player.getInventory().resetItems();
  player.getEquipment().resetItems();
  for (const key of done) quest(key).setStage(player, quest(key).completionValue);
  for (const [key, stage] of Object.entries(stages)) quest(key).setStage(player, stage);
  await ticks(2);
  return client;
}

const clickLoc = (client, { id, x, y }, option) => client.connection.dispatch([{ type: "object_option", id, x, y, clickType: core.ObjectDefinition.forPlayer(id, client.player).interactions.indexOf(option) + 1 }]);

async function until(done, what, limit = 30) {
  for (let i = 0; i < limit && !done(); i++) await ticks(1);
  assert.ok(done(), what);
}

/** Stops the server, starts it again and logs the player in from the save the stop made. */
async function stopAndLogIn({ name, player }) {
  await Server.gracefulShutdown("test");
  assert.equal(exit.mock.callCount(), 1);
  assert.equal(saves().listSnapshots(name, 1)[0].reason, "shutdown");
  const save = saves().load(name);
  goOn();
  await leave(player);
  const back = connect(name, save);
  back.player.needsPlacement = false;
  await ticks(3);
  return back;
}

/** The disk refuses this player's save, so the stop is called off and the world goes on. */
async function stopCalledOff(t, { name, player }) {
  const persistence = saves();
  persistence.save(player, "autosave");
  await persistence.flush();
  persistence.database.exec(`CREATE TRIGGER full BEFORE UPDATE ON player_saves WHEN NEW.username = '${name}' BEGIN SELECT RAISE(ABORT, 'disk full'); END`);
  const log = t.mock.method(console, "error", () => {});
  const reasons = [];
  try {
    await Server.gracefulShutdown("test", "exit", { onCancelled: (reason) => reasons.push(reason) });
  } finally {
    persistence.database.exec("DROP TRIGGER full");
    log.mock.restore();
  }
  assert.match(reasons.join(), /disk full/);
  assert.equal(exit.mock.callCount(), 0);
}

// ---------------------------------------------------------------------------------------------- the two places

/** `inside`: a way to be there; `far`: a tile well away from the arrival; `door` and `option`: the exit; `out`: where it leads. */
const PLACES = {
  "the Shellbane gryphon's cave": {
    async inside() {
      const client = await enter({ done: ["troubled_tortugans"] });
      Gryphon.goIn(client.player);
      return client;
    },
    far: [3186, 8874, 0], door: { id: 58442, x: 3167, y: 8873 }, option: "Exit", out: [3176, 2476, 0],
  },
  "the Grotesque Guardians' roof": {
    async inside() {
      const client = await enter();
      Guardians.goUp(client.player);
      return client;
    },
    far: [1702, 4580, 0], door: { id: 31674, x: 1695, y: 4563 }, option: "Quick-escape", out: [3426, 3541, 2],
  },
};

for (const [name, place] of Object.entries(PLACES)) {
  test(`${name}: after a server stop the player is where its exit leads`, async () => {
    const client = await place.inside();
    await ticks(2);
    assert.notDeepEqual(at(client), place.out);
    const back = await stopAndLogIn(client);
    assert.deepEqual([at(back), back.player.getPrivateArea()], [place.out, null]);
  });

  test(`${name}: a player an earlier stop left in there is let out at the next login, wherever they stand`, async () => {
    const client = await enter({ done: ["troubled_tortugans"] });
    core.RegionManager.loadMapFiles(place.far[0], place.far[1], true);
    client.player.moveTo(new core.Location(...place.far));
    await ticks(2);
    assert.deepEqual(at(client), place.far);
    assert.deepEqual(at(await stopAndLogIn(client)), place.out);
  });

  test(`${name}: a stop called off leaves the player inside, and the exit works`, async (t) => {
    const client = await place.inside();
    await stopCalledOff(t, client);
    await ticks(1);
    assert.notDeepEqual(at(client), place.out);
    assert.ok(client.player.getPrivateArea());
    await clickLoc(client, place.door, place.option);
    await until(() => String(at(client)) === String(place.out), "out");
  });
}

test("the Shellbane gryphon's cave: who is there for Troubled Tortugans gets the quest's cave back, not the way out", async () => {
  const client = await enter({ stages: { troubled_tortugans: 28 } });
  client.player.moveTo(new core.Location(3170, 8873, 0));
  const back = await stopAndLogIn(client);
  assert.deepEqual(at(back), [3170, 8873, 0]);
  assert.ok(back.player.getPrivateArea(), "a copy of the cave");
});
