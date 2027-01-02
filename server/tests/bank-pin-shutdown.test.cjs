// Real logins, SQLite persistence and manually driven engine ticks, as in shutdown-activities.test.cjs.
process.env.DISABLE_PLAYER_BOTS = "1";
process.env.NODE_ENV = "test";
require("./helpers/isolated-plugin-runtime.cjs")("bank-pin-shutdown");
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

let core, engine, exit, Common;
let next = 0;

before(async () => {
  await CachePipeline.initialize(path.resolve(__dirname, ".."));
  require("./helpers/without-tutorial-island.cjs")();
  new NpcDefinitionLoader().load();
  core = PM.getCoreApi();
  core.ObjectDefinition.init();
  core.RegionManager.init();
  Common = require("../plugins/interface/bankpin/Common.BankPin");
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

async function enter() {
  const name = `pincheck${next++}`, listeners = [];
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
    username: name, credentialName: name, isNewLoginAccount: true, profile: "main",
    passwordHash: "x", save: null, loginTokens: null, reconnect: false,
  };
  connection.enterWorld(0, 0);
  const { player } = connection;
  PM.emitCustomEvent("account:skip-onboarding", { player });
  core.RegionManager.loadMapFiles(3222, 3218, true);
  player.moveTo(new core.Location(3222, 3218, 0));
  player.needsPlacement = false;
  await new Promise(resolve => setImmediate(resolve));
  player.getPacketSender().sendInterfaceRemoval();
  await ticks(2);
  return { player, connection };
}

for (const cancel of [true, false]) test(`${cancel ? "cancelled" : "successful"} shutdown retires delayed PIN work`, async t => {
  const bank = await enter(), exchange = await enter(), tools = await enter(), settings = await enter();
  const resumed = [], atOnce = await enter();
  Common.set(atOnce.player, "hash", Common.hash(atOnce.player, "1739"));
  let opened = 0;
  PM.emitCustomEvent("bank-pin:guard", { player: atOnce.player, feature: "stash", resume: () => opened++ });
  await atOnce.connection.dispatch([{ type: "dialogue_amount", amount: 1739 }]);
  atOnce.connection.processTurnPackets();
  for (const [client, feature] of [[bank, "bond"], [exchange, "grand-exchange"], [tools, "tool-leprechaun"]]) {
    const { player, connection } = client;
    Common.set(player, "hash", Common.hash(player, "1739"));
    PM.emitCustomEvent("bank-pin:guard", { player, feature, delay: 2, resume: () => resumed.push(feature) });
    assert.equal(player.getInterfaceId(), 213);
    await connection.dispatch([{ type: "dialogue_amount", amount: 1739 }]);
    connection.processTurnPackets();
    assert.equal(Common.isUnlocked(player), true);
  }
  require("../plugins/interface/bankpin/Settings.BankPin").onAction({
    player: settings.player, action: "open_interface", target: "Bank PIN",
  });
  const reasons = [], failure = Error("cancel after save");
  const report = console.error;
  t.mock.method(console, "error", (...args) => {
    if (args[1] !== failure) report(...args);
  });
  await Server.gracefulShutdown("test", "exit", {
    afterPersist() { if (cancel) throw failure; },
    onCancelled: reason => reasons.push(reason),
  });
  assert.deepEqual(reasons, cancel ? ["cancel after save"] : []);
  assert.equal(exit.mock.callCount(), cancel ? 0 : 1);
  function check() {
    assert.deepEqual([resumed, opened, settings.player.getInterfaceId() === 14], [[], 1, false]);
  }
  await ticks(4);
  check();
  if (!cancel) {
    // Intercepted exit freezes ticks. Thaw the test world to distinguish retirement from a pause.
    goOn();
    await ticks(4);
    check();
  }
});

test("a called-off shutdown leaves the keypad, a wrong entry's box, a countdown and the settings in use", async t => {
  const Settings = require("../plugins/interface/bankpin/Settings.BankPin");
  let now = Date.now();
  Common.setClock(() => now);
  t.after(() => Common.setClock(() => Date.now()));
  const send = ({ connection }, packet) => { connection.dispatch([packet]); connection.processTurnPackets(); };
  const answer = (client, amount) => send(client, { type: "dialogue_amount", amount });
  const keypad = await enter(), wrong = await enter(), locked = await enter(), settings = await enter();
  for (const { player } of [keypad, wrong, locked]) {
    Common.set(player, "hash", Common.hash(player, "1739"));
    if (player === locked.player) Common.set(player, "failures", 1);
    player.getBank(0).open();
  }
  answer(wrong, 9988);
  answer(locked, 9988);
  Settings.show(settings.player);
  const failure = Error("cancel after save"), report = console.error;
  t.mock.method(console, "error", (...args) => { if (args[1] !== failure) report(...args); });
  await Server.gracefulShutdown("test", "exit", { afterPersist() { throw failure; } });
  answer(keypad, 1739);
  send(wrong, { type: "dialogue_continue", widgetId: (229 << 16) | 4, childIndex: 65535 });
  const { setPin, yes } = Common.ids.uids.settings;
  for (const uid of [setPin, yes]) send(settings, { type: "widget_action", widgetId: uid, groupId: uid >>> 16, childId: uid & 65535, buttonNum: 1 });
  for (let i = 0; i < 30; i++) { now += 600; await ticks(1); }
  assert.equal(keypad.player.getInterfaceId(), 12);
  assert.equal(wrong.player.getPacketSender().getChatboxGroupId(), -1);
  assert.equal(settings.player.getInterfaceId(), 213);
  assert.equal(locked.player.getInterfaceId(), 213);
});
