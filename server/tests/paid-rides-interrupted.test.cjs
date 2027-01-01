// Run after `yarn build`: node --test tests/paid-rides-interrupted.test.cjs
// A charter ship's fare and a Keldagrim minecart's ticket are taken as the trip begins. Whatever takes the passenger out of
// the world on the way (a logout, a lost connection, a server stop), they are at its end when they come back, and a stop
// that is called off leaves them there free to play on. The real shutdown, SQLite saves, logins, packets and game engine.
process.env.DISABLE_PLAYER_BOTS = "1";
process.env.NODE_ENV = "test";
require("./helpers/isolated-plugin-runtime.cjs")("paid-rides-interrupted");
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
const { HitDamage } = require("../dist/game/content/combat/hit/HitDamage");
const { PlayerSave } = require("../dist/game/entity/impl/player/persistence/PlayerSave");
const { HitMask } = require("../dist/game/content/combat/hit/HitMask");
const { MultiChatboxPrompt } = require("../dist/game/model/menu/MultiChatboxPrompt");
const QuestRuntime = require("../plugins/quests/QuestRuntime");
const RAILS = require("../plugins/world/data/keldagrim-minecarts.json");
const { placeCarts } = require("../plugins/world/keldagrimminecarts/Ride.KeldagrimMinecarts");

const COINS = 995, PURSE = 5000;
const OVERLAY = (161 << 16) | 1;
const HUB_CART = 7028, ICE_CART = 7029, WOLF_CART = 7030, TRAPDOOR = 16168, CREW = 1331;
const DEATH_TICKS = 7;
let core, engine, exit, Charter;
let next = 0;

before(async () => {
  await CachePipeline.initialize(path.resolve(__dirname, ".."));
  require("./helpers/without-tutorial-island.cjs")();
  new NpcDefinitionLoader().load();
  core = PM.getCoreApi();
  core.ObjectDefinition.init();
  core.RegionManager.init();
  PM.emitServerStartup({});
  Charter = require("../plugins/world/CharterShips.plugin")._test;
  engine = new GameEngine();
  engine.scheduleNextRun = () => {}; // ticks are driven by hand
});
beforeEach((t) => { exit = t.mock.method(process, "exit", () => {}); });
afterEach(async () => {
  goOn();
  for (const player of [...World.getPlayers()]) if (player) await leave(player);
  await saves().flush();
});

const saves = () => GameConstants.PLAYER_PERSISTENCE;
const ticks = async (n) => { for (let i = 0; i < n; i++) await engine.run(); };
const count = (player, id) => player.getInventory().getAmount(id);
const where = (player) => { const at = player.getLocation(); return [at.getX(), at.getY(), at.getZ()]; };
const quest = (key) => QuestRuntime.getRegisteredQuests().findLast((entry) => entry.key === key);
const obj = (name) => core.CacheDefinitions.getObjId(name);
const varbit = (player, name) => player.getPacketSender().getVarbit(core.CacheDefinitions.getVarbitId(name));

/** The process lives on after a stop here: the world does too. */
function goOn() {
  Server.shuttingDown = false;
  saves().resumeSaves();
}

/** The connection is lost. */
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
  const { player } = connection;
  const client = { name, connection, player, overlay: null };
  // What is over the screen.
  const sender = player.getPacketSender();
  const mount = sender.sendSubInterface.bind(sender), unmount = sender.closeSubInterface.bind(sender);
  sender.sendSubInterface = (uid, ...rest) => { if (uid === OVERLAY) client.overlay = rest[2]?.postScripts?.[0]?.args; return mount(uid, ...rest); };
  sender.closeSubInterface = (uid) => { if (uid === OVERLAY) client.overlay = null; return unmount(uid); };
  return client;
}

const clickLoc = ({ connection }, id, [x, y], clickType = 1) => connection.dispatch([{ type: "object_option", id, x, y, clickType }]);
const answer = ({ connection }) => connection.dispatch([{ type: "dialogue_continue", widgetId: MultiChatboxPrompt.OPTIONS_WIDGET_ID, childIndex: 1 }]);

