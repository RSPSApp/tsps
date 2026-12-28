// Run after `yarn build`: node --test tests/recovery-login.test.cjs
// A character with an unused recovery file can't log in until it is restored or dismissed (docs/player-saves.md).
// Real logins, characters, shutdowns and saves, on both backends.
process.env.DISABLE_PLAYER_BOTS = "1";
process.env.NODE_ENV = "test";
const directory = require("./helpers/isolated-plugin-runtime.cjs")("recovery-login");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
process.env.TSPS_ACCOUNTS_FILE = path.join(directory, "accounts.json");
process.env.TSPS_DISPLAY_NAMES_FILE = path.join(directory, "display-names.json");
const { afterEach, before, beforeEach, test } = require("node:test");
const { Server } = require("../dist/Server");
Server.installProductionPathResolver();
const { CachePipeline } = require("../dist/game/cache/CachePipeline");
const { PluginManager: PM } = require("../dist/plugins/PluginManager");
const { ClientConnection } = require("../dist/net/NetworkBuilder");
const { World } = require("../dist/game/World");
const { GameConstants } = require("../dist/game/GameConstants");
const { Accounts } = require("../dist/game/entity/impl/player/Accounts");
const { PlayerPunishment } = require("../dist/util/PlayerPunishment");
const { PlayerSave } = require("../dist/game/entity/impl/player/persistence/PlayerSave");
const { DisplayNames } = require("../dist/game/entity/impl/player/DisplayNames");
const { LOGIN_FLAG_CHARACTER_SELECT, LOGIN_FLAG_REMEMBER, LOGIN_FLAG_TOKEN } = require("../dist/net/login/LoginTokens");
const { JsonPlayerPersistence } = require("../plugins/persistence/JsonPlayerPersistence.plugin");
const { readRecoveryFile, unusedRecoveryFiles, withChanges, writeRecoveryFile } = require("../plugins/persistence/RecoveryFile");
const { createLoginExtension } = require("../plugins/accounts/characters/Login.Characters");
const { spawnBot } = require("../plugins/bots/Spawn.Bots");

const COINS = 995, WHIP = 4151, LOGS = 1511, LOGIN_RESPONSE = 3, CHARACTER_LIST = 7, CHARACTER_RESULT = 8;
const RESTORED = "Your character is being restored. Please contact staff.";
const REFUSED = { success: false, code: 24, message: RESTORED };
JsonPlayerPersistence.SAVE_DIRECTORY = path.join(directory, "json", "characters");
let core, revision, sqlite, run, next = 0;
const json = new JsonPlayerPersistence();
const BACKENDS = [
  ["SQLite", () => sqlite, path.join(directory, "recovery"), ["--database", process.env.PLAYER_SAVE_DATABASE_PATH], process.env.PLAYER_SAVE_DATABASE_PATH],
  ["JSON", () => json, path.join(directory, "json", "recovery"), ["--characters", JsonPlayerPersistence.SAVE_DIRECTORY], JsonPlayerPersistence.SAVE_DIRECTORY],
];
const [, , RECOVERY] = BACKENDS[0];
let warned;

before(async () => {
  await CachePipeline.initialize(path.resolve(__dirname, ".."));
  revision = CachePipeline.getActive().revision;
  PM.loadFromDirectory(path.resolve(__dirname, "../plugins"));
  core = PM.getCoreApi();
  core.RegionManager.init();
  PM.emitServerStartup({});
  sqlite = GameConstants.PLAYER_PERSISTENCE;
  ({ run } = await import("../scripts/recover-saves.mjs"));
});
beforeEach((t) => {
  warned = [];
  for (const level of ["warn", "error"]) t.mock.method(console, level, (...parts) => warned.push(parts.join(" ")));
});
afterEach(async () => {
  await leave();
  for (const [, backend, recovery] of BACKENDS) {
    backend().failedWrites.clear();
    fs.rmSync(recovery, { recursive: true, force: true });
    backend().opened();
  }
  GameConstants.PLAYER_PERSISTENCE = sqlite;
});

const saves = () => GameConstants.PLAYER_PERSISTENCE;
const settle = () => new Promise((resolve) => setImmediate(resolve));
const key = (name) => name.toLowerCase();
const coins = (name) => saves().load(name).getInventory().filter((item) => item.getId() === COINS).reduce((sum, item) => sum + item.getAmount(), 0);

