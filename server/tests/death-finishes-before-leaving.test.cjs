// Run after `yarn build`: node --test tests/death-finishes-before-leaving.test.cjs
// A dying player leaves the world only once the death is finished and saved (docs/logout.md), whichever way they go:
// real World ticks, logout packets, closing connections and saves, in the open world and at Vorkath.
process.env.DISABLE_PLAYER_BOTS = "1";
process.env.NODE_ENV = "test";
require("./helpers/isolated-plugin-runtime.cjs")("death-leaving");
const assert = require("node:assert/strict");
const path = require("node:path");
const { before, test } = require("node:test");
const { Server } = require("../dist/Server");
Server.installProductionPathResolver();
const { CachePipeline } = require("../dist/game/cache/CachePipeline");
const { PluginManager: PM } = require("../dist/plugins/PluginManager");
const { ClientConnection } = require("../dist/net/NetworkBuilder");
const { World } = require("../dist/game/World");
const { GameConstants } = require("../dist/game/GameConstants");
const { Player } = require("../dist/game/entity/impl/player/Player");

const WHIP = 4151, SHARK = 385, SHIELD = 1187, COINS = 995;
const LOAD = { [SHARK]: 5, [COINS]: 5000, [SHIELD]: 1, [WHIP]: 1 };
const DEATH_TICKS = 5;
const REFUSAL = "You need to wait a few moments before you can log out.";
const COMBAT_REFUSAL = "You can't log out until 10 seconds after the end of combat.";
let core;
let next = 0;

before(async () => {
  await CachePipeline.initialize(path.resolve(__dirname, ".."));
  PM.loadFromDirectory(path.resolve(__dirname, "../plugins"));
  core = PM.getCoreApi();
  core.RegionManager.init();
  PM.emitServerStartup({});
});

function channel() {
  const listeners = [];
  return {
    kind: "test", remoteAddress: "127.0.0.1", readyState: 1, connected: true, sent: [],
    isOpen() { return this.readyState === 1; },
    send(frame) { this.sent.push(Buffer.from(frame)); return true; },
    onData() {}, onError() {}, onClose(listener) { listeners.push(listener); },
    close() {
      if (this.readyState !== 1) return;
      this.readyState = 3;
      this.connected = false;
      for (const listener of listeners) listener(1006, "");
    },
    disconnect() { this.close(); },
  };
}

/** Enters the world on the saved character, past the password. */
function login(name) {
  assert.ok(!World.getPlayerByName(name), "one copy of a player at a time");
  const save = GameConstants.PLAYER_PERSISTENCE.load(name) ?? null;
  const socket = channel();
  const connection = new ClientConnection(socket);
  connection.pending = {
    username: name, credentialName: name, isNewLoginAccount: !save, profile: "main",
    passwordHash: "x", save, loginTokens: null, reconnect: false,
  };
  connection.enterWorld(0, 0);
  const player = connection.player;
  player.needsPlacement = false;
  const lines = [];
  const sendMessage = player.sendMessage.bind(player);
  player.sendMessage = (line) => { lines.push(line); return sendMessage(line); };
  const session = player.getSession();
  const refuse = session.refuseLogout.bind(session);
  session.refuseLogout = (reason) => { lines.push(reason); return refuse(reason); };
  return { name, socket, connection, player, lines };
}