/** From Port Sarim to Catherby: Charter on the crew, the port on the map. Open the map before selecting a destination. */
async function openCharterMap({ connection, player }) {
  const charters = (npc) => npc.getLocation().getDistance(player.getLocation()) <= 8 && npc.getCurrentDefinition(player)?.getActions()?.includes("Charter");
  const crew = World.getNpcs().search(charters) ?? PM.spawnNpc({ id: CREW, x: 3042, y: 3192, z: 0, wanderRadius: 0 }, "PaidRides");
  const op = crew.getCurrentDefinition(player).getActions().indexOf("Charter") + 1;
  connection.dispatch([{ type: "npc_option", index: crew.getIndex(), clickType: op }]);
  const map = core.CacheDefinitions.getInterfaceId("sailing_menu");
  for (let i = 0; i < 8 && player.getInterfaceId() !== map; i++) await ticks(1);
  assert.equal(player.getInterfaceId(), map, "the map is open");
}

async function selectCatherby({ connection }) {
  const widgetId = core.CacheDefinitions.getComponentId("chartering_menu_side:list_content");
  connection.dispatch([{ type: "widget_action", widgetId, groupId: widgetId >>> 16, childId: widgetId & 0xffff, buttonNum: 1, slot: catherby().index * 2, itemId: -1 }]);
  await ticks(1);
}

async function askFare(client) {
  await openCharterMap(client);
  await selectCatherby(client);
  assert.match(client.player.getDialogueManager().getCurrent()?.getTitle() ?? "", /^Sail to Catherby for 1,000 coins\?$/);
}

const catherby = () => Charter.destinations().find((row) => row.slug === "catherby");
const ticketOf = (key) => obj(RAILS.names.objs[key]);
const track = (route) => RAILS.tracks.find((entry) => entry.route === route);
/** A front cart of Keldagrim's station, from beside it. */
const fromStation = (route, end, last = track(route).closeTick) => ({
  start: [track(route).front[0], track(route).front[1] + 1, 0], ticket: track(route).ticket, end, last,
  set: (client) => clickLoc(client, HUB_CART, track(route).front),
});
const toStation = (cart, tile, start, ticket, clickType = 1) => ({
  start, ticket, end: [...RAILS.arrival.off, 0], last: RAILS.arrival.offTick,
  set: (client) => clickLoc(client, cart, tile, clickType),
});

/** `set` sets off; the trip is over `last` ticks later, at `end`. */
const TRIPS = {
  "a charter ship": {
    start: [3041, 3192, 0], fare: 1000, get end() { const { deck } = catherby(); return [deck.x, deck.y, deck.z]; }, last: 6,
    ready: askFare, set: answer, arrived: "charter-ships:arrived",
  },
  "the cart to Ice Mountain": fromStation("ice", [...track("ice").to, 0]),
  "the cart to White Wolf Mountain": fromStation("wolf", [...track("wolf").to, 0]),
  "the cart to the Grand Exchange": fromStation("ge", [...track("ge").to, 0]),
  "the cart into the closed tunnel": { ...fromStation("tunnel", [1863, 4956, 1]), quest: ["forgettable_tale", 10, 13] },
  "the cart from Ice Mountain": toStation(ICE_CART, [2995, 9836], [2995, 9835, 0], "iceKelda"),
  "the cart from White Wolf Mountain": toStation(WOLF_CART, [2875, 9868], [2876, 9869, 0], "wolfKelda"),
  "the cart below the Grand Exchange": toStation(TRAPDOOR, [3140, 3504], [3141, 3504, 0], null, 2),
};

const underWay = ({ player }) => player.getMovementQueue().isMovementBlocked();
/** What a passenger has paid with: the coins left, and the tickets. */
const purse = (player, trip) => [count(player, COINS), trip.ticket ? count(player, ticketOf(trip.ticket)) : 0];
const paid = (trip) => [PURSE - (trip.fare ?? 0), 0];

