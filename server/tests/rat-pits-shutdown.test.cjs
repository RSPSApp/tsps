// Run after `yarn build`: node --test tests/rat-pits-shutdown.test.cjs
// A server stop during a Rat Pits match: every bet is its owner's again at the next login, exactly once, also when it does
// not fit the inventory. A stop that is called off changes nothing. The real shutdown, SQLite saves, logins and game engine.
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
const { Challenge, Match } = require("../plugins/minigames/RatPits.plugin")._test;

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
const waitingFor = ({ player }) => player.getAttribute(WAITING) ?? [];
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

/** Two fighters with 100 each at stake: one with no free slot and no coins, one with room for only 40 more coins. */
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

test("a stop that is called off leaves the match, the wager screen and the invitation as they were", async (t) => {
  const clients = [];
  for (let i = 0; i < 6; i++) clients.push(await enter(t, i, 100));
  const [a, b, c, d, e, f] = clients.map((client) => client.player);
  const session = fight(clients.slice(0, 2));
  assert.ok(Challenge.challenge(c, d));
  assert.ok(Challenge.acceptInvite(Challenge.pendingFor(d)));
  assert.ok(Challenge.challenge(e, f));
  await stopCalledOff(t);
  // The save the stop made has every stake with its owner.
  for (const { name } of clients) assert.equal(coins(saves().load(name).getInventory()), 100);
  assert.equal(Match.sessionOf(c)?.phase, "betting");
  assert.equal(c.getInterfaceId(), 279);
  assert.equal(Challenge.pendingFor(f)?.challenger, e);
  assert.ok(core.MultiChatboxPrompt.getPending(f));
  assert.equal(session.phase, "fight");
  for (let i = 0; i < 205 && session.phase === "fight"; i++) await engine.run();
  assert.equal(session.phase, "ended");
  const { winner } = session.settlement;
  assert.deepEqual([a, b].map((player) => player.getInventory().getAmount(I.COINS)),
    winner === 0 ? [200, 0] : winner === 1 ? [0, 200] : [100, 100]);
});

test("a stake with no room in the inventory survives a stop and comes back once at the login", async (t) => {
  const { pair } = await fullFighters(t);
  const back = await stopAndLogIn(...pair);
  assert.deepEqual(back.map(carried), [0, MAX]);
  assert.deepEqual(back.map(onFloor), [[100], [60]]);
  assert.deepEqual(back.map(waitingFor), [[], []]);
  await ticks(3);
  assert.deepEqual(back.map(onFloor), [[100], [60]]);
});

test("a second stop after one that was called off neither loses nor repeats the stake", async (t) => {
  const { pair, session } = await fullFighters(t);
  await stopCalledOff(t);
  assert.equal(session.phase, "fight");
  assert.deepEqual(pair.map(onFloor), [[], []]);
  goOn();
  const back = await stopAndLogIn(...pair);
  assert.deepEqual(back.map(carried), [0, MAX]);
  assert.deepEqual(back.map(onFloor), [[100], [60]]);
  assert.deepEqual(back.map(waitingFor), [[], []]);
});