async function leave() {
  for (const player of [...World.getPlayers()]) player.getSession().getChannel().close();
  await settle();
  for (let i = 0; i < 30 && World.getPlayers().sizeReturn() > 0; i++) World.process();
  assert.equal(World.getPlayers().sizeReturn(), 0);
  ClientConnection.pendingNames.clear();
  await saves().flush().catch(() => {});
}

function channel() {
  const listeners = [];
  return {
    kind: "test", remoteAddress: "127.0.0.1", readyState: 1, connected: true, sent: [],
    isOpen() { return this.readyState === 1; },
    send(packet) { this.sent.push(Buffer.from(packet)); return true; },
    onData() {}, onError() {}, onClose(listener) { listeners.push(listener); },
    close() {
      if (this.readyState !== 1) return;
      this.readyState = 3;
      this.connected = false;
      setImmediate(() => { for (const listener of listeners) listener(1006, ""); });
    },
    disconnect() { this.close(); },
  };
}
const text = (buffer, offset) => buffer.toString("latin1", offset, buffer.indexOf(0, offset));
const lastOf = (socket, opcode) => socket.sent.filter((packet) => packet[0] === opcode).at(-1);

/** The login packet, up to the server's answer. */
async function login(name, password = "pw", flags = 0) {
  const socket = channel();
  const connection = new ClientConnection(socket);
  connection.inject([{ type: "login", username: name, password, revision, flags }]);
  await connection.idle();
  const body = lastOf(socket, LOGIN_RESPONSE).subarray(2);
  const message = text(body, 5);
  const response = { success: body[0] === 1, code: body.readInt32BE(1), message };
  const token = text(body, 5 + message.length + 1 + text(body, 5 + message.length + 1).length + 1);
  return { socket, connection, response, token };
}
/** Into the world, as the client does it. */
async function enter(name, flags = 0, password = "pw") {
  const client = await login(name, password, flags);
  assert.deepEqual(client.response, { success: true, code: -1, message: "" });
  client.connection.enterWorld(0, 0);
  return Object.assign(client, { player: client.connection.player });
}
async function refused(name, password = "pw", flags = 0) {
  const client = await login(name, password, flags);
  assert.deepEqual(client.response, REFUSED);
  assert.equal(ClientConnection.pendingNames.size, 0, "nothing of the login is left");
}

/** The Characters plugin on: several characters to an account, and the picker. */
const withCharacters = (t) => t.mock.method(PM, "createLoginExtension", (context) => createLoginExtension({ ...context, api: PM.createApi("Characters") }));

/** An account whose first character has 100 coins stored, and nobody online. */
async function account(...others) {
  const name = `Held${next++}`;
  const { player } = await enter(name);
  player.getInventory().resetItems();
  player.getInventory().adds(COINS, 100);
  await leave();
  if (others.length > 0) Accounts.ensure(name);
  for (const other of others) Accounts.addCharacter(Accounts.key(name), other);
  return name;
}
/** The real shutdown, with `name` having 700 coins, a new whip and an amount that can't be stored; then the next start. */
async function stopWithUnsaved(t, name, flags = 0) {
  const { player } = await enter(name, flags);
  player.getInventory().resetItems();
  player.getInventory().adds(COINS, 700);
  player.getInventory().adds(WHIP, 1);
  player.getInventory().getItems()[5] = new core.Item(LOGS, NaN);
  const exit = t.mock.method(process, "exit", () => {});
  t.mock.method(PM, "emitServerShutdown", () => {});
  await Server.gracefulShutdown("test");
  assert.equal(exit.mock.callCount(), 1);
  exit.mock.restore();
  // The process ends here, without a logout.
  player.getInventory().resetItems();
  t.mock.method(saves(), "save", () => {});
  Server.shuttingDown = false;
  await leave();
  saves().save.mock.restore();
  saves().resumeSaves();
  saves().failedWrites.clear();
  saves().opened();
}
/** A recovery file of a stored save, without a shutdown. */
function fileFor(name, { directory: at = RECOVERY, profile = "main", backend = "sqlite" } = {}) {
  const saved = saves().savedText(name, profile);
  const { hashOf } = require("../plugins/persistence/RecoveryFile");
  const file = writeRecoveryFile(at, {
    backend, key: saves().saveKey(name, profile), refusal: "test", omitted: [], base: saved === null ? null : hashOf(saved),
    skillCount: core.SkillManager.AMOUNT_OF_SKILLS, save: JSON.parse(saved ?? saves().serialize(new core.Player(null), name)),
  });
  saves().opened();
  return file;
}
const script = (...args) => run(args, { log() {} });
/** The script, as if this process weren't the server. */
function stopped(used, ...args) {
  fs.rmSync(`${used}.pid`, { force: true });
  return script(...args);
}