async function passenger(trip) {
  const client = connect(`passenger${next++}`, null);
  const { player } = client;
  core.RegionManager.loadMapFiles(trip.start[0], trip.start[1], true);
  player.getSkillManager().setMaxLevels(core.Skill.HITPOINTS, 50, false).setCurrentLevel(core.Skill.HITPOINTS, 50, false);
  player.moveTo(new core.Location(...trip.start));
  player.needsPlacement = false;
  player.getInventory().resetItems();
  player.getEquipment().resetItems();
  quest("giant_dwarf").setStage(player, quest("giant_dwarf").completionValue);
  if (trip.ticket === "keldaWolf" || trip.ticket === "wolfKelda") quest("fishing_contest").setStage(player, quest("fishing_contest").completionValue);
  if (trip.quest) {
    player.setAttribute(`quest.${trip.quest[0]}.boarding`, true);
    quest(trip.quest[0]).setStage(player, trip.quest[1]);
  }
  player.getInventory().adds(COINS, PURSE);
  if (trip.ticket) player.getInventory().adds(ticketOf(trip.ticket), 1);
  client.arrivals = 0;
  await ticks(1);
  PM.emitCustomEvent("account:skip-onboarding", { player }); // the new character's looks and mode
  await trip.ready?.(client);
  return client;
}

/** One passenger for each tick of the trip, the first `last` - 1 ticks on the way and the last having just paid. */
async function everyTick(trip) {
  const passengers = [];
  for (let i = 0; i < trip.last; i++) passengers.push(await passenger(trip));
  for (const [i, client] of passengers.entries()) {
    if (i > 0) await ticks(1);
    trip.set(client);
    client.connection.processTurnPackets();
    for (let step = 0; step < 3 && !underWay(client); step++) await ticks(1); // a walk to the cart
    assert.equal(underWay(client), true, `passenger ${i} has set off`);
    assert.deepEqual(purse(client.player, trip), paid(trip), `passenger ${i} has paid`);
  }
  return passengers;
}

/** Stops the server and starts it again: each passenger logs in from the save the stop made. */
async function stopAndLogIn(passengers) {
  await Server.gracefulShutdown("test");
  assert.equal(exit.mock.callCount(), 1);
  const stored = passengers.map(({ name }) => {
    assert.equal(saves().listSnapshots(name, 1)[0].reason, "shutdown");
    return saves().load(name);
  });
  goOn();
  placeCarts(); // a stop takes what plugins placed out of the world, and the start puts it back
  for (const { player } of passengers) await leave(player);
  const back = passengers.map(({ name }, i) => connect(name, stored[i]));
  for (const { player } of back) player.needsPlacement = false;
  await ticks(3);
  return back;
}

/** A stop whose saves fail: it is called off, and the world goes on. */
async function stopCalledOff(t) {
  t.mock.method(console, "error", () => {});
  const flush = t.mock.method(saves(), "refusedAtShutdown", () => Promise.reject(new Error("write failed")));
  await Server.gracefulShutdown("test");
  flush.mock.restore();
  assert.equal(exit.mock.callCount(), 0);
  assert.equal(Server.isShuttingDown(), false);
}

for (const stage of ["map", "fare"]) {
  test("called-off shutdown retires the unpaid charter " + stage, async (t) => {
    const trip = TRIPS["a charter ship"];
    const client = await passenger({ ...trip, ready: stage === "map" ? openCharterMap : askFare });
    const { player } = client;
    const origin = where(player);
    await stopCalledOff(t);
    if (stage === "map") await selectCatherby(client);
    await answer(client);
    await ticks(7);
    assert.equal(count(player, COINS), PURSE);
    assert.deepEqual(where(player), origin);
    assert.equal(player.getDialogueManager().isAwaitingAnswer(), false);
    await askFare(client);
    await answer(client);
    await ticks(7);
    assert.deepEqual(purse(player, trip), paid(trip));
    assert.deepEqual(where(player), trip.end);
  });
}

test("called-off shutdown leaves another owner's chatbox in place", async (t) => {
  const { player } = await passenger(TRIPS["a charter ship"]);
  const sender = player.getPacketSender(), owner = {};
  const chat = (162 << 16) | 568;
  sender.withChatboxOwner(owner, () => sender.sendChatboxInterface(219));
  const mount = sender.getSubInterfaceAt(chat);
  assert.ok(mount);
  await stopCalledOff(t);
  assert.equal(sender.getChatboxOwner(), owner);
  assert.equal(sender.getSubInterfaceAt(chat), mount);
});