function enter(place, { mode = "none" } = {}) {
  const client = login(`leaving${next++}`);
  const { player } = client;
  player.getSkillManager().setMaxLevels(core.Skill.HITPOINTS, 99, false).setCurrentLevel(core.Skill.HITPOINTS, 99, false);
  player.setAttribute("ironman:mode", mode);
  PM.emitCustomEvent("gravestones:met-death", { player });
  const [x, y] = { open: [3205, 3225], wilderness: [3100, 3600], vorkath: [2272, 4065] }[place];
  core.RegionManager.loadMapFiles(x, y, true);
  player.moveTo(new core.Location(x, y, 0));
  player.needsPlacement = false;
  if (place === "vorkath") {
    const Vorkath = require("../plugins/bosses/vorkath/Area.Vorkath");
    const area = new (Vorkath._test.getAreaClass())(player.getUsername());
    player.setAttribute("vorkath:instance-area", area);
    area.enter(player);
  }
  player.getInventory().resetItems();
  player.getEquipment().resetItems();
  for (const [id, amount] of Object.entries(LOAD)) player.getInventory().adds(Number(id), amount);
  player.setSkullType(core.SkullType.WHITE_SKULL);
  player.setSkullTimer(5000); // nothing kept
  World.process();
  return client;
}

const ticks = (n) => { for (let i = 0; i < n; i++) World.process(); };
const online = (client) => World.getPlayerByName(client.name) === client.player;
const saved = () => new Promise((resolve) => setImmediate(resolve));
const press = (client) => client.connection.dispatch([{ type: "logout" }]);

/** Every item of the load a player carries, has in a grave or Vorkath's service, or owns on the floor. */
function owned(player) {
  const total = {};
  const add = (id, amount) => { if (LOAD[id]) total[id] = (total[id] ?? 0) + amount; };
  for (const item of [...player.getInventory().getValidItems(), ...player.getEquipment().getValidItems()]) add(item.getId(), item.getAmount());
  for (const item of player.getAttribute("gravestones:grave")?.items ?? []) add(item.id, item.amount);
  for (const item of player.getAttribute("vorkath:retrieval")?.items ?? []) add(item.id, item.amount);
  for (const item of World.getItems()) {
    if (item.getOwner() === player.getUsername() && !item.isPendingRemoval()) add(item.getItem().getId(), item.getItem().getAmount());
  }
  return total;
}

const WAYS = {
  "the logout button": async (client) => {
    await press(client);
    World.process();
    if (!online(client)) return;
    assert.ok(client.lines.includes(REFUSAL), "refused while dying");
    assert.equal(client.socket.isOpen(), true, "still connected");
    while (client.player.isFinishingDeath()) World.process();
    await press(client);
  },
  "a lost connection": async (client) => client.socket.close(),
  "a kick": async (client) => client.player.requestLogout(),
  "a forced logout": async (client) => {
    client.player.getForcedLogoutTimer().start(0);
    client.socket.close();
  },
};

const DEATHS = [
  ["a player in the open world", "open", {}],
  ["an Ultimate Ironman in the open world", "open", { mode: "ultimate" }],
  ["a player at Vorkath", "vorkath", {}],
  ["an Ultimate Ironman at Vorkath", "vorkath", { mode: "ultimate" }],
  ["a player killed by another player", "wilderness", { killed: true }],
  ["an Ultimate Ironman killed by another player", "wilderness", { mode: "ultimate", killed: true }],
];

for (const [who, place, options] of DEATHS) {
  for (const [way, leave] of Object.entries(WAYS)) {
    test(`${who} finishes dying before leaving by ${way}`, async () => {
      for (let passed = 0; passed <= DEATH_TICKS; passed++) {
        const label = `${passed} ticks into the death`;
        const client = enter(place, options);
        const killer = options.killed ? enter(place) : null;
        if (killer) {
          killer.player.getInventory().resetItems();
          client.player.getCombat().setUnderAttack(killer.player);
          client.player.getCombat().addDamage(killer.player, 99);
        }
        client.player.setHitpoints(0);
        ticks(passed);
        const left = DEATH_TICKS - passed;
        await leave(client);
        let waited = 0;
        while (online(client) && waited < 20) {
          World.process();
          waited++;
          if (online(client)) assert.equal(client.player.isFinishingDeath(), true, `${label}: only a death holds them`);
        }
        assert.equal(online(client), false, `${label}: gone`);
        assert.ok(waited <= Math.max(1, left), `${label}: right after the death (${waited})`);
        await saved();

        const back = login(client.name);
        const check = (when) => {
          const all = owned(back.player);
          if (killer) assert.deepEqual([all, owned(killer.player)], [{}, LOAD], `${label}, ${when}: the killer's`);
          else assert.deepEqual(all, LOAD, `${label}, ${when}: every item`);
        };
        check("at login");
        assert.equal(back.player.getInventory().getValidItems().length, 0, `${label}: the death is saved`);
        assert.equal(back.player.getHitpoints(), 99, `${label}: respawned`);
        ticks(12);
        check("later");
        assert.equal(back.player.isFinishingDeath(), false);
        back.socket.close();
        killer?.socket.close();
        World.process();
      }
    });
  }
}