for (const [name, backend, recovery, paths, used] of BACKENDS) {
  test(`${name}: kept out from the shutdown until the file is restored; others log in`, async (t) => {
    GameConstants.PLAYER_PERSISTENCE = backend();
    backend().opened();
    const [held, other] = [await account(), await account()];
    await stopWithUnsaved(t, held);
    const [file] = unusedRecoveryFiles(recovery);
    assert.ok(warned.some((line) => line.includes(`${key(held)} can't log in`) && line.includes(file)), "named at startup");

    await refused(held);
    await refused(held, "pw", LOGIN_FLAG_CHARACTER_SELECT);
    // Nobody without the password hears of it.
    assert.equal((await login(held, "wrong")).response.code, 3);
    assert.equal(warned.filter((line) => line.startsWith("[login]") && line.includes(`${key(held)} was refused`)).length, 1, "logged once");
    await enter(other);
    await leave();

    stopped(used, file, ...paths, "--apply", "--repair");
    backend().opened();
    const { player } = await enter(held);
    assert.equal(player.getInventory().getAmount(COINS), 700);
    assert.equal(player.getInventory().getAmount(WHIP), 1);
  });

  test(`${name}: dismissing lets them in without a restart and keeps the file`, async (t) => {
    GameConstants.PLAYER_PERSISTENCE = backend();
    backend().opened();
    const held = await account();
    await stopWithUnsaved(t, held);
    const [file] = unusedRecoveryFiles(recovery);
    const content = fs.readFileSync(file, "utf8");
    await refused(held);
    const { dismissed } = script(file, ...paths, "--dismiss");
    assert.equal(fs.readFileSync(dismissed, "utf8"), content);
    const { player } = await enter(held);
    assert.equal(player.getInventory().getAmount(COINS), 100, "their stored save");
    await leave();
    backend().opened();
    await enter(held);
    assert.throws(() => script(dismissed, ...paths, "--apply"), /was dismissed/);
    assert.throws(() => script(file, ...paths, "--dismiss"), /ENOENT/);
    assert.throws(() => script("--dismiss"), /needs one file/);
  });

  test(`${name}: offline updates reach the file too, so it can still be restored`, async (t) => {
    GameConstants.PLAYER_PERSISTENCE = backend();
    backend().opened();
    const held = await account();
    await stopWithUnsaved(t, held);
    const [file] = unusedRecoveryFiles(recovery);
    const deliver = (amount) => saves().updateOffline(held, (save) => {
      const items = save.getInventory();
      const slot = items.findIndex((item) => item.getId() === COINS);
      items[slot].setAmount(items[slot].getAmount() + amount);
      save.attributes = { ...save.attributes, "test:delivered": (save.attributes["test:delivered"] ?? 0) + 1 };
    });
    assert.deepEqual(await Promise.all([deliver(5), deliver(6)]), [true, true]);
    assert.equal(await deliver(7), true);
    assert.equal(coins(held), 118);
    const { save } = readRecoveryFile(file);
    assert.deepEqual([save.inventory[0].amount, save.attributes["test:delivered"], save.inventory[5]?.amount], [718, 3, null], "the value that can't be stored is still there to repair");
    stopped(used, file, ...paths, "--apply", "--repair");
    backend().opened();
    const { player } = await enter(held);
    assert.equal(player.getInventory().getAmount(COINS), 718);
  });

  test(`${name}: an update the disk fails isn't made to the file, and made again it is there once`, async (t) => {
    GameConstants.PLAYER_PERSISTENCE = backend();
    backend().opened();
    const held = await account();
    await stopWithUnsaved(t, held);
    const [file] = unusedRecoveryFiles(recovery);
    const deliver = () => saves().updateOffline(held, (save) => {
      const coin = save.getInventory().find((item) => item.getId() === COINS);
      coin.setAmount(coin.getAmount() + 5);
    });
    const before = fs.readFileSync(file, "utf8");
    let mended;
    if (backend() === sqlite) {
      sqlite.database.exec("CREATE TRIGGER full BEFORE UPDATE ON player_saves BEGIN SELECT RAISE(ABORT, 'disk full'); END");
      mended = () => sqlite.database.exec("DROP TRIGGER full");
    } else {
      const mock = t.mock.method(fs.promises, "rename", () => Promise.reject(new Error("disk full")));
      mended = () => mock.mock.restore();
    }
    await assert.rejects(deliver(), /disk full/);
    mended();
    assert.equal(fs.readFileSync(file, "utf8"), before);
    assert.equal(await deliver(), true);
    assert.deepEqual([coins(held), readRecoveryFile(file).save.inventory[0].amount], [105, 705]);
  });

  test(`${name}: an update that can't be made to the file is stored, and the file is refused`, async (t) => {
    GameConstants.PLAYER_PERSISTENCE = backend();
    backend().opened();
    const held = await account();
    await stopWithUnsaved(t, held);
    const [file] = unusedRecoveryFiles(recovery);
    assert.equal(await saves().updateOffline(held, (save) => {
      if (save.getInventory().some((item) => item.getId() === WHIP)) throw new Error("they have one");
      save.getInventory()[9] = new core.Item(WHIP, 1);
    }), true);
    assert.ok(warned.some((line) => line.includes(`An update to ${key(held)} is stored, but not in ${file}`)));
    assert.throws(() => stopped(used, file, ...paths, "--apply", "--repair"), /has changed since/);
    // One that can be made to it later doesn't make up for the one that is missing.
    assert.equal(await saves().updateOffline(held, (save) => save.getInventory()[10] = new core.Item(LOGS, 1)), true);
    assert.equal(readRecoveryFile(file).save.inventory[10].id, LOGS);
    assert.throws(() => stopped(used, file, ...paths, "--apply", "--repair"), /has changed since/);
    backend().opened();
    await refused(held);
  });

  test(`${name}: a deleted character's files are dismissed, and a new one of the name can log in`, async (t) => {
    withCharacters(t);
    GameConstants.PLAYER_PERSISTENCE = backend();
    backend().opened();
    const alt = `Alt${next++}`;
    const main = await account(alt);
    await enter(alt);
    await leave();
    fileFor(alt, { directory: recovery, backend: name.toLowerCase() });
    const { connection, socket } = await login(main, "pw", LOGIN_FLAG_CHARACTER_SELECT);
    connection.inject([{ type: "character_delete", name: alt, confirmName: alt }]);
    await connection.idle();
    assert.equal(lastOf(socket, CHARACTER_RESULT)[2], 1);
    assert.deepEqual(unusedRecoveryFiles(recovery), []);
    assert.equal(fs.readdirSync(recovery).filter((file) => file.endsWith(".json.dismissed")).length, 1);
    connection.inject([{ type: "character_create", name: alt }, { type: "character_select", name: alt }]);
    await connection.idle();
    connection.enterWorld(0, 0);
    assert.equal(Accounts.key(connection.player.getUsername()), Accounts.key(alt));
  });
}