test("called-off shutdown cancels a charter map queued by talk", async (t) => {
  const { player } = await passenger({ ...TRIPS["a charter ship"], ready: null });
  Charter.transcriptOpensMap({ player, startedOn: player.getLocation().clone(),
    definition: { getName: () => "Trader Stan" }, action: "open_interface", target: "Charter ship" });
  assert.ok(Charter.traders.has(player));
  await stopCalledOff(t);
  await ticks(2);
  assert.notEqual(player.getInterfaceId(), core.CacheDefinitions.getInterfaceId("sailing_menu"));
});

/** Counts the arrivals the trip tells others of (the Karamja Diary, league tasks). */
function countArrivals(t, trip, passengers) {
  const emit = PM.emitCustomEvent;
  t.mock.method(PM, "emitCustomEvent", function (name, event) {
    if (trip.arrived && name === trip.arrived) passengers.find(({ player }) => player === event.player).arrivals++;
    return emit.call(this, name, event);
  });
}

/** A tile next to the player that they can walk to. */
function nextTo(player) {
  const [x, y, z] = where(player);
  core.RegionManager.loadMapFiles(x, y, true);
  const [dx, dy] = [[1, 0], [-1, 0], [0, 1], [0, -1]].find(([ox, oy]) => core.RegionManager.canMove(x, y, x + ox, y + oy, z, 1, 1, null));
  return [x + dx, y + dy, z];
}

for (const [name, trip] of Object.entries(TRIPS)) {
  test(`${name}: a server stop on any tick of the way`, async () => {
    for (const [i, { player }] of (await stopAndLogIn(await everyTick(trip))).entries()) {
      assert.deepEqual(where(player), trip.end, `passenger ${i} is there`);
      assert.deepEqual(purse(player, trip), paid(trip), `passenger ${i} has paid once`);
      assert.equal(underWay({ player }), false);
      if (trip.quest) assert.equal(quest(trip.quest[0]).getStage(player), trip.quest[2]);
    }
  });

  test(`${name}: a stop that is called off on any tick of the way`, async (t) => {
    const passengers = await everyTick(trip);
    countArrivals(t, trip, passengers);
    const before = passengers.map(({ player }) => where(player).join() === trip.end.join());
    await stopCalledOff(t);
    const targets = [];
    for (const [i, client] of passengers.entries()) {
      const { player } = client;
      assert.deepEqual(where(player), trip.end, `passenger ${i} is there`);
      assert.equal(underWay(client), false, `passenger ${i} can walk`);
      assert.ok(!client.overlay, `passenger ${i} sees again: ${client.overlay}`);
      assert.deepEqual([varbit(player, "minimap_state"), varbit(player, "busy")], [0, 0]);
      if (trip.quest) assert.ok(player.getDialogueManager().getCurrent(), `passenger ${i} hears the tunnel's first words`);
    }
    if (trip.arrived) assert.deepEqual(passengers.map(({ arrivals }) => arrivals), before.map((there) => (there ? 0 : 1)));
    await ticks(1);
    for (const [i, { player, connection }] of passengers.entries()) {
      targets.push(nextTo(player));
      connection.dispatch([{ type: "move", worldX: targets[i][0], worldY: targets[i][1], modifierFlags: 0, run: false }]);
    }
    await ticks(trip.last + 3);
    for (const [i, { player, arrivals }] of passengers.entries()) {
      assert.deepEqual(where(player), targets[i], `passenger ${i} walked on and was not brought back`);
      assert.deepEqual(purse(player, trip), paid(trip));
      if (trip.arrived) assert.equal(arrivals, before[i] ? 0 : 1, "one arrival");
    }
  });

  for (const how of ["log out", "lose the connection"]) {
    test(`${name}: passengers who ${how} on any tick of the way`, async () => {
      const passengers = await everyTick(trip);
      for (const { connection, player } of passengers) {
        if (how === "log out") connection.dispatch([{ type: "logout" }]);
        else player.getSession().getChannel().close();
      }
      for (let i = 0; i < 5 && passengers.some(({ player }) => player.isRegistered()); i++) await ticks(1);
      for (const [i, { name: login, player: left }] of passengers.entries()) {
        assert.equal(left.isRegistered(), false, `passenger ${i} has left`);
        const { player } = connect(login, saves().load(login));
        player.needsPlacement = false;
        await ticks(1);
        assert.deepEqual(where(player), trip.end, `passenger ${i} is there`);
        assert.deepEqual(purse(player, trip), paid(trip), `passenger ${i} has paid once`);
      }
    });
  }
}

