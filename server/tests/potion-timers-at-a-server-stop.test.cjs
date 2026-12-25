// Run after `yarn build`: node --test tests/potion-timers-at-a-server-stop.test.cjs
// A timed potion effect waits while its drinker is offline, whatever took them there: the time left when the save was made
// is the time left at the next login, after a server stop (which logs nobody out) and a crash as after a logout, and a stop
// that is called off changes nothing. The real shutdown, SQLite saves, logins, sips and game engine, on a clock of its own.
process.env.DISABLE_PLAYER_BOTS = "1";
process.env.NODE_ENV = "test";
require("./helpers/isolated-plugin-runtime.cjs")("potion-timers-at-a-server-stop");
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
const { ItemIdentifiers: Items } = require("../dist/util/ItemIdentifiers");

const TICK = 600, DOWNTIME = 10 * 60 * 1000;
let core, engine, exit;
let next = 0;
let now = Date.now();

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
  exit = t.mock.method(process, "exit", () => {});
  t.mock.method(Date, "now", () => now);
});
afterEach(async () => {
  goOn();
  for (const player of [...World.getPlayers()]) if (player) await leave(player);
  await saves().flush();
});

const saves = () => GameConstants.PLAYER_PERSISTENCE;
const ticks = async (n) => { for (let i = 0; i < n; i++) { now += TICK; await engine.run(); } };

/** The process lives on after a stop here: the world does too. */
function goOn() {
  Server.shuttingDown = false;
  saves().resumeSaves();
}

/** The connection is lost. */
async function leave(player) {
  player.getSession().getChannel().close();
  for (let i = 0; i < 200 && player.isRegistered(); i++) { player.getCombat().reset(); await ticks(1); }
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
  const client = { name, connection, player, said: [] };
  const sender = player.getPacketSender(), send = sender.sendMessage.bind(sender);
  sender.sendMessage = (text) => { client.said.push(text); return send(text); };
  return client;
}

/**
 * The effects that go on wherever their drinker is (an overload and Prayer enhance end outside the raid), by the potion
 * that starts them, with how long each lasts (Wiki) and the line that ends it.
 */
const POTIONS = {
  stamina: { sip: Items.STAMINA_POTION_4_, lasts: 200, ends: /stamina enhancement has expired/ },
  divine: { sip: Items.DIVINE_SUPER_COMBAT_POTION_4_, lasts: 500, ends: /effects of the divine potion have worn off/ },
  menaphite: { sip: Items.MENAPHITE_REMEDY_4_, lasts: 500 },
  prayerRegeneration: { sip: Items.PRAYER_REGENERATION_POTION_4_, lasts: 792, ends: /Prayer Regeneration potion have worn off/ },
};
const STATES = {
  stamina: "potions:stamina:end", divine: "potions:divine:state",
  menaphite: "potions:menaphite:state", prayerRegeneration: "potions:prayer-regen:state",
};

/** An effect's saved state with every time in it as what is left of it, null once it is over. */
function left(player, effect) {
  const relative = (value, key) => {
    if (Array.isArray(value)) return value.map((entry) => relative(entry));
    if (value && typeof value === "object") return Object.fromEntries(Object.entries(value).map(([name, entry]) => [name, relative(entry, name)]));
    return key === undefined || /^(endsAt|next\w*At)$/.test(key) ? (Number.isFinite(value) && value > 1e9 ? value - now : value) : value;
  };
  return relative(player.getAttribute(STATES[effect]) ?? null);
}

/** One who has just drunk `effect`'s potion. */
async function drinker(effect) {
  const client = connect(`drinker${next++}`, null);
  const { player, connection } = client;
  client.effect = effect;
  for (const skill of [core.Skill.HITPOINTS, core.Skill.ATTACK, core.Skill.STRENGTH, core.Skill.DEFENCE, core.Skill.PRAYER])
    player.getSkillManager().setMaxLevels(skill, 99, false).setCurrentLevel(skill, 99, false);
  player.needsPlacement = false;
  player.getInventory().resetItems();
  await ticks(1);
  PM.emitCustomEvent("account:skip-onboarding", { player }); // the new character's looks and mode
  sip(client, POTIONS[effect].sip);
  assert.ok(left(player, effect), `${effect} runs`);
  return client;
}

function sip({ player, connection }, itemId) {
  player.getInventory().adds(itemId, 1);
  connection.dispatch([{ type: "inventory_action", slot: player.getInventory().getSlotForItemId(itemId), itemId, widgetId: 3214, option: "Drink" }]);
  connection.processTurnPackets();
}

const drinkers = async () => {
  const clients = [];
  for (const effect of Object.keys(POTIONS)) clients.push(await drinker(effect));
  return clients;
};
const allLeft = (clients) => clients.map(({ player, effect }) => [effect, left(player, effect)]);