test("one character's file doesn't keep the account's others out, and the picker says why", async (t) => {
  withCharacters(t);
  const alt = `Alt${next++}`;
  const main = await account(alt);
  await enter(alt);
  await leave();
  await enter(main);
  await leave(); // the last played: the picker's default
  fileFor(main);

  // The held one was played last, but another is the default, and choosing the held one is refused.
  const { connection, socket, response } = await login(main, "pw", LOGIN_FLAG_CHARACTER_SELECT);
  assert.equal(response.success, true);
  assert.equal(lastOf(socket, CHARACTER_LIST)[4], 1, "the other one is the default");
  connection.inject([{ type: "character_select", name: main }]);
  await connection.idle();
  const result = lastOf(socket, CHARACTER_RESULT).subarray(2);
  assert.deepEqual([result[0], result[1], text(result, 2)], [0, 12, RESTORED]);
  // The final word is the server's, whatever a client sends.
  connection.pending.username = main;
  connection.enterWorld(0, 0);
  assert.equal(connection.player, undefined);
  const body = lastOf(socket, LOGIN_RESPONSE).subarray(2);
  assert.deepEqual([body[0], body.readInt32BE(1), text(body, 5)], [0, 24, RESTORED]);

  ClientConnection.pendingNames.clear();

  // Without a picker the typed one enters, or nobody.
  await refused(main);
  const { player } = await enter(alt);
  assert.equal(Accounts.key(player.getUsername()), Accounts.key(alt));
  await leave();

  // Both held: nobody to choose.
  ClientConnection.pendingNames.clear();
  fileFor(alt);
  await refused(main, "pw", LOGIN_FLAG_CHARACTER_SELECT);
});

