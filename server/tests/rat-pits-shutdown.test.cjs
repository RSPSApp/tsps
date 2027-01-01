// Run after `yarn build`: node --test tests/rat-pits-shutdown.test.cjs
// A server stop during a Rat Pits match: every bet is its owner's again at the next login, exactly once, also when it does
// not fit the inventory. A stop that is called off changes nothing. A death under way at the stop still forfeits the match. The real shutdown, SQLite saves, logins and game engine.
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
const { PlayerSave } = require("../dist/game/entity/impl/player/persistence/PlayerSave");
const { NpcDefinitionLoader } = require("../dist/game/definition/loader/impl/NpcDefinitionLoader");
const QuestRuntime = require("../plugins/quests/QuestRuntime");
const { Challenge, Match } = require("../plugins/minigames/RatPits.plugin")._test;
const Combat = require("../plugins/minigames/ratpits/Combat.RatPits");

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

const fill = ({ player }) => { while (player.getInventory().getFreeSlots() > 0) player.getInventory().adds(I.BRONZE_DAGGER, 1); };

/** A fight with 100 each at stake, in which the players of `deaths` have just been killed; `full`: the second has no free slot. */
async function dyingFighters(t, { full, deaths = [0] }) {
  const pair = [await enter(t, 0, 100), await enter(t, 1, 100)];
  const session = fight(pair);
  if (full) fill(pair[1]);
  for (const i of deaths) {
    pair[i].player.setHitpoints(0);
    pair[i].player.appendDeath();
  }
  await ticks(2);
  assert.equal(session.phase, "fight", "the death has not ended the match yet");
  return { pair, session };
}

const rowCoins = (rows) => (rows ?? []).filter((row) => row?.id === I.COINS).reduce((sum, { amount }) => sum + amount, 0);
/** The coins a save holds: carried, waiting for the login and in the grave. */
const savedCoins = ({ attributes, ...save }) => coins(save.getInventory ? save.getInventory() : save.inventory)
  + rowCoins(attributes?.[WAITING]) + rowCoins(attributes?.["gravestones:grave"]?.items);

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

test("a death under way at a stop forfeits the match, and the winner has the pot once, with a full pack too", async (t) => {
  for (const full of [true, false]) {
    const { pair, session } = await dyingFighters(t, { full });
    const back = await stopAndLogIn(...pair);
    assert.equal(session.settlement.winner, 1);
    assert.deepEqual(back.map(carried), [0, full ? 0 : 200]);
    assert.deepEqual(back.map(onFloor), [[], full ? [200] : []]);
    assert.deepEqual(back.map(waitingFor), [[], []]);
    exit.mock.resetCalls();
  }
});

test("when that stop is called off, the winner has the pot at once and not again at the next login", async (t) => {
  for (const full of [true, false]) {
    const { pair, session } = await dyingFighters(t, { full });
    await stopCalledOff(t);
    assert.equal(session.settlement.winner, 1);
    const stored = saves().load(pair[1].name);
    assert.equal(coins(stored.getInventory()), full ? 0 : 200);
    await ticks(2);
    assert.deepEqual(pair.map(carried), [0, full ? 0 : 200]);
    assert.deepEqual(pair.map(onFloor), [[], full ? [200] : []]);
    assert.deepEqual(pair.map(waitingFor), [[], []]);
    clearFloor(pair[1].name); // picked up, say
    const back = await stopAndLogIn(...pair);
    assert.deepEqual(back.map(carried), [0, full ? 0 : 200]);
    assert.deepEqual(back.map(onFloor), [[], []]);
    exit.mock.resetCalls();
  }
});

test("without a stop the same death pays the winner at once, what does not fit on the floor", async (t) => {
  for (const full of [true, false]) {
    const { pair, session } = await dyingFighters(t, { full });
    for (let i = 0; i < 10 && session.phase === "fight"; i++) await ticks(1);
    assert.equal(session.settlement.winner, 1);
    assert.deepEqual(pair.map(carried), [0, full ? 0 : 200]);
    assert.deepEqual(pair.map(onFloor), [[], full ? [200] : []]);
    assert.deepEqual(pair.map(waitingFor), [[], []]);
  }
});

test("both players dying at once: the first to go forfeits, and no coin is lost or doubled", async (t) => {
  for (const full of [true, false]) for (const calledOff of [false, true]) {
    const { pair, session } = await dyingFighters(t, { full, deaths: [0, 1] });
    if (calledOff) await stopCalledOff(t);
    else await Server.gracefulShutdown("test");
    assert.ok([0, 1].includes(session.settlement.winner));
    const stored = pair.map(({ name }) => savedCoins(saves().load(name)));
    assert.equal(stored[session.settlement.winner], 200, `full ${full}, called off ${calledOff}`);
    assert.equal(stored[1 - session.settlement.winner], 0);
    goOn();
    if (calledOff) {
      await ticks(2);
      const now = pair.map((client) => savedCoins(PlayerSave.fromPlayer(client.player)) + onFloor(client).reduce((a, b) => a + b, 0));
      assert.deepEqual(now, stored, "as they play on");
    }
    exit.mock.resetCalls();
  }
});

for (const [ending, wait, end] of [
  ["a lost connection", 1, ({ pair }) => pair[0].player.getSession().getChannel().close()],
  ["a logout", 1, ({ pair }) => pair[0].player.requestLogout()],
  ["a cat that is gone", 1, ({ pair }) => pair[0].player.setAttribute("pets:current", null)],
  ["the last rat", Combat.CAT_ATTACK_INTERVAL, ({ session }) => {
    Combat.setRandomSource(() => 0); // every blow lands
    session.fight.cats[1].kills = session.pit.targetKills - 1;
    session.fight.cats[1].target.hp = 1;
  }],
]) test(`${ending} on the tick the stop begins: a winner with a full pack keeps the pot`, async (t) => {
  t.after(() => Combat.setRandomSource(null));
  const pair = [await enter(t, 0, 100), await enter(t, 1, 100)];
  let stopping;
  // Submitted before the match, so the stop begins earlier in the tick than the match's own turn.
  core.TaskManager.submit(new core.CountdownTask({}, wait, () => { stopping = Server.gracefulShutdown("test"); }));
  const session = fight(pair);
  fill(pair[1]);
  await ticks(wait - 1);
  assert.equal(session.phase, "fight");
  end({ pair, session });
  await ticks(1);
  await stopping;
  assert.equal(exit.mock.callCount(), 1);
  assert.equal(session.settlement?.winner, 1);
  assert.equal(savedCoins(saves().load(pair[1].name)), 200);
});