for (const name of ["a charter ship", "the cart to Ice Mountain", "the cart from Ice Mountain"]) {
  test(`${name}: a stop does not carry a dying passenger`, async (t) => {
    const trip = TRIPS[name];
    const client = await passenger(trip);
    countArrivals(t, trip, [client]);
    trip.set(client);
    client.connection.processTurnPackets();
    for (let step = 0; step < 3 && !underWay(client); step++) await ticks(1);
    assert.equal(underWay(client), true);
    await ticks(1);
    client.player.getCombat().getHitQueue().addPendingDamage([new HitDamage(99, HitMask.RED)]);
    for (let i = 0; i < 2 && !client.player.isDyingReturn(); i++) await ticks(1);
    assert.equal(client.player.isDyingReturn(), true);
    await stopCalledOff(t);
    assert.equal(client.player.isDyingReturn(), false, "the stop ends the death");
    assert.notDeepEqual(where(client.player), trip.end);
    await ticks(DEATH_TICKS + 2);
    assert.equal(client.player.isDyingReturn(), false);
    assert.notDeepEqual(where(client.player), trip.end);
    assert.equal(underWay(client), false, "free after the respawn");
    assert.equal(client.arrivals, 0);
    assert.ok(!client.overlay);
  });
}

/** Riders killed on each tick of the ride, all still dying: each with the tile they fell on. */
async function dyingOnEveryTick(trip, carried = []) {
  const passengers = [];
  for (let i = 0; i < trip.last; i++) passengers.push(await passenger(trip));
  for (const { player } of passengers) for (const id of carried) player.getInventory().adds(id, 1);
  // Those who ride longest set off first, so all fall on the same tick.
  for (const [i, client] of passengers.entries()) {
    if (i > 0) await ticks(1);
    trip.set(client);
    client.connection.processTurnPackets();
    for (let step = 0; step < 3 && !underWay(client); step++) await ticks(1); // a walk to the cart
    assert.equal(underWay(client), true, `rider ${i} has set off`);
  }
  for (const { player } of passengers) player.getCombat().getHitQueue().addPendingDamage([new HitDamage(99, HitMask.RED)]);
  for (let i = 0; i < 2 && passengers.some(({ player }) => !player.isDyingReturn()); i++) await ticks(1);
  await ticks(2);
  for (const client of passengers) {
    assert.equal(client.player.isDyingReturn(), true);
    client.fell = where(client.player);
  }
  return passengers;
}

const hasAWayOff = ([x, y, z]) => {
  core.RegionManager.loadMapFiles(x, y, true);
  return [[1, 0], [-1, 0], [0, 1], [0, -1]].some(([dx, dy]) => core.RegionManager.canMove(x, y, x + dx, y + dy, z, 1, 1, null));
};

const onTheRails = (() => {
  const rails = RAILS.tracks.flatMap((entry) => [entry.front, ...entry.steps.map((step) => step[1])])
    .concat([RAILS.arrival.land], RAILS.arrival.steps.map((step) => step[1]));
  const tiles = new Set(rails.map((at) => [...at, 0].join()));
  return (at) => tiles.has(at.join());
})();
/** The tile beside the station's rails: where the rider boarded, or where the ride in lets off. */
const besideRails = (trip) => (trip.end.join() === [...RAILS.arrival.off, 0].join() ? trip.end : trip.start);