/** Takes everyone out of the world, without what that saves, and logs them in from `stored` after the downtime. */
async function comeBack(clients, stored) {
  for (const { player } of clients) await leave(player);
  now += DOWNTIME;
  return clients.map(({ name, effect }, i) => {
    const client = connect(name, stored[i]);
    client.player.needsPlacement = false;
    return Object.assign(client, { effect });
  });
}

const stored = (clients, reason) => clients.map(({ name }) => {
  assert.equal(saves().listSnapshots(name, 1)[0].reason, reason);
  return saves().load(name);
});

/** Stops the server and starts it again ten minutes later. */
async function stopAndLogIn(clients) {
  await Server.gracefulShutdown("test");
  assert.equal(exit.mock.callCount(), 1);
  exit.mock.resetCalls();
  const kept = stored(clients, "shutdown");
  goOn();
  return comeBack(clients, kept);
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

/** Plays on until every effect is over: the ticks each took. */
async function untilOver(clients) {
  const took = {};
  for (let tick = 1; tick <= 900 && Object.keys(took).length < clients.length; tick++) {
    await ticks(1);
    for (const { player, effect } of clients) if (!(effect in took) && left(player, effect) === null) took[effect] = tick;
  }
  return took;
}

test("a server stop: each effect has the time left that it had, and lasts that long", async () => {
  const clients = await drinkers();
  await ticks(40);
  const before = allLeft(clients);
  const back = await stopAndLogIn(clients);
  assert.deepEqual(allLeft(back), before);
  // Each drank one tick after the one before: the first has 43 ticks behind them, the last 40.
  const took = await untilOver(back);
  for (const [i, { effect, said }] of back.entries()) {
    const online = clients.length - i + 39 + took[effect];
    assert.ok(Math.abs(online - POTIONS[effect].lasts) <= 1, `${effect} lasted ${online} ticks online`);
    if (POTIONS[effect].ends) assert.equal(said.filter((line) => POTIONS[effect].ends.test(line)).length, 1, `${effect} tells it is over once`);
  }
});

test("two stops in a row, the second before the first tick after the login", async () => {
  const clients = await drinkers();
  await ticks(40);
  const before = allLeft(clients);
  const once = await stopAndLogIn(clients);
  const twice = await stopAndLogIn(once);
  assert.deepEqual(allLeft(twice), before);
  await ticks(20);
  const later = allLeft(twice);
  assert.deepEqual(allLeft(await stopAndLogIn(twice)), later);
});

test("a stop that is called off changes no effect, nor what a logout, another stop or a crash keeps after it", async (t) => {
  const clients = await drinkers();
  await ticks(40);
  const before = allLeft(clients);
  const live = clients.map(({ player }) => player.getAttribute("potions:paused-at") ?? null);
  await stopCalledOff(t);
  assert.deepEqual(allLeft(clients), before);
  assert.deepEqual(clients.map(({ player }) => player.getAttribute("potions:paused-at") ?? null), live);
  await ticks(10);
  const later = allLeft(clients);
  assert.deepEqual(allLeft(await stopAndLogIn(clients)), later);
});

test("a logout and a crash after a stop that was called off", async (t) => {
  const clients = await drinkers();
  await stopCalledOff(t);
  await ticks(10);
  const before = allLeft(clients);
  World.savePlayers("autosave");
  await saves().flush();
  const autosaved = stored(clients, "autosave");
  await ticks(5); // lost in the crash
  const crashed = await comeBack(clients, autosaved);
  assert.deepEqual(allLeft(crashed), before, "the time left at the last save");
  await ticks(10);
  for (const { connection } of crashed) connection.dispatch([{ type: "logout" }]);
  const onLogout = allLeft(crashed);
  for (let i = 0; i < 5 && crashed.some(({ player }) => player.isRegistered()); i++) await ticks(1);
  await saves().flush();
  const out = allLeft(await comeBack(crashed, stored(crashed, "logout")));
  const ends = (rows) => rows.map(([, state]) => (typeof state === "number" ? state : state.endsAt));
  for (const [i, end] of ends(out).entries()) assert.ok(ends(onLogout)[i] - end >= 0 && ends(onLogout)[i] - end <= TICK, `${out[i][0]} waited`);
});

test("an effect whose time is up as the server stops is over at the login, told once", async () => {
  const client = await drinker("stamina");
  await ticks(POTIONS.stamina.lasts - 1);
  now += TICK; // the tick that would end it never comes
  assert.equal(left(client.player, "stamina"), 0);
  const [back] = await stopAndLogIn([client]);
  await ticks(2);
  assert.equal(left(back.player, "stamina"), null);
  assert.equal(back.said.filter((line) => POTIONS.stamina.ends.test(line)).length, 1);
});

test("a boosted level drops on the same tick after a stop as after a logout, in 15-second segments", async () => {
  // Ticks into the cycle, and what the login has left of it: whole segments of 25 ticks (Wiki, Temporary skill boost).
  // Preserve's longer cycle takes it out of step with the restore timer, which a login without a saved segment goes by.
  for (const [into, left, preserve] of [[45, 75, false], [85, 25, false], [45, 75, true]]) {
    const clients = [connect(`drinker${next++}`, null), connect(`drinker${next++}`, null)];
    for (const { player } of clients) {
      player.needsPlacement = false;
      for (const skill of [core.Skill.ATTACK, core.Skill.PRAYER]) player.getSkillManager().setMaxLevels(skill, 99, false).setCurrentLevel(skill, 99, false);
      player.setAttribute("prayer:preserve-unlocked", true);
    }
    await ticks(1);
    for (const client of clients) {
      PM.emitCustomEvent("account:skip-onboarding", { player: client.player });
      sip(client, Items.SUPER_ATTACK_4_);
    }
    const attack = ({ player }) => player.getSkillManager().getCurrentLevel(core.Skill.ATTACK);
    const drops = async (all) => {
      const from = all.map(attack), took = all.map(() => null);
      for (let tick = 1; tick <= 200 && took.includes(null); tick++) {
        await ticks(1);
        for (const [i, client] of all.entries()) if (took[i] === null && attack(client) < from[i]) took[i] = tick;
      }
      return took;
    };
    await drops(clients);
    assert.deepEqual(await drops(clients), [100, 100]);
    if (preserve) {
      const { PrayerHandler } = core;
      for (const { player } of clients) PrayerHandler.activatePrayerPrayerId(player, PrayerHandler.PRESERVE);
      assert.deepEqual(await drops(clients), [150, 150]);
      for (const { player } of clients) PrayerHandler.deactivatePrayer(player, PrayerHandler.PRESERVE);
    }
    await ticks(into);
    const [logout, stop] = clients;
    await leave(logout.player);
    await saves().flush();
    const loggedOut = saves().load(logout.name);
    const back = [...await stopAndLogIn([stop]), connect(logout.name, loggedOut)];
    back[1].player.needsPlacement = false;
    const [afterStop, afterLogout] = await drops(back);
    // The first tick after the login sends the timers and starts it.
    const how = `${into} ticks into the cycle${preserve ? ", after Preserve" : ""}`;
    assert.deepEqual({ afterStop, afterLogout }, { afterStop: left + 1, afterLogout: left + 1 }, how);
    for (const { player } of back) await leave(player);
  }
});

test("a save made before the login has resumed the effects keeps when they were paused", async () => {
  const client = await drinker("stamina");
  await ticks(40);
  const save = PlayerSave.fromPlayer(client.player);
  assert.equal(save.attributes["potions:paused-at"], now);
  now += DOWNTIME;
  save.applyToPlayer(client.player);
  assert.equal(PlayerSave.fromPlayer(client.player).attributes["potions:paused-at"], save.attributes["potions:paused-at"]);
});

test("a save without a usable time of its own counts the downtime, and starts and ends normally", async (t) => {
  const errors = t.mock.method(console, "error", () => {});
  for (const damaged of [undefined, null, "yesterday", -5, [], [5], {}, { toString: 1 }, now + 1e9]) {
    const client = await drinker("stamina");
    await saves().flush();
    World.savePlayers("autosave");
    await saves().flush();
    const [save] = stored([client], "autosave");
    if (damaged === undefined) delete save.attributes["potions:paused-at"]; // as saved before this rule, by a crash or a stop
    else save.attributes["potions:paused-at"] = damaged;
    const [back] = await comeBack([client], [save]);
    await ticks(1);
    assert.equal(left(back.player, "stamina"), null, `ended after ${JSON.stringify(damaged)}`);
    assert.equal(back.player.getAttribute("potions:paused-at") ?? null, null);
    await leave(back.player);
  }
  assert.deepEqual(errors.mock.calls.map((call) => call.arguments), []);
});

test("a save without a usable boost cycle starts a whole one", async (t) => {
  const errors = t.mock.method(console, "error", () => {});
  const values = [undefined, null, "soon", -5, [], [5], {}, { toString: 1 }, 1e12];
  const clients = [];
  for (const value of values) clients.push(Object.assign(await drinker("stamina"), { value }));
  for (const client of clients) client.player.getSkillManager().setCurrentLevel(core.Skill.ATTACK, 110, false);
  await ticks(5);
  World.savePlayers("autosave");
  await saves().flush();
  const damaged = stored(clients, "autosave");
  for (const [i, save] of damaged.entries()) {
    if (values[i] === undefined) delete save.attributes["potions:boost-cycle-left"];
    else save.attributes["potions:boost-cycle-left"] = values[i];
  }
  const back = await comeBack(clients, damaged);
  await ticks(5);
  const attack = () => back.map(({ player }) => player.getSkillManager().getCurrentLevel(core.Skill.ATTACK));
  assert.deepEqual(attack(), values.map(() => 110), "none drops at once");
  await ticks(180);
  for (const [i, level] of attack().entries()) assert.ok(level === 109 || level === 108, `${JSON.stringify(values[i])}: ${level}`);
  assert.deepEqual(errors.mock.calls.map((call) => call.arguments), []);
});
