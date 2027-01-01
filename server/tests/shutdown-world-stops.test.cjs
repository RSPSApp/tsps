// Run after `yarn build`: node --test tests/shutdown-world-stops.test.cjs
// Once a shutdown starts the world stands still until the process ends (docs/player-saves.md): the real shutdown,
// game engine, logins, packets and SQLite saves. The disk is held busy by keeping the save writer's answer back.
process.env.DISABLE_PLAYER_BOTS = "1";
process.env.NODE_ENV = "test";
require("./helpers/isolated-plugin-runtime.cjs")("shutdown-world-stops");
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
const { Player } = require("../dist/game/entity/impl/player/Player");

const WHIP = 4151, SHIELD = 1187, COINS = 995;
const LOAD = { [SHIELD]: 1, [COINS]: 5000, [WHIP]: 1 };
const DEATH_TICKS = 7;
const UPDATING = 14;
let core, engine, exit, writeAll;
let next = 0;

before(async () => {
  await CachePipeline.initialize(path.resolve(__dirname, ".."));
  require("./helpers/without-tutorial-island.cjs")();
  core = PM.getCoreApi();
  core.RegionManager.init();
  PM.emitServerStartup({});
  engine = new GameEngine();
  engine.scheduleNextRun = () => {}; // ticks are driven by hand
});

beforeEach((t) => { exit = t.mock.method(process, "exit", () => {}); });
afterEach(async () => {
  writeAll?.();
  // The process lives on here: let the world go on, and empty it.
  Server.shuttingDown = false;
  saves().resumeSaves?.();
  for (const player of [...World.getPlayers()]) if (player) player.getSession().getChannel().close();
  for (let i = 0; i < 30 && World.getPlayers().sizeReturn() > 0; i++) { idle(); await engine.run(); }
  assert.equal(World.getPlayers().sizeReturn(), 0);
  await saves().flush();
});

const saves = () => GameConstants.PLAYER_PERSISTENCE;
const settle = () => new Promise((resolve) => setImmediate(resolve));
const ticks = async (n) => { for (let i = 0; i < n; i++) await engine.run(); };
const online = (client) => World.getPlayerByName(client.name) === client.player;
function idle() { for (const player of World.getPlayers()) player?.getCombat().reset(); }

function channel() {
  const listeners = [];
  return {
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
  };
}

function connect(name) {
  const socket = channel();
  const connection = new ClientConnection(socket);
  const failures = [];
  const failLogin = connection.failLogin.bind(connection);
  connection.failLogin = (code, message) => { failures.push(code); failLogin(code, message); };
  connection.pending = {
    username: name, credentialName: name, isNewLoginAccount: true, profile: "main",
    passwordHash: "x", save: saves().load(name) ?? null, loginTokens: null, reconnect: false,
  };
  return { name, socket, connection, failures };
}

async function enter([x, y] = [3205, 3225], load = LOAD) {
  const client = connect(`halting${next++}`);
  client.connection.enterWorld(0, 0);
  const player = client.player = client.connection.player;
  player.getSkillManager().setMaxLevels(core.Skill.HITPOINTS, 99, false).setCurrentLevel(core.Skill.HITPOINTS, 99, false);
  PM.emitCustomEvent("gravestones:met-death", { player });
  core.RegionManager.loadMapFiles(x, y, true);
  player.moveTo(new core.Location(x, y, 0));
  player.needsPlacement = false;
  player.getInventory().resetItems();
  player.getEquipment().resetItems();
  for (const [id, amount] of Object.entries(load)) player.getInventory().adds(Number(id), amount);
  player.setSkullType(core.SkullType.WHITE_SKULL);
  player.setSkullTimer(5000); // nothing kept
  await engine.run();
  return client;
}

function stored(client) {
  const player = new Player(null);
  saves().load(client.name).applyToPlayer(player);
  return player;
}

/** The load's items in a player's save: carried, and in the grave. */
function saved(client) {
  const player = stored(client);
  const total = {};
  const add = (id, amount) => { if (LOAD[id]) total[id] = (total[id] ?? 0) + amount; };
  for (const item of player.getInventory().getValidItems()) add(item.getId(), item.getAmount());
  for (const item of player.getAttribute("gravestones:grave")?.items ?? []) add(item.id, item.amount);
  return total;
}

/** The reasons of a player's saved copies, newest first. */
const history = (client) => saves().listSnapshots(client.name, 50).map(({ reason }) => reason);

