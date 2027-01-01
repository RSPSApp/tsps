// Fight Pit with real packets, game ticks and SQLite. Uses the shutdown-activities fixture pattern.
process.env.DISABLE_PLAYER_BOTS = "1";
process.env.NODE_ENV = "test";
require("./helpers/isolated-plugin-runtime.cjs")("fight-pit");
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
const { decodeClientPackets } = require("../dist/net/protocol/ClientProtocol");
const { ClientPacketId } = require("../dist/net/protocol/NativeClientPackets");
const { GameConstants } = require("../dist/game/GameConstants");
const { NpcDefinitionLoader } = require("../dist/game/definition/loader/impl/NpcDefinitionLoader");

const { state, endGame, isChampion, TOKKUL_OWED_ATTRIBUTE } = require("../plugins/minigames/TzhaarFightPits.plugin")._test;
const HUD = (161 << 16) | 8;
const LOBBY = [2399, 5170, 0];
const OUT = [2399, 5178, 0];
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
function listenerCounts() {
  return new Map([...PM.customEventHooks].map(([name, hooks]) => [name, hooks.length]));
}

let baseline;
beforeEach((t) => {
  baseline = listenerCounts();
  // The process lives on here after a stop, so it may not end and the world keeps its objects and NPCs.
  exit = t.mock.method(process, "exit", () => {});
  t.mock.method(core.ObjectManager, "removePluginObjects", () => 0);
  t.mock.method(PM, "removeUnownedPluginNpcs", () => 0);
});
afterEach(async () => {
  goOn();
  for (const player of [...World.getPlayers()]) if (player) await leave(player);
  await saves().flush();
  if (state.phase === "active") endGame(null); // Isolate subsequent cases even if cleanup failed.
  assert.deepEqual(listenerCounts(), baseline);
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

async function enter(at = LOBBY) {
  const client = connect(`pit${next++}`, null);
  const { player } = client;
  PM.emitCustomEvent("account:skip-onboarding", { player });
  move(client, at);
  player.needsPlacement = false;
  await new Promise((resolve) => setImmediate(resolve));
  player.getPacketSender().sendInterfaceRemoval();
  await ticks(2);
  return client;
}

async function until(done, what, limit = 20) {
  for (let i = 0; i < limit && !done(); i++) await ticks(1);
  assert.ok(done(), what);
}

/** Stops the server, starts it again and logs everyone in from the saves the stop made. */
async function stopAndLogIn(...clients) {
  await Server.gracefulShutdown("test");
  assert.equal(exit.mock.callCount(), 1);
  const loaded = clients.map(({ name }) => {
    assert.equal(saves().listSnapshots(name, 1)[0].reason, "shutdown");
    return saves().load(name);
  });
  goOn();
  const back = [];
  for (const [i, { name, player }] of clients.entries()) {
    await leave(player);
    World.getItems().filter((item) => item.getOwner() === name).forEach((item) => core.ItemOnGroundManager.deregister(item)); // the floor went with the server
    const client = connect(name, loaded[i]);
    client.player.needsPlacement = false;
    back.push(client);
  }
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
  assert.doesNotMatch(log.mock.calls.map((call) => call.arguments.join(" ")).join("\n"), /settling|\[plugins\]/);
  assert.equal(exit.mock.callCount(), 0);
  assert.equal(Server.isShuttingDown(), false);
}

/** A deadly hit has landed and the death is under way. */
async function kill({ player }) {
  player.getCombat().getHitQueue().addPendingDamage([new core.HitDamage(player.getHitpoints(), core.HitMask.RED)]);
  await until(() => player.isFinishingDeath(), "dying");
}
const move = ({ player }, at) => { core.RegionManager.loadMapFiles(at[0], at[1], true); player.moveTo(new core.Location(...at)); };

async function match() {
  const a = await enter(), b = await enter();
  await until(() => state.phase === "active", "fight started", 25);
  await ticks(1);
  return [a, b];
}

function observe(t, name) {
  const players = [];
  const emit = PM.emitCustomEvent;
  t.mock.method(PM, "emitCustomEvent", function (...args) {
    if (args[0] === name) players.push(args[1].player);
    return emit.apply(this, args);
  });
  return players;
}

for (const spectatorFirst of [false, true]) {
  test(`last spectator disconnects ${spectatorFirst ? "before" : "after"} both arena exits`, async t => {
    const [a, b] = await match();
    const spectator = await enter();
    const wins = observe(t, "fight-pits:champion");
    state.ticks = 149;
    await ticks(1);
    const [npc] = state.monsters;
    assert.ok(npc?.isRegistered());
    const disconnect = () => spectator.player.getSession().getChannel().close();
    if (spectatorFirst) await leave(spectator.player);
    for (const client of [a, b]) {
      move(client, OUT);
      PM.updatePlayerZones(client.player);
    }
    if (!spectatorFirst) disconnect();
    await ticks(3);
    assert.equal(state.phase, "idle");
    assert.equal(state.participants.size, 0);
    assert.equal(state.monsters.size, 0);
    assert.equal(npc.isRegistered(), false);
    assert.equal(wins.length, 0);
    for (const client of [a, b]) move(client, LOBBY);
    await ticks(3);
    assert.equal(state.phase, "countdown");
    assert.ok(state.ticks > 15);
  });
}

for (const slot of [16, 1]) {
  test(`Play and exit leave a replacement 373 at 161:${slot} alone`, async t => {
    const client = await enter();
    const { player } = client;
    const sender = player.getPacketSender();
    const ready = observe(t, "gameframe:ready");
    player.setAttribute("account:onboarded", false);
    PM.emitPlayerLogin({ player, username: client.name, isNewAccount: false });
    await new Promise((resolve) => setImmediate(resolve));
    assert.equal(sender.getSubInterfaceAt(HUD)?.groupId, 373);
    const target = (161 << 16) | slot;
    const mount = sender.mountSubInterface(target, 373, slot === 16 ? 0 : 1);
    await client.connection.dispatch([{ type: "widget_action", widgetId: (378 << 16) | 72, groupId: 378, childId: 72, buttonNum: 1, slot: -1, itemId: -1 }]);
    client.connection.processTurnPackets();
    assert.ok(ready.includes(player));
    assert.equal(sender.getSubInterfaceAt(target), mount);
    move(client, OUT);
    await ticks(1);
    assert.equal(sender.getSubInterfaceAt(target), mount);
    move(client, LOBBY);
    await ticks(1);
    assert.equal(sender.getSubInterfaceAt(target), mount);
  });
}

test("a stop that is called off leaves the round and its prize as they were", async t => {
  const [a, b] = await match();
  const spectator = await enter();
  const entries = observe(t, "fight-pits:entered");
  await kill(b);
  await stopCalledOff(t, a);
  await until(() => isChampion(a.player), "the last one standing wins");
  assert.ok(a.player.getAttribute(TOKKUL_OWED_ATTRIBUTE) > 0);
  for (const { player } of [a, b, spectator]) assert.equal(player.getPacketSender().getSubInterfaceAt(HUD)?.groupId, 373);
  assert.equal(entries.length, 0);
});

test("fighters a stop finds in the arena log in to the lobby", async () => {
  for (const { player } of await stopAndLogIn(...await match())) assert.ok(player.getLocation().equals(new core.Location(...LOBBY)));
});

for (const cancelled of [false, true]) {
  test(`safe death returns to the lobby after ${cancelled ? "save refusal" : "shutdown and relog"}`, async t => {
    let [a, b] = await match();
    await kill(b);
    const entries = observe(t, "fight-pits:entered");
    if (cancelled) {
      await stopCalledOff(t, b);
      assert.ok(b.player.isFinishingDeath());
      assert.ok(b.player.getLocation().getY() <= 5167);
    } else {
      [, b] = await stopAndLogIn(a, b);
    }
    await ticks(8);
    assert.equal(b.player.isFinishingDeath(), false);
    assert.ok(b.player.getHitpoints() > 0);
    assert.ok(b.player.getLocation().equals(new core.Location(...LOBBY)));
    if (cancelled) assert.equal(entries.length, 0);
  });
}

const button = ({ connection }, group, child) => {
  const frame = Buffer.alloc(9, 255);
  frame[0] = ClientPacketId.IF_BUTTON1;
  frame.writeInt32BE((group << 16) | child, 1);
  return connection.dispatch(decodeClientPackets(frame));
};
for (const [name, group, child] of [["All Settings", 116, 32], ["equipment stats", 387, 1], ["items kept on death", 387, 5]]) {
  for (const closed of [false, true]) {
    test(`${name} ${closed ? "opened and closed" : "left open"} in the countdown costs nobody the round`, async () => {
      await enter();
      const client = await enter(), { player } = client;
      await ticks(3);
      assert.equal(state.phase, "countdown");
      const left = state.ticks;
      await button(client, group, child);
      await ticks(1);
      assert.ok(player.getInterfaceId() > 0, "the window is open");
      if (closed) await client.connection.dispatch(decodeClientPackets(Buffer.from([ClientPacketId.IF_CLOSE])));
      player.getMovementQueue().walkStep(1, 0);
      await ticks(left - 1);
      assert.equal(state.phase, "active", "on the tick it was due");
      assert.ok(state.participants.has(player));
    });
  }
}

test("the champion is in the next round without closing the win line", async () => {
  const [a, b] = await match();
  await kill(b);
  await until(() => state.phase === "countdown", "the next countdown");
  assert.ok(a.player.hasBlockingInterface(), "the win line is still up");
  await ticks(state.ticks);
  assert.equal(state.phase, "active");
  for (const { player } of [a, b]) assert.ok(state.participants.has(player));
});

test("a stop that is called off leaves the champion their skull", async t => {
  const [a, b] = await match();
  await kill(b);
  await until(() => isChampion(a.player), "champion");
  await stopCalledOff(t, a);
  assert.ok(isChampion(a.player));
});