test("a remembered login isn't used up by a refusal", async () => {
  const held = await account();
  const { token } = await enter(held, LOGIN_FLAG_REMEMBER);
  assert.ok(token);
  await leave();
  const file = fileFor(held);
  for (let i = 0; i < 3; i++) await refused(held, token, LOGIN_FLAG_TOKEN);
  script(file, "--dismiss");
  await enter(held, LOGIN_FLAG_TOKEN, token);
});

test("a remembered login isn't used up either when the account's other character is banned", async (t) => {
  withCharacters(t);
  const alt = `Alt${next++}`;
  const main = await account(alt);
  await enter(alt);
  await leave();
  const { token } = await enter(main, LOGIN_FLAG_REMEMBER);
  await leave();
  const file = fileFor(main);
  const banned = t.mock.method(PlayerPunishment, "banned", (name) => Accounts.key(name) === Accounts.key(alt));
  for (let i = 0; i < 3; i++) await refused(main, token, LOGIN_FLAG_TOKEN | LOGIN_FLAG_CHARACTER_SELECT);
  script(file, "--dismiss");
  await enter(main, LOGIN_FLAG_TOKEN | LOGIN_FLAG_CHARACTER_SELECT, token);
  await leave();
  // All banned and none with a file: the ban is what they are told.
  banned.mock.mockImplementation(() => true);
  assert.equal((await login(main, "pw", LOGIN_FLAG_CHARACTER_SELECT)).response.code, 4);
});

for (const [name, backend, recovery, paths, used] of BACKENDS) {
  test(`${name}: a character that was never stored can only be restored, and their password is the one in the file`, async (t) => {
    GameConstants.PLAYER_PERSISTENCE = backend();
    backend().opened();
    const held = `Fresh${next++}`;
    // Their first session, with nothing of it stored.
    const { player } = await enter(held);
    player.getInventory().resetItems();
    player.getInventory().adds(COINS, 700);
    const hash = player.getPasswordHashWithSalt();
    const save = JSON.parse(backend().savedText(held, "main") ?? JSON.stringify(PlayerSave.fromPlayer(player), backend().replacer.bind(backend())));
    await leave();
    await backend().delete(held);
    save.position.x = null;
    save.skills.level[3] = save.skills.maxLevel[0] = save.skills.experience[3] = null;
    save.inventory[0] = { id: COINS, amount: 700, meta: null };
    save.passwordHashWithSalt = hash;
    fs.rmSync(recovery, { recursive: true, force: true });
    const file = writeRecoveryFile(recovery, {
      backend: name.toLowerCase(), key: backend().saveKey(held, "main"), refusal: "test", omitted: [], base: null, skillCount: core.SkillManager.AMOUNT_OF_SKILLS, save,
    });
    backend().opened();

    assert.deepEqual((await login(held, "other")).response, { success: false, code: 3, message: "Invalid username or password." });
    await refused(held);
    assert.equal(DisplayNames.loginNameInUse(DisplayNames.key(held)), true);
    assert.throws(() => script(file, ...paths, "--dismiss"), /has no stored save.*can only be restored/);
    await refused(held);
    assert.deepEqual(unusedRecoveryFiles(recovery), [file]);

    // A damaged file is refused to everyone: there is no password in it to check.
    const whole = fs.readFileSync(file, "utf8");
    fs.writeFileSync(file, whole.slice(0, 600));
    assert.equal((await login(held)).response.code, 3);
    assert.throws(() => script(file, ...paths, "--dismiss"), /can only be restored/);
    fs.writeFileSync(file, whole);

    assert.throws(() => stopped(used, file, ...paths, "--apply"), /Add --repair/);
    stopped(used, file, ...paths, "--apply", "--repair");
    backend().opened();
    assert.equal((await login(held, "other")).response.code, 3);
    const again = (await enter(held)).player;
    assert.equal(again.getInventory().getAmount(COINS), 700);
    assert.equal(again.getHitpoints(), 10);
  });
}

test("a character that was never stored keeps the password in the file on their other profiles too", async () => {
  const held = await account();
  const save = JSON.parse(saves().savedText(held, "main"));
  await saves().delete(held);
  writeRecoveryFile(RECOVERY, {
    backend: "sqlite", key: saves().saveKey(held, "league"), refusal: "test", omitted: [], base: null, skillCount: core.SkillManager.AMOUNT_OF_SKILLS, save,
  });
  saves().opened();
  assert.equal((await login(held, "other")).response.code, 3);
  assert.equal(saves().exists(held), false);
  await enter(held);
  await leave();
  assert.equal((await login(held, "other")).response.code, 3, "theirs from now on");
});