for (const [name, trip] of Object.entries(TRIPS).filter(([, { fare }]) => !fare)) {
  test(`${name}: an autosave on any tick of the way has a rider on the rails beside them, and the ride goes on`, async () => {
    const riders = await everyTick(trip);
    const at = riders.map(({ player }) => where(player));
    assert.ok(at.filter(onTheRails).length >= 5, "most are on the rails");
    World.savePlayers("autosave");
    await saves().flush();
    const stored = riders.map(({ name: login }) => saves().load(login));
    assert.deepEqual(riders.map(({ player }) => where(player)), at, "nobody is moved");
    await ticks(trip.last);
    for (const [i, { player }] of riders.entries()) {
      assert.deepEqual([where(player), ...purse(player, trip)], [trip.end, ...paid(trip)], `rider ${i} arrives, paid once`);
      assert.equal(underWay({ player }), false);
      await leave(player);
    }
    // A crash after that autosave: they log in from it.
    for (const [i, { name: login }] of riders.entries()) {
      const { player } = connect(login, stored[i]);
      player.needsPlacement = false;
      await ticks(1);
      assert.deepEqual(where(player), onTheRails(at[i]) ? besideRails(trip) : at[i], `rider ${i}, saved at ${at[i]}`);
      assert.equal(hasAWayOff(where(player)), true, `rider ${i} can walk off`);
    }
  });
}

for (const name of ["the cart to the Grand Exchange", "the cart to White Wolf Mountain", "the cart from Ice Mountain", "the cart below the Grand Exchange"]) {
  test(`${name}: a rider dying on the rails as the server stops has died, and comes back at the respawn`, async () => {
    const trip = TRIPS[name];
    const riders = await dyingOnEveryTick(trip);
    const onRails = riders.map(({ fell }) => onTheRails(fell));
    assert.ok(onRails.filter(Boolean).length >= 5, "most fell on the rails");
    const back = await stopAndLogIn(riders);
    for (const [i, { player }] of back.entries()) {
      assert.deepEqual(where(player), [3222, 3218, 0], `rider ${i}, fallen at ${riders[i].fell}`);
      assert.equal(hasAWayOff(where(player)), true, `rider ${i} can walk off`);
      assert.equal(player.getHitpoints() > 0, true);
      assert.deepEqual(purse(player, trip), paid(trip), "the ticket is gone");
    }
  });
}

test("a stop that is called off ends a rider's death as it would have ended: the place, the items and the respawn", async (t) => {
  const outcome = async (calledOff) => {
    const rider = (await dyingOnEveryTick(TRIPS["the cart to the Grand Exchange"], [1277, 1291, 1321, 1337, 1173]))
      .find(({ fell }) => !hasAWayOff(fell));
    assert.ok(rider, "somebody fell on a tile with no way off");
    const { player } = rider;
    PM.emitCustomEvent("gravestones:met-death", { player }); // a first death goes to a Death's Office of their own
    const deaths = [];
    const emit = PM.emitCustomEvent;
    const heard = t.mock.method(PM, "emitCustomEvent", function (name, event) {
      if (event?.player === player && ["player:death-bones", "player:died", "player:respawned"].includes(name)) deaths.push([name, where(player).join()]);
      return emit.call(this, name, event);
    });
    if (calledOff) await stopCalledOff(t);
    if (!calledOff) assert.deepEqual(where(player), rider.fell);
    await ticks(DEATH_TICKS + 2);
    heard.mock.restore();
    const grave = player.getAttribute("gravestones:grave");
    // Dying again elsewhere, a save has them where they are.
    player.moveTo(new core.Location(3222, 3218, 0));
    player.getCombat().getHitQueue().addPendingDamage([new HitDamage(99, HitMask.RED)]);
    for (let i = 0; i < 2 && !player.isDyingReturn(); i++) await ticks(1);
    const position = PlayerSave.fromPlayer(player).getPosition();
    for (const other of [...World.getPlayers()]) if (other) await leave(other);
    return { deaths, fell: rider.fell, diedAt: [grave.deathCoord.x, grave.deathCoord.y, grave.deathCoord.z], lost: grave.items.map(({ id }) => id).sort(), items: player.getInventory().getValidItems().map((item) => [item.getId(), item.getAmount()]), saved: [position.getX(), position.getY()] };
  };
  const undisturbed = await outcome(false);
  assert.deepEqual(undisturbed.deaths.map(([name]) => name), ["player:death-bones", "player:died", "player:respawned"]);
  assert.deepEqual(undisturbed.diedAt, undisturbed.fell, "the grave is for that tile");
  assert.deepEqual(undisturbed.saved, [3222, 3218]);
  assert.deepEqual(await outcome(true), undisturbed);
});