test("a server update waits for a death, and for nothing else", async (t) => {
  t.after(() => Server.setUpdating(false));
  Server.setUpdating(true);
  const dying = enter("open");
  const fighting = enter("open");
  const other = enter("open");
  fighting.player.getCombat().setUnderAttack(other.player);
  dying.player.setHitpoints(0);
  for (const client of [dying, fighting, other]) client.player.requestLogout();
  World.process();
  assert.deepEqual([online(dying), online(fighting), online(other)], [true, false, false]);
  ticks(DEATH_TICKS - 1);
  assert.equal(online(dying), false);
  await saved();
  const back = login(dying.name);
  assert.deepEqual(owned(back.player), LOAD);
  back.socket.close();
  World.process();
});

test("a second login is refused while the first copy is dying", async () => {
  const client = enter("open");
  client.player.setHitpoints(0);
  client.socket.close();
  World.process();
  const second = new ClientConnection(channel());
  const failures = [];
  second.failLogin = (code) => failures.push(code);
  await second.login(client.name, "password", CachePipeline.getActive().revision);
  assert.deepEqual(failures, [5], "already logged in");

  // The world's own queue (server-made players) turns the newcomer away too, and keeps the first copy's place.
  const socket = channel();
  const { PlayerSession } = require("../dist/net/PlayerSession");
  const copy = new Player(new PlayerSession(socket), client.player.getLocation().clone());
  copy.setUsername(client.name);
  World.getAddPlayerQueue().push(copy);
  World.process();
  assert.equal(online(client), true);
  assert.ok(!copy.isRegistered());
  assert.equal(socket.isOpen(), false);
  ticks(DEATH_TICKS);
  assert.ok(!World.getPlayerByName(client.name));
});

test("a death that never ends holds a leaving player for a bounded time and leaves their items alone", async (t) => {
  const client = enter("open");
  client.player.setHitpoints(0);
  const death = client.player.deathTask;
  let stuck = true;
  const execute = death.execute.bind(death);
  death.execute = () => { if (!stuck) execute(); };
  client.socket.close();
  ticks(Player.DEATH_HOLD_TICKS);
  assert.equal(online(client), true);
  World.process();
  assert.equal(online(client), false);
  stuck = false;
  ticks(12);
  await saved();
  const back = login(client.name);
  assert.deepEqual(owned(back.player), LOAD, "every item");
  assert.equal(back.player.getInventory().getAmount(WHIP), 1, "still carried");
  back.socket.close();
  World.process();
});

test("a death whose task fails holds nobody", async (t) => {
  t.mock.method(console, "error", () => {});
  const client = enter("open");
  client.player.setHitpoints(0);
  const { PlayerDeathTask } = require("../dist/game/task/impl/PlayerDeath");
  const drop = t.mock.method(PlayerDeathTask, "dropItems", () => { throw new Error("broken"); });
  client.socket.close();
  ticks(DEATH_TICKS);
  drop.mock.restore();
  assert.equal(online(client), false);
  await saved();
  const back = login(client.name);
  assert.deepEqual(owned(back.player), LOAD);
  back.socket.close();
  World.process();
});

