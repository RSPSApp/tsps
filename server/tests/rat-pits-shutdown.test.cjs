// Run after `yarn build`: node --test tests/rat-pits-shutdown.test.cjs
// A server stop during a Rat Pits match: every bet is its owner's again, exactly once, whether the stop completes or is
// called off, also when the refund does not fit the inventory. The real shutdown, SQLite saves, logins and game engine.
process.env.DISABLE_PLAYER_BOTS = "1";
process.env.NODE_ENV = "test";
require("./helpers/isolated-plugin-runtime.cjs")("rat-pits-shutdown");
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
const { Challenge, Match, Rewards } = require("../plugins/minigames/RatPits.plugin")._test;

const MAX = 2147483647;
const WAITING = "inventory:window-items";
let core, engine, exit, I;
let next = 0;

before(async () => {
  await CachePipeline.initialize(path.resolve(__dirname, ".."));
  require("./helpers/without-tutorial-island.cjs")();
  new NpcDefinitionLoader().load();
  core = PM.getCoreApi();
  I = core.ItemIdentifiers;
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
  for (const player of [...World.getPlayers()]) if (player) {
    clearFloor(player.getUsername());
    await leave(player);
  }
  await saves().flush();
});

const saves = () => GameConstants.PLAYER_PERSISTENCE;
const ticks = async (n) => { for (let i = 0; i < n; i++) await engine.run(); };
const coins = (items) => items.filter((item) => item?.getId() === I.COINS).reduce((sum, item) => sum + item.getAmount(), 0);
const carried = ({ player }) => player.getInventory().getAmount(I.COINS);
const piles = (name) => World.getItems().filter((item) => item.getOwner() === name && !item.isPendingRemoval());
const onFloor = ({ name }) => piles(name).filter((item) => item.getItem().getId() === I.COINS).map((item) => item.getItem().getAmount());
const waiting = (rows) => (rows ?? []).map(({ id, amount }) => [id, amount]);
const waitingFor = ({ player }) => waiting(player.getAttribute(WAITING));
const clearFloor = (name) => piles(name).forEach((item) => core.ItemOnGroundManager.deregister(item));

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

/** A player in the Ardougne pit with a kitten and `amount` coins. */
async function enter(t, index, amount) {
  const client = connect(`ratstop${next++}`, null);
  const { player } = client;
  PM.emitCustomEvent("account:skip-onboarding", { player });
  core.RegionManager.loadMapFiles(2650, 9640, true);
  player.moveTo(new core.Location(2650 + index, 9640, 0));
  player.needsPlacement = false;
  await new Promise((resolve) => setImmediate(resolve));
  player.getPacketSender().sendInterfaceRemoval();
  player.getInventory().resetItems();
  player.getEquipment().resetItems();
  player.getInventory().adds(I.COINS, amount);
  await ticks(2);
  QuestRuntime.questNamed("Ratcatchers").setStage(player, 7);
  const cat = core.NPC.create(5591, player.getLocation().clone());
  cat.setPet(true);
  cat.setOwner(player);
  World.getNpcs().add(cat);
  player.setAttribute("pets:current", cat);
  t.after(() => World.getNpcs().remove(cat));
  return client;
}

function fight([a, b]) {
  assert.ok(Challenge.challenge(a.player, b.player));
  assert.ok(Challenge.acceptInvite(Challenge.pendingFor(b.player)));
  const session = Match.sessionOf(a.player);
  assert.ok(Match.startFight(session));
  return session;
}