test("with the Characters plugin off, a held character is refused at once, whatever else the account has", async () => {
  const main = await account(`Alt${next++}`);
  fileFor(main);
  await refused(main, "pw", LOGIN_FLAG_CHARACTER_SELECT);
});

test("an update of the state in a file touches only what it changes", () => {
  const broken = { id: LOGS, amount: null, meta: null };
  const raw = { inventory: [broken, broken], attributes: { a: { b: null, c: 1 } }, odd: null };
  const before = { inventory: [{ id: LOGS, amount: 0, meta: null }, { id: LOGS, amount: 0, meta: null }], attributes: { a: { b: 0, c: 1 }, gone: 1 }, odd: 0 };
  const after = { inventory: [{ id: -1, amount: 0, meta: null }, { id: LOGS, amount: 0, meta: null }], attributes: { a: { b: 0, c: 2 }, d: [1] }, odd: 0 };
  assert.deepEqual(withChanges(raw, before, after), {
    inventory: [{ id: -1, amount: 0, meta: null }, broken], attributes: { a: { b: null, c: 2 }, d: [1] }, odd: null,
  });
});

test("the hold is on the character, not on the name they show or their other profiles", async () => {
  const held = await account();
  const other = await account();
  DisplayNames.set(held, `Shown${next++}`, Date.now(), 0);
  fileFor(held);
  await refused(held);
  await enter(other);
  await leave();
  const league = await account();
  await saves().copyProfile(league, "main", "league");
  fileFor(league, { profile: "league" });
  await enter(league);
  await leave();
  assert.equal(saves().heldFromLogin(league, "league"), true);
  await assert.rejects(saves().copyProfile(league, "league", "hardcore"), /recovery file/);
  await assert.rejects(saves().copyProfile(league, "main", "league"), /recovery file/);
});

test("a first session that couldn't be saved is held too, and a bot isn't spawned from a held save", async () => {
  const file = fileFor("neverstored");
  assert.equal(saves().heldFromLogin("neverstored"), true);
  assert.equal((await login("neverstored")).response.code, 3, "a file without a password");
  assert.throws(() => script(file, "--dismiss"), /can only be restored/);
  const held = await account();
  fileFor(held);
  assert.equal(spawnBot(core, held, { x: 3205, y: 3225 }), null);
  assert.equal(World.getAddPlayerQueue().length, 0);
});

test("a damaged file holds its character when it says whose it is, and nobody otherwise", async () => {
  const [held, other] = [await account(), await account()];
  const file = fileFor(held);
  const whole = fs.readFileSync(file, "utf8");
  fs.writeFileSync(file, whole.slice(0, whole.length / 2));
  saves().opened();
  assert.ok(warned.some((line) => line.includes(`${key(held)} can't log in: their recovery file is damaged`)));
  await refused(held);
  await enter(other);
  await leave();
  script(file, "--dismiss");
  await enter(held);
  await leave();

  const lost = fileFor(other);
  fs.writeFileSync(lost, "{");
  // Not named by the server: someone's copy, or anything else.
  fs.writeFileSync(path.join(RECOVERY, "copy.json"), whole);
  warned.length = 0;
  saves().opened();
  assert.ok(warned.some((line) => line.includes("nobody is kept from logging in")));
  await enter(held);
  await leave();
  await enter(other);
  await leave();
  // Another backend's files are that one's.
  fs.rmSync(lost);
  fileFor(held, { backend: "json" });
  await enter(held);
});

test("a login looks at the character's own files only, and a file taken away by hand still holds them until the next start", async (t) => {
  const [held, other] = [await account(), await account()];
  const file = fileFor(held);
  const listed = t.mock.method(fs, "readdirSync");
  const looked = t.mock.method(fs, "existsSync");
  assert.equal(saves().heldFromLogin(other), false);
  assert.equal(looked.mock.callCount(), 0);
  assert.equal(saves().heldFromLogin(held), true);
  assert.equal(listed.mock.callCount(), 0);
  fs.rmSync(file);
  await refused(held);
  saves().opened();
  await enter(held);
});

test("a file dismissed while an update is written to it stays dismissed", async () => {
  const held = await account();
  const file = fileFor(held);
  const text = fs.readFileSync(file, "utf8");
  script(file, "--dismiss");
  fs.writeFileSync(file, text);
  assert.equal(saves().heldFromLogin(held), false);
  assert.deepEqual(unusedRecoveryFiles(RECOVERY), []);
  saves().opened();
  await enter(held);
});