test("an ordinary logout and the combat hold are as before", async () => {
  const idle = enter("open");
  await press(idle);
  World.process();
  assert.equal(online(idle), false, "the button works on the next tick");

  const closed = enter("open");
  closed.socket.close();
  World.process();
  assert.equal(online(closed), false, "a lost connection too");

  const other = enter("open");
  const fighting = enter("open");
  fighting.player.getCombat().setUnderAttack(other.player);
  await press(fighting);
  World.process();
  assert.equal(online(fighting), true);
  assert.ok(fighting.lines.includes(COMBAT_REFUSAL));
  fighting.socket.close();
  ticks(Player.LOGOUT_COMBAT_TICKS - 2);
  assert.equal(online(fighting), true, "held in combat");
  ticks(2);
  assert.equal(online(fighting), false);
  other.socket.close();
  World.process();
});

/** A client whose connection has ended, and whose server side hears of it only from the returned function. */
function closingLate(client) {
  const close = client.socket.close.bind(client.socket);
  client.socket.close = () => { client.socket.connected = false; };
  return close;
}

const reasons = (client) => GameConstants.PLAYER_PERSISTENCE.listSnapshots(client.name, 50).map(({ reason }) => reason);
const stored = (client) => {
  const player = new Player(null);
  GameConstants.PLAYER_PERSISTENCE.load(client.name).applyToPlayer(player);
  return player;
};

for (const [way, leave] of Object.entries({ "the logout button": press, "a kick": async (client) => client.player.requestLogout() })) {
  test(`a player who has left the world by ${way} is not saved again`, async (t) => {
    const persistence = GameConstants.PLAYER_PERSISTENCE;
    const client = enter("open");
    const close = closingLate(client);
    await leave(client);
    ticks(1);
    assert.equal(online(client), false);
    assert.deepEqual(owned(stored(client)), LOAD, "saved as they left");

    const back = login(client.name);
    assert.notEqual(back.player, client.player);
    back.player.getInventory().resetItems();
    persistence.save(back.player, "trade");
    await persistence.flush();
    const copies = reasons(client);
    const warnings = t.mock.method(console, "warn", () => {});
    close();
    assert.equal(warnings.mock.callCount(), 0);
    assert.ok(!World.getRemovePlayerQueue().includes(client.player));
    persistence.requestSave(client.player, "clue");
    persistence.save(client.player, "grand-exchange");
    const { JsonPlayerPersistence } = require("../plugins/persistence/JsonPlayerPersistence.plugin");
    const json = Object.assign(new JsonPlayerPersistence(), { saveOffline: () => assert.fail("written") });
    json.save(client.player, "autosave");
    assert.equal(warnings.mock.callCount(), 3, "each is logged");
    await persistence.flush();
    assert.deepEqual(owned(stored(client)), {});
    assert.deepEqual(reasons(client), copies);
    back.socket.close();
    ticks(1);
  });
}

test("a lost connection is saved at once while the player is still in the world", async () => {
  const other = enter("open");
  const fighting = enter("open");
  const dying = enter("open");
  await saved();
  fighting.player.getCombat().setUnderAttack(other.player);
  dying.player.setHitpoints(0);
  for (const client of [fighting, dying]) {
    client.player.getInventory().deleteNumber(WHIP, 1);
    client.socket.close();
  }
  await saved();
  await GameConstants.PLAYER_PERSISTENCE.flush();
  for (const client of [fighting, dying]) {
    assert.equal(online(client), true);
    assert.equal(reasons(client)[0], "disconnect");
    assert.equal(stored(client).getInventory().getAmount(WHIP), 0);
  }
  ticks(Player.LOGOUT_COMBAT_TICKS);
  assert.deepEqual([online(fighting), online(dying)], [false, false]);
  other.socket.close();
  ticks(1);
});

test("a logout step that fails doesn't cost the player their save", async (t) => {
  t.mock.method(console, "error", () => {});
  const client = enter("open");
  client.player.getInventory().deleteNumber(WHIP, 1);
  client.player.setFollowing = () => { throw new Error("broken"); };
  client.player.requestLogout();
  ticks(1);
  assert.equal(online(client), false);
  assert.equal(client.player.hasLeftWorld(), true);
  assert.equal(stored(client).getInventory().getAmount(WHIP), 0);
});