test("a second Yes, on the same tick or after a stop that is called off, neither pays nor sails again", async (t) => {
  const trip = TRIPS["a charter ship"];
  const client = await passenger(trip);
  answer(client);
  answer(client);
  client.connection.processTurnPackets();
  assert.deepEqual(purse(client.player, trip), paid(trip));
  await stopCalledOff(t);
  answer(client);
  await ticks(trip.last);
  assert.deepEqual([where(client.player), ...purse(client.player, trip)], [trip.end, ...paid(trip)]);
});

test("a rider whom something else moved on the way is still the cart's: a stop has them at the end of the ride", async (t) => {
  const trip = TRIPS["the cart to Ice Mountain"];
  const client = await passenger(trip);
  trip.set(client);
  client.connection.processTurnPackets();
  await ticks(2);
  client.player.moveTo(new core.Location(3222, 3218, 0));
  await stopCalledOff(t);
  await ticks(trip.last);
  assert.deepEqual([where(client.player), ...purse(client.player, trip)], [trip.end, ...paid(trip)]);
  assert.equal(underWay(client), false);
});

test("a ship's passenger whom something else moved on the way is not carried by the stop", async (t) => {
  const trip = TRIPS["a charter ship"];
  const client = await passenger(trip);
  answer(client);
  client.connection.processTurnPackets();
  await ticks(1);
  client.player.moveTo(new core.Location(3222, 3218, 0));
  await stopCalledOff(t);
  await ticks(trip.last);
  assert.deepEqual(where(client.player), [3222, 3218, 0]);
  assert.equal(underWay(client), false);
});

const carpet = { start: [3311, 3108, 0], end: [3181, 3045, 0], fare: 200 };

async function carpetRider(t) {
  const client = await passenger(carpet);
  const { player, connection } = client;
  const merchant = PM.spawnNpc({ id: 17, x: 3311, y: 3109, z: 0, wanderRadius: 0 }, "PaidRides");
  t.after(() => {
    PM.removeNpc(merchant);
    assert.ok(!World.getNpcs().search(npc => npc === merchant));
    assert.ok(!World.getAddNPCQueue().includes(merchant));
  });
  connection.dispatch([{ type: "npc_option", index: merchant.getIndex(), clickType: 3 }]);
  for (let i = 0; i < 8 && !MultiChatboxPrompt.getPending(player); i++) await ticks(1);
  assert.equal(MultiChatboxPrompt.getPending(player)?.options[0], "Bedabin camp");
  answer(client);
  connection.processTurnPackets();
  assert.deepEqual(purse(player, carpet), paid(carpet));
  await ticks(15);
  assert.ok(player.getRenderAnimations());
  return client;
}

for (const exitPath of ["logout", "connection loss in combat", "called-off stop"]) {
  test(`magic carpet lands before restoring the screen on ${exitPath}`, async t => {
    const { player, connection, name } = await carpetRider(t);
    const sender = player.getPacketSender(), send = sender.sendVarbit.bind(sender), restored = [];
    t.mock.method(sender, "sendVarbit", (id, value, ...rest) => {
      if (id === 1773 && value === 0) restored.push(where(player));
      return send(id, value, ...rest);
    });
    if (exitPath === "called-off stop") await stopCalledOff(t);
    else if (exitPath === "logout") {
      connection.dispatch([{ type: "logout" }]);
      await ticks(4);
      assert.equal(player.isRegistered(), false);
      const back = connect(name, saves().load(name));
      await ticks(1);
      assert.deepEqual(where(back.player), carpet.end);
      assert.deepEqual(purse(back.player, carpet), paid(carpet));
    } else {
      player.getCombat().markHeldHit(null);
      player.getSession().getChannel().close();
      await ticks(1);
      assert.equal(player.isRegistered(), true);
    }
    assert.deepEqual(restored, [carpet.end]);
    assert.equal(player.getAttribute("magic-carpets:ride"), null);
    assert.equal(underWay({ player }), false);
    assert.deepEqual(purse(player, carpet), paid(carpet));
    if (exitPath === "called-off stop") {
      await ticks(1); // Flush the landing placement before the next walk packet.
      const target = nextTo(player);
      connection.dispatch([{ type: "move", worldX: target[0], worldY: target[1], modifierFlags: 0, run: false }]);
      await ticks(80);
      assert.deepEqual(where(player), target);
    }
  });
}