/** Two fighters who are owed 100 each: one with no free slot and no coins, one with room for only 40 more coins. */
async function fullFighters(t) {
  const pair = [await enter(t, 0, 100), await enter(t, 1, 100)];
  const session = fight(pair);
  assert.deepEqual(pair.map(carried), [0, 0]);
  const [full, capped] = pair.map(({ player }) => player.getInventory());
  while (full.getFreeSlots() > 0) full.adds(I.BRONZE_DAGGER, 1);
  capped.adds(I.COINS, MAX - 40);
  return { pair, session };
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

/** The stop is called off once everything is saved. */
async function stopCalledOff(t) {
  const reasons = [];
  const log = t.mock.method(console, "error", () => {});
  await Server.gracefulShutdown("test", "exit", {
    afterPersist() { throw new Error("resume Rat Pits"); },
    onCancelled(reason) { reasons.push(reason); },
  });
  log.mock.restore();
  assert.deepEqual(reasons, ["resume Rat Pits"]);
  assert.equal(exit.mock.callCount(), 0);
}

test("Rat Pits custody: a cancelled shutdown retires invites and refunds both stakes once", async (t) => {
  const clients = [];
  for (let i = 0; i < 4; i++) clients.push(await enter(t, i, 100));
  const [a, b, c, d] = clients.map(client => client.player);
  assert.ok(Challenge.challenge(a, b));
  assert.ok(Challenge.pendingFor(b));
  assert.ok(Challenge.challenge(c, d));
  assert.ok(Challenge.acceptInvite(Challenge.pendingFor(d)));
  const session = Match.sessionOf(c);
  assert.ok(Match.startFight(session));
  assert.equal(carried(clients[2]), 0);
  await stopCalledOff(t);
  assert.ok(!Challenge.pendingFor(b));
  assert.equal(core.MultiChatboxPrompt.getPending(b), null);
  assert.equal(session.task, null);
  await ticks(2);
  for (const client of clients) {
    assert.equal(Match.sessionOf(client.player), null);
    assert.equal(Rewards._test.boards.has(client.player), false);
    assert.equal(carried(client), 100);
    assert.deepEqual(onFloor(client), []);
    assert.equal(coins(saves().load(client.name).getInventory()), 100);
  }
  // A fresh fight after the cancellation, this time through shutdown and login.
  assert.ok(Challenge.challenge(c, d));
  assert.ok(Challenge.acceptInvite(Challenge.pendingFor(d)));
  assert.ok(Match.startFight(Match.sessionOf(c)));
  const back = await stopAndLogIn(...clients);
  assert.deepEqual(back.map(client => carried(client)), [100, 100, 100, 100]);
});

test("Rat Pits custody: a refund with no room survives a completed stop and comes back once at the login", async (t) => {
  const { pair } = await fullFighters(t);
  const back = await stopAndLogIn(...pair);
  assert.deepEqual(back.map(carried), [0, MAX]);
  assert.deepEqual(back.map(onFloor), [[100], [60]]);
  assert.deepEqual(back.map(waitingFor), [[], []]);
  await ticks(3);
  assert.deepEqual(back.map(onFloor), [[100], [60]]);
});

test("Rat Pits custody: a refund with no room comes back once when the stop is called off", async (t) => {
  const { pair, session } = await fullFighters(t);
  await stopCalledOff(t);
  assert.equal(session.phase, "ended");
  // Beside the inventory, live and in the save the stop made, and not on a floor that would go with the server.
  assert.deepEqual(pair.map(onFloor), [[], []]);
  assert.deepEqual(pair.map(waitingFor), [[[I.COINS, 100]], [[I.COINS, 60]]]);
  const saved = pair.map(({ name }) => saves().load(name));
  assert.deepEqual(saved.map((save) => coins(save.getInventory())), [0, MAX]);
  assert.deepEqual(saved.map((save) => waiting(save.attributes[WAITING])), [[[I.COINS, 100]], [[I.COINS, 60]]]);
  await ticks(1);
  assert.deepEqual(pair.map(onFloor), [[100], [60]]);
  await ticks(3);
  assert.deepEqual(pair.map(carried), [0, MAX]);
  assert.deepEqual(pair.map(onFloor), [[100], [60]]);
  assert.deepEqual(pair.map(waitingFor), [[], []]);
});

test("Rat Pits custody: a second stop before the next tick neither loses nor repeats the refund", async (t) => {
  const { pair } = await fullFighters(t);
  await stopCalledOff(t);
  goOn();
  const back = await stopAndLogIn(...pair);
  assert.deepEqual(back.map(carried), [0, MAX]);
  assert.deepEqual(back.map(onFloor), [[100], [60]]);
  assert.deepEqual(back.map(waitingFor), [[], []]);
});