/** The writer's answers wait until `write()`, as on a slow disk. */
function busyDisk(t) {
  const waiting = [];
  const backend = saves();
  const onWritten = backend.onWritten.bind(backend);
  let busy = true;
  t.mock.method(backend, "onWritten", (answer) => (busy ? waiting.push(answer) : onWritten(answer)));
  const write = writeAll = () => { busy = false; for (const answer of waiting.splice(0)) onWritten(answer); };
  return { write };
}

async function finish(shutdown, disk) {
  await settle();
  assert.equal(exit.mock.callCount(), 0, "the shutdown waits for its saves");
  disk.write();
  await shutdown;
  assert.equal(exit.mock.callCount(), 1);
}

const DEATHS = { "by another player": [3100, 3600], "to a monster": undefined, "in an instance the shutdown closes": undefined };
for (const [how, place] of Object.entries(DEATHS)) {
  test(`a death ${how} is over when the shutdown saves, however far it was`, async (t) => {
    const instance = how.startsWith("in an instance") ? require("../plugins/bosses/maggotking/Instance.MaggotKing") : null;
    for (let passed = 0; passed <= DEATH_TICKS; passed++) {
      exit.mock.resetCalls();
      const victim = await enter(place);
      if (instance) assert.equal(instance.enter(victim.player), true);
      const killer = place ? await enter(place, {}) : null;
      if (killer) {
        victim.player.getCombat().setUnderAttack(killer.player);
        victim.player.getCombat().addDamage(killer.player, 99);
      }
      victim.player.setHitpoints(0);
      await ticks(passed);
      const floor = () => World.getItems().filter((item) => item.getOwner() === killer?.name && !item.isPendingRemoval()).length;
      const cycle = World.getProcessCycle(), dropped = floor();
      const disk = busyDisk(t);
      const shutdown = Server.gracefulShutdown("test");
      await settle();
      await ticks(DEATH_TICKS + 3);
      assert.equal(World.getProcessCycle(), cycle, "no tick runs");
      assert.equal(floor(), dropped, "nothing more is dropped");
      await finish(shutdown, disk);
      const label = `${passed} ticks into the death`;
      const grave = () => stored(victim).getAttribute("gravestones:grave");
      if (passed < DEATH_TICKS) {
        assert.deepEqual(saved(victim), LOAD, label);
        assert.equal(Boolean(grave()), !killer, `${label}: in the grave, or carried after a player's kill`);
        assert.equal(stored(victim).getHitpoints(), 99, label);
      } else {
        assert.deepEqual(saved(victim), killer ? {} : LOAD, label);
        assert.equal(Boolean(grave()), !killer, label);
      }
      if (instance) assert.ok(!instance.sessionOf(victim.player), `${label}: closed`);
      if (killer) assert.deepEqual(saved(killer), {}, label);
      assert.equal(history(victim)[0], "shutdown");
      t.mock.reset();
      exit = t.mock.method(process, "exit", () => {});
      Server.shuttingDown = false;
      saves().resumeSaves();
      victim.socket.close();
      killer?.socket.close();
      idle();
      await ticks(DEATH_TICKS + 1);
    }
  });
}

test("everyone is saved once, with an autosave under way and whatever else asks for a save", async (t) => {
  const client = await enter();
  const other = await enter();
  const disk = busyDisk(t);
  saves().save(client.player, "autosave");
  saves().requestSave(client.player, "construction");
  await settle(); // both are with the writer, still unanswered
  const written = t.mock.method(saves(), "send"); // every save goes through it
  const shutdown = Server.gracefulShutdown("test");
  await settle();
  client.player.getInventory().adds(COINS, 1);
  saves().save(client.player, "grand-exchange");
  saves().requestSave(client.player, "clue");
  other.socket.close();
  await settle();
  await assert.rejects(saves().flush(), /held/, "a save that waits doesn't count as written");
  await ticks(3);
  assert.equal(online(other), true, "a lost connection waits too");
  await finish(shutdown, disk);
  assert.deepEqual(saved(client), LOAD);
  assert.deepEqual(saved(other), LOAD);
  assert.deepEqual(written.mock.calls.flatMap((call) => call.arguments[0].map(({ username }) => username)).sort(), [client.name, other.name], "one save each");
});