test("a Grand Exchange offer of a player who has left stays in their save and completes at the next login", async () => {
  const OFFERS = "grand-exchange-offers";
  const persistence = GameConstants.PLAYER_PERSISTENCE;
  const client = enter("open");
  client.player.setAttribute(OFFERS, { 0: { slot: 0, itemId: SHARK, quantity: 3, price: 1000, total: 3000, sell: false,
    finished: false, placedAt: Date.now(), completesAt: Date.now() + 150 } });
  persistence.save(client.player, "grand-exchange");
  client.socket.close();
  ticks(1);
  // On again before it fills, then off: the login's own timer ends with that login.
  const brief = login(client.name);
  brief.socket.close();
  ticks(1);
  await persistence.flush();
  const copies = reasons(client);
  await new Promise((resolve) => setTimeout(resolve, 250));
  await persistence.flush();
  assert.equal(brief.player.getAttribute(OFFERS)[0].finished, false);
  assert.equal(stored(client).getAttribute(OFFERS)[0].finished, false);
  assert.deepEqual(reasons(client), copies, "nothing is saved while they are away");

  const back = login(client.name);
  await new Promise((resolve) => setTimeout(resolve, 20));
  const offer = back.player.getAttribute(OFFERS)[0];
  assert.equal(offer.finished, true);
  assert.equal(offer.quantity, 3);
  assert.equal(stored(client).getAttribute(OFFERS)[0].finished, true, "and is saved");
  back.socket.close();
  ticks(1);
});

test("a password change that ends after the player left reaches their save, or their new login", async () => {
  const persistence = GameConstants.PLAYER_PERSISTENCE;
  const client = enter("open");
  client.socket.close();
  ticks(1);
  await persistence.changePassword(client.player, "first:hash");
  assert.equal(persistence.load(client.name).getPasswordHashWithSalt(), "first:hash");
  assert.deepEqual(owned(stored(client)), LOAD);

  const back = login(client.name);
  back.player.getInventory().deleteNumber(WHIP, 1);
  await persistence.changePassword(client.player, "second:hash");
  assert.equal(back.player.getPasswordHashWithSalt(), "second:hash");
  assert.equal(persistence.load(client.name).getPasswordHashWithSalt(), "second:hash");
  assert.equal(stored(client).getInventory().getAmount(WHIP), 0);
  back.socket.close();
  ticks(1);
});

// Last: the server is shut down after it.
test("a shutdown saves a dying player's items as they are", async (t) => {
  const clients = [];
  for (let passed = DEATH_TICKS; passed >= 0; passed--) {
    for (const [, place, options] of DEATHS.filter(([, , o]) => !o.killed)) {
      const client = enter(place, options);
      clients.push({ client, passed });
    }
  }
  // Their deaths start one tick apart, so the shutdown finds one at every tick of it.
  for (let passed = DEATH_TICKS; passed >= 0; passed--) {
    for (const entry of clients) if (entry.passed === passed) entry.client.player.setHitpoints(0);
    if (passed > 0) World.process();
  }
  const exit = t.mock.method(process, "exit", () => {});
  await Server.gracefulShutdown("test");
  assert.equal(exit.mock.callCount(), 1);
  for (const { client, passed } of clients) {
    const player = new Player(null);
    GameConstants.PLAYER_PERSISTENCE.load(client.name).applyToPlayer(player);
    const carried = {};
    for (const item of player.getInventory().getValidItems()) carried[item.getId()] = (carried[item.getId()] ?? 0) + item.getAmount();
    if (passed < DEATH_TICKS) assert.deepEqual(carried, LOAD, `${passed} ticks into the death: still carried`);
    else assert.deepEqual(carried, {}, "a finished death stays finished");
  }
});
