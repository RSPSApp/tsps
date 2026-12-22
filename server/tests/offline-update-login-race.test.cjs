// Run after `yarn build`: node --test tests/offline-update-login-race.test.cjs
// A login reads its save at the password check and enters the world on a later packet. An offline write
// (PlayerPersistence.updateOffline) landing in between is kept: entering reads the save again. Real connections,
// password checks and SQLite saves.
process.env.DISABLE_PLAYER_BOTS = "1";
process.env.NODE_ENV = "test";
require("./helpers/isolated-plugin-runtime.cjs")("offline-update-login-race");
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
const { PlayerSave } = require("../dist/game/entity/impl/player/persistence/PlayerSave");

const PASSWORD = "racepass1";
const MARK = "test:offline-mark";
let revision;

before(async () => {
  await CachePipeline.initialize(path.resolve(__dirname, ".."));
  revision = CachePipeline.getActive().revision;
  PM.loadFromDirectory(path.resolve(__dirname, "../plugins"));
  PM.getCoreApi().RegionManager.init();
  PM.emitServerStartup({});
  PlayerSave.persistAttribute(MARK);
});

function channel() {
  const listeners = [];
  return {
    kind: "test", remoteAddress: "127.0.0.1", readyState: 1, connected: true,
    isOpen() { return this.readyState === 1; },
    send() { return true; },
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

/** Past the password check: the save is read, the player not yet in the world. */
async function passwordChecked(name) {
  const socket = channel();
  const connection = new ClientConnection(socket);
  connection.inject([{ type: "login", username: name, password: PASSWORD, revision, flags: 0 }]);
  await connection.idle();
  assert.ok(ClientConnection.isLoginPending(name), "the login is pending");
  assert.ok(!World.getPlayerByName(name), "not in the world yet");
  return { socket, connection };
}

async function enter({ connection }, name) {
  connection.inject([{ type: "handshake", name, clientType: 0, capabilities: 0 }]);
  await connection.idle();
  const player = World.getPlayerByName(name);
  assert.ok(player, "in the world");
  return player;
}

async function logout(player) {
  player.getForcedLogoutTimer().start(0);
  player.getSession().getChannel().close();
  for (let i = 0; i < 20 && World.getPlayerByName(player.getUsername()); i++) World.process();
  assert.ok(!World.getPlayerByName(player.getUsername()), "logged out");
  await GameConstants.PLAYER_PERSISTENCE.flush();
}

const markOf = (name) => GameConstants.PLAYER_PERSISTENCE.load(name)?.attributes?.[MARK] ?? null;

test("an offline write between a login's password check and its entering is kept", async () => {
  const name = "racer1";
  await logout(await enter(await passwordChecked(name), name));
  assert.ok(GameConstants.PLAYER_PERSISTENCE.exists(name), "a save to log in to");

  const login = await passwordChecked(name);
  const written = await GameConstants.PLAYER_PERSISTENCE.updateOffline(name, (save) => {
    save.attributes = { ...(save.attributes ?? {}), [MARK]: 7 };
  }, "test");
  assert.equal(written, true);
  const player = await enter(login, name);
  const has = player.getAttribute(MARK);
  await logout(player);
  assert.equal(has, 7, "the entering player has it");
  assert.equal(markOf(name), 7, "and the next save keeps it");
});

test("a login with no offline write since its password check enters on the save it read", async () => {
  const name = "racer2";
  await logout(await enter(await passwordChecked(name), name));
  await GameConstants.PLAYER_PERSISTENCE.updateOffline("racer1", (save) => {
    save.attributes = { ...(save.attributes ?? {}), [MARK]: 8 };
  }, "test");
  const login = await passwordChecked(name);
  const load = GameConstants.PLAYER_PERSISTENCE.load.bind(GameConstants.PLAYER_PERSISTENCE);
  let reads = 0;
  GameConstants.PLAYER_PERSISTENCE.load = (...args) => { reads++; return load(...args); };
  try {
    await logout(await enter(login, name));
  } finally {
    delete GameConstants.PLAYER_PERSISTENCE.load;
  }
  assert.equal(reads, 0, "no second read");
});

const setMark = (name, value) => GameConstants.PLAYER_PERSISTENCE.updateOffline(name, (save) => {
  save.attributes = { ...(save.attributes ?? {}), [MARK]: value };
}, "test");

test("a rollback while a login is pending is the save the player enters with", async () => {
  const name = "racer3";
  await logout(await enter(await passwordChecked(name), name));
  await setMark(name, 5);
  await GameConstants.PLAYER_PERSISTENCE.flush();
  const [five] = GameConstants.PLAYER_PERSISTENCE.listSnapshots(name, 1);
  await setMark(name, 9);
  const login = await passwordChecked(name);
  assert.equal(GameConstants.PLAYER_PERSISTENCE.restoreSnapshot(name, five.id).pending, false);
  await GameConstants.PLAYER_PERSISTENCE.flush();
  const player = await enter(login, name);
  const has = player.getAttribute(MARK);
  await logout(player);
  assert.deepEqual([has, markOf(name)], [5, 5], "entered with the rolled-back save, and saved it");
});

test("a save unmade while a login is pending enters as a new character with its remembered logins", async () => {
  const { LOGIN_TOKENS_ATTRIBUTE } = require("../dist/net/login/LoginTokens");
  const name = "racer4";
  await logout(await enter(await passwordChecked(name), name));
  const remembered = [{ hash: "c".repeat(64), lastUsed: Date.now() }];
  await setMark(name, 3);
  await GameConstants.PLAYER_PERSISTENCE.updateOffline(name, (save) => {
    save.attributes = { ...(save.attributes ?? {}), [LOGIN_TOKENS_ATTRIBUTE]: remembered };
  }, "test");
  const login = await passwordChecked(name);
  await GameConstants.PLAYER_PERSISTENCE.updateOffline(name, (save) => save.unmake(), "test");
  const player = await enter(login, name);
  const state = [player.getAttribute(MARK) ?? null, (player.getAttribute(LOGIN_TOKENS_ATTRIBUTE) ?? []).map(({ hash }) => hash)];
  await logout(player);
  assert.deepEqual(state, [null, [remembered[0].hash]], "a new character, still remembered");
});