test("a second signal changes nothing", async (t) => {
  const client = await enter();
  const save = t.mock.method(World, "savePlayers");
  const hooks = t.mock.method(PM, "emitServerShutdown");
  const disk = busyDisk(t);
  const shutdown = Server.gracefulShutdown("SIGINT");
  await Server.gracefulShutdown("SIGTERM");
  await settle();
  const cancelled = [];
  Server.shutdown("SIGINT", { onCancelled: (reason) => cancelled.push(reason) });
  assert.deepEqual(cancelled, ["a shutdown is already in progress"]);
  await finish(shutdown, disk);
  assert.deepEqual([save.mock.callCount(), hooks.mock.callCount()], [1, 1]);
  assert.deepEqual(saved(client), LOAD);
});

test("nobody logs in and no packet is acted on during a shutdown", { timeout: 10_000 }, async (t) => {
  const client = await enter();
  const accepted = connect(`halting${next++}`); // past the password, not yet in the world
  const checking = connect(`halting${next++}`);
  checking.connection.pending = undefined;
  let hash;
  t.mock.method(saves(), "encryptPassword", () => new Promise((resolve) => { hash = () => resolve("x:y"); }));
  const revision = CachePipeline.getActive().revision;
  const started = checking.connection.login(checking.name, "password", revision);
  await settle();
  const messages = [];
  const emit = PM.emitCustomEvent.bind(PM);
  t.mock.method(PM, "emitCustomEvent", (name, event) => { if (name === "network:plugin-message") messages.push(event.channel); return emit(name, event); });

  const disk = busyDisk(t);
  const shutdown = Server.gracefulShutdown("test");
  await settle();
  const newcomer = connect(`halting${next++}`);
  newcomer.connection.pending = undefined;
  await newcomer.connection.dispatch([{ type: "login", username: newcomer.name, password: "password", revision, flags: 0 }]);
  await accepted.connection.dispatch([{ type: "handshake", clientType: 0, capabilities: 0 }]);
  hash();
  await started;
  await checking.connection.dispatch([{ type: "handshake", clientType: 0, capabilities: 0 }]);
  for (const { failures, connection } of [newcomer, accepted, checking]) {
    assert.deepEqual(failures, [UPDATING]);
    assert.equal(connection.getPlayer(), undefined);
  }
  const at = client.player.getLocation().clone();
  await client.connection.dispatch([
    { type: "plugin_message", channel: "test", data: {} },
    { type: "move", worldX: at.getX() + 3, worldY: at.getY(), modifierFlags: 0 },
  ]);
  await ticks(3);
  assert.deepEqual(messages, []);
  assert.ok(client.player.getLocation().equals(at));
  assert.equal(World.getPlayers().sizeReturn(), 1);
  await finish(shutdown, disk);
  assert.equal(saves().exists(newcomer.name), false);

  // The names are free once the world is up again.
  Server.shuttingDown = false;
  const again = connect(accepted.name);
  again.connection.enterWorld(0, 0);
  assert.ok(World.getPlayerByName(accepted.name));
});

test("a shutdown called from within a tick saves the end of that tick", async (t) => {
  const client = await enter();
  const { Task, TaskManager } = core;
  let shutdown;
  TaskManager.submit(new (class extends Task {
    constructor() { super(1, "shutdown-in-a-tick"); }
    execute() { this.stop(); shutdown = Server.gracefulShutdown("test"); }
  })());
  t.mock.method(client.player, "process", () => client.player.getInventory().deleteNumber(WHIP, 1));
  await engine.run();
  await shutdown;
  assert.ok(shutdown);
  assert.deepEqual(saved(client), { [SHIELD]: 1, [COINS]: 5000 });
});

for (const [why, error, limit] of [["fail", /write failed/, false], ["are not written in time", /not written within 30 seconds/, true]]) {
  test(`a shutdown whose saves ${why} is cancelled, and the world goes on`, { timeout: 10_000 }, async (t) => {
    t.mock.method(console, "error", () => {});
    const client = await enter();
    const cancelled = [];
    let fail;
    if (limit) t.mock.timers.enable({ apis: ["setTimeout"] });
    const flush = t.mock.method(saves(), "flush", () => new Promise((_, reject) => { fail = () => reject(new Error("write failed")); }));
    const shutdown = Server.gracefulShutdown("test", "exit", { onCancelled: (reason) => cancelled.push(reason) });
    await settle();
    client.player.getInventory().deleteNumber(WHIP, 1);
    saves().requestSave(client.player, "bank");
    if (limit) t.mock.timers.tick(30_000);
    else fail();
    await shutdown;
    flush.mock.restore();
    assert.match(cancelled.join(), error);
    assert.equal(exit.mock.callCount(), 0);
    assert.equal(Server.isShuttingDown(), false);

    const cycle = World.getProcessCycle();
    await engine.run();
    assert.equal(World.getProcessCycle(), cycle + 1, "ticking again");
    await saves().flush();
    assert.equal(history(client)[0], "bank", "the save it asked for is written now");
    assert.deepEqual(saved(client), { [SHIELD]: 1, [COINS]: 5000 });
  });
}

test("one value that can't be stored doesn't stop a shutdown", async (t) => {
  t.mock.method(console, "error", () => {});
  PM.createApi("Halting").persistAttribute("halting:room");
  const client = await enter();
  client.player.setAttribute("halting:room", { id: 1, at: new Map() });
  await Server.gracefulShutdown("test");
  assert.equal(exit.mock.callCount(), 1);
  assert.deepEqual(saved(client), LOAD);
  assert.deepEqual(stored(client).getAttribute("halting:room"), { id: 1 });
});

test("a player held in combat after a lost connection can still die", async () => {
  const fighter = await enter();
  const other = await enter();
  fighter.player.getCombat().setUnderAttack(other.player);
  fighter.socket.close();
  await ticks(2);
  assert.equal(online(fighter), true, "held in combat");
  fighter.player.setHitpoints(0);
  assert.equal(fighter.player.isDyingReturn(), true);
  await ticks(DEATH_TICKS + 1);
  assert.equal(online(fighter), false, "gone after the death");
  await saves().flush();
  const back = connect(fighter.name);
  back.connection.enterWorld(0, 0);
  assert.equal(back.connection.player.getHitpoints(), 99);
  assert.equal(back.connection.player.getInventory().getValidItems().length, 0);
  assert.deepEqual(saved(fighter), LOAD, "in the grave");
});

test("a player who has left the world doesn't die in it", async () => {
  const client = await enter();
  client.socket.close();
  await engine.run();
  assert.equal(online(client), false);
  await saves().flush();
  const copies = history(client);
  client.player.setHitpoints(0);
  assert.ok(!client.player.isDyingReturn());
  await ticks(DEATH_TICKS + 1);
  await saves().flush();
  assert.deepEqual(history(client), copies, "not saved again");
  assert.deepEqual(saved(client), LOAD);
});

// What a logout ends, which a shutdown's save would otherwise bring back.
test("Vengeance doesn't outlive a shutdown, as it doesn't a logout", async () => {
  const client = await enter();
  client.player.setHasVengeance(true);
  await Server.gracefulShutdown("test");
  assert.equal(exit.mock.callCount(), 1);
  assert.equal(stored(client).hasVengeanceReturn(), false);
});

const UZER = [3468, 3111], LANDED = "3309,3110,0"; // Uzer to the Shantay Pass
const FARE = 200;
const at = (player) => { const l = player.getLocation(); return [l.getX(), l.getY(), l.getZ()].join(); };
async function flying() {
  const client = await enter(UZER, { [COINS]: 1000 });
  const { player } = client;
  player.getPacketSender().sendInterfaceRemoval(); // the new character's design screen
  const step = { player: "That sounds good, take me there." };
  const line = { player, npc: { getId: () => 21, getLocation: () => new core.Location(...UZER, 0), isRegistered: () => true, getSize: () => 1, getPrivateArea: () => null }, definition: { getName: () => "Rug Merchant" }, step };
  PM.emitCustomEvent("npc-dialogue:line", line);
  line.after();
  await ticks(20);
  assert.ok(player.getRenderAnimations(), "aloft");
  assert.notEqual(at(player), LANDED);
  return client;
}

test("a magic carpet's rider is saved where the ride they paid for lands", async () => {
  const client = await flying();
  await Server.gracefulShutdown("test");
  assert.equal(exit.mock.callCount(), 1);
  assert.equal(at(stored(client)), LANDED);
  assert.equal(stored(client).getInventory().getAmount(COINS), 1000 - FARE);
});

test("a shutdown that is called off leaves a carpet's rider landed and free to go", async (t) => {
  t.mock.method(console, "error", () => {});
  const { player } = await flying();
  const flush = t.mock.method(saves(), "flush", () => Promise.reject(new Error("write failed")));
  await Server.gracefulShutdown("test");
  flush.mock.restore();
  assert.equal(exit.mock.callCount(), 0);
  await ticks(3);
  assert.equal(at(player), LANDED);
  assert.equal(player.getRenderAnimations(), null);
  assert.equal(player.getMovementQueue().isMovementBlocked(), false);
  assert.equal(player.getAttribute("magic-carpets:ride"), null, "no longer flying, which refuses teleports");
});
