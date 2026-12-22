// Run after `yarn build`: node --test tests/shutdown-recovery.test.cjs
// A character whose save is refused doesn't stop the server from stopping: their unsaved progress goes in a recovery
// file, which scripts/recover-saves.mjs restores once (docs/player-saves.md). The real shutdown and both real backends.
process.env.DISABLE_PLAYER_BOTS = "1";
process.env.NODE_ENV = "test";
const assert = require("node:assert/strict");
const { spawnSync } = require("node:child_process");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const { after, afterEach, beforeEach, test } = require("node:test");
const directory = fs.mkdtempSync(path.join(os.tmpdir(), "tsps-recovery-"));
const DATABASE = path.join(directory, "players.sqlite");
process.env.PLAYER_SAVE_DATABASE_PATH = DATABASE;
process.env.PLAYER_SAVE_IMPORT_LEGACY_JSON = "0";
const { Server } = require("../dist/Server");
Server.installProductionPathResolver();
const { World } = require("../dist/game/World");
const { GameConstants } = require("../dist/game/GameConstants");
const { Player } = require("../dist/game/entity/impl/player/Player");
const { Accounts } = require("../dist/game/entity/impl/player/Accounts");
const { Item } = require("../dist/game/model/Item");
const { SkillManager } = require("../dist/game/content/skill/SkillManager");
const { PluginManager } = require("../dist/plugins/PluginManager");
const { JsonPlayerPersistence } = require("../plugins/persistence/JsonPlayerPersistence.plugin");
const { IndexedDbPlayerPersistence } = require("../plugins/persistence/IndexedDbPlayerPersistence.plugin");
const { readRecoveryFile, unusedRecoveryFiles, writeRecoveryFile } = require("../plugins/persistence/RecoveryFile");
JsonPlayerPersistence.SAVE_DIRECTORY = path.join(directory, "json", "characters");
IndexedDbPlayerPersistence.SAVE_DIRECTORY = path.join(directory, "browser", "characters");

function register(plugin) {
  let backend;
  require(plugin).register({ getSkillManager: () => SkillManager, setPlayerPersistence: (made) => { backend = made; }, log() {} });
  return backend;
}
const sqlite = register("../plugins/persistence/SqlitePlayerPersistence.plugin");
const json = register("../plugins/persistence/JsonPlayerPersistence.plugin");
const BACKENDS = [
  ["SQLite", sqlite, path.join(directory, "recovery"), ["--database", DATABASE], DATABASE],
  ["JSON", json, path.join(directory, "json", "recovery"), ["--characters", JsonPlayerPersistence.SAVE_DIRECTORY], JsonPlayerPersistence.SAVE_DIRECTORY],
];
const COINS = 995, WHIP = 4151;
let online = [], exit, errors, previous, next = 0;

beforeEach((t) => {
  previous = GameConstants.PLAYER_PERSISTENCE;
  online = [];
  exit = t.mock.method(process, "exit", () => {});
  errors = t.mock.method(console, "error", () => {});
  t.mock.method(World.getPlayers(), "forEach", (action) => online.forEach(action));
  t.mock.method(Accounts, "flush", () => {});
  t.mock.method(PluginManager, "emitServerShutdown", () => {});
});
afterEach(() => {
  Server.shuttingDown = false;
  GameConstants.PLAYER_PERSISTENCE.resumeSaves();
  GameConstants.PLAYER_PERSISTENCE = previous;
  for (const [, backend, recovery] of BACKENDS) {
    backend.failedWrites.clear();
    backend.unstored.clear();
    fs.rmSync(recovery, { recursive: true, force: true });
  }
});
after(async () => {
  const writer = sqlite.writer;
  sqlite.writer = null;
  await writer.terminate();
  sqlite.database.close();
  fs.rmSync(directory, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 });
});

function player(coins, name = `keeper${next++}`) {
  const p = new Player(null);
  p.setUsername(name);
  p.setPasswordHashWithSalt("stored:hash");
  p.setAttribute("login:tokens", [{ hash: "stored" }]);
  p.getInventory().setItem(0, new Item(COINS, coins));
  return p;
}
const set = (p, coins, slot = 0) => p.getInventory().setItem(slot, new Item(COINS, coins));
const coins = (backend, p) => backend.load(p.getUsername()).getInventory()[0].getAmount();
const logged = () => errors.mock.calls.map((call) => call.arguments.join(" ")).join("\n");

/** What is really stored, not what a login would get. */
const storedCoins = (backend, p) => JSON.parse(backend === sqlite ? sqlite.findSave.get(p.getUsername()).saveJson
  : fs.readFileSync(backend.resolveFilePath(p.getUsername()), "utf8")).inventory[0].amount;

/** Every write of this player fails until `end()`. */
function fullDisk(t, backend, p) {
  if (backend === sqlite) {
    const trigger = `full${next++}`;
    sqlite.database.exec(`CREATE TRIGGER ${trigger} BEFORE UPDATE ON player_saves WHEN NEW.username = '${p.getUsername()}' BEGIN SELECT RAISE(ABORT, 'disk full'); END`);
    return { end: () => sqlite.database.exec(`DROP TRIGGER ${trigger}`) };
  }
  const { rename } = fs.promises;
  const mock = t.mock.method(fs.promises, "rename", (from, to) => (to === backend.resolveFilePath(p.getUsername()) ? Promise.reject(new Error("disk full")) : rename(from, to)));
  return { end: () => mock.mock.restore() };
}

/** Someone with 100 coins stored who now has `now` and a second, broken stack; and a healthy player. Both online. */
async function world(backend, now = 700) {
  GameConstants.PLAYER_PERSISTENCE = backend;
  const [broken, healthy] = [player(100), player(1)];
  backend.save(broken, "autosave");
  backend.save(healthy, "autosave");
  await backend.flush();
  set(broken, now);
  broken.getInventory().setItem(1, new Item(WHIP, 1));
  set(broken, NaN, 2);
  set(healthy, 2);
  online = [broken, healthy];
  return { broken, healthy };
}

/** The server has stopped: nothing marks the saves as in use. */
async function recover(args, now) {
  for (const [, , , , saves] of BACKENDS) fs.rmSync(`${saves}.pid`, { force: true });
  const { run } = await import("../scripts/recover-saves.mjs");
  const log = [];
  try {
    return { ...run(args, { log: (line) => log.push(line), ...(now ? { now } : {}) }), log: log.join("\n") };
  } catch (error) {
    error.log = log.join("\n");
    throw error;
  }
}

for (const [name, backend, recovery, saves, inUse] of BACKENDS) {
  test(`${name}: a refused save goes in a recovery file, everyone else is saved, and the server stops`, async () => {
    const { broken, healthy } = await world(backend);
    broken.setAttribute("bank:note-withdrawal", true);
    await Server.gracefulShutdown("SIGTERM");
    assert.equal(exit.mock.callCount(), 1);
    assert.deepEqual([coins(backend, broken), coins(backend, healthy)], [100, 2]);

    const files = unusedRecoveryFiles(recovery);
    assert.equal(files.length, 1);
    assert.deepEqual(fs.readdirSync(recovery), [path.basename(files[0])], "no temporary file left");
    assert.equal(path.basename(files[0]).includes(broken.getUsername()), false);
    if (process.platform !== "win32") assert.equal(fs.statSync(files[0]).mode & 0o777, 0o600);
    const record = readRecoveryFile(files[0]);
    assert.equal(record.key, broken.getUsername());
    assert.deepEqual(record.save.inventory.slice(0, 3).map(({ id, amount }) => [id, amount]), [[COINS, 700], [WHIP, 1], [COINS, null]]);
    assert.equal(record.save.banks.__type, "Map");

    const line = logged().split("\n").find((entry) => entry.includes("COULD NOT BE SAVED"));
    assert.ok(line.includes(broken.getUsername()) && line.includes(files[0]));
    assert.equal(logged().includes("stored:hash"), false);

    const warn = [];
    const original = console.warn;
    console.warn = (...parts) => warn.push(parts.join(" "));
    try { backend.opened(); } finally { console.warn = original; }
    assert.equal(warn.length, 1);
    assert.ok(warn[0].includes(broken.getUsername()) && warn[0].includes(files[0]), "named at the next startup");
  });

  test(`${name}: a logout save refused earlier doesn't hold up later shutdowns, and is kept too`, async () => {
    const { broken, healthy } = await world(backend);
    try { broken.saveLast(); } catch { /* the JSON backend refuses at once */ }
    assert.equal(broken.hasLeftWorld(), true);
    await assert.rejects(backend.flush(broken));
    online = [healthy];
    // Their stored save is changed while they are away: the file follows on from the save before that.
    assert.equal(await backend.updateOffline(broken.getUsername(), (save) => save.getInventory()[0].setAmount(150)), true);
    await Server.gracefulShutdown("test");
    assert.equal(exit.mock.callCount(), 1);
    const [file] = unusedRecoveryFiles(recovery);
    assert.equal(readRecoveryFile(file).save.inventory[0].amount, 700);
    await assert.rejects(recover([file, ...saves, "--apply", "--repair"]), /has changed since/);
    assert.equal(coins(backend, broken), 150);
  });

  test(`${name}: a value a save has no form for is left out of the file and named`, async () => {
    const { broken } = await world(backend);
    set(broken, 5, 2);
    broken.getInventory().getItems()[0].meta = { charges: 7n, kept: 1 };
    await Server.gracefulShutdown("test");
    assert.equal(exit.mock.callCount(), 1);
    const [file] = unusedRecoveryFiles(recovery);
    const record = readRecoveryFile(file);
    assert.deepEqual(record.omitted, ["inventory.0.meta.charges (bigint)"]);
    assert.deepEqual(record.save.inventory[0].meta, { kept: 1 });
    const shown = await recover([file, ...saves]);
    assert.match(shown.log, /left out of the file: inventory\.0\.meta\.charges/);
    assert.equal(shown.repairs, 0);
  });

  test(`${name}: a disk failure still cancels, with or without a refused save, and leaves no recovery file`, async (t) => {
    for (const refused of [true, false]) {
      const { broken, healthy } = await world(backend);
      if (!refused) online = [healthy];
      const trigger = `cut${next}`;
      const fsp = fs.promises;
      const rename = fsp.rename;
      if (backend === sqlite) {
        sqlite.database.exec(`CREATE TRIGGER ${trigger} BEFORE UPDATE ON player_saves WHEN NEW.username = '${healthy.getUsername()}' BEGIN SELECT RAISE(ABORT, 'disk full'); END`);
      } else {
        t.mock.method(fsp, "rename", (from, to) => (to === json.resolveFilePath(healthy.getUsername()) ? Promise.reject(new Error("disk full")) : rename(from, to)));
      }
      const cancelled = [];
      await Server.gracefulShutdown("test", "exit", { onCancelled: (reason) => cancelled.push(reason) });
      assert.match(cancelled.join(), /disk full/);
      assert.equal(exit.mock.callCount(), 0);
      assert.equal(Server.isShuttingDown(), false);
      assert.deepEqual(unusedRecoveryFiles(recovery), []);
      if (backend === sqlite) sqlite.database.exec(`DROP TRIGGER ${trigger}`);
      else fsp.rename = rename;
      backend.failedWrites.clear();
      backend.unstored.clear();
      assert.ok(broken);
    }
  });

  test(`${name}: a logout save the disk failed is what a login reads, and is written at the shutdown`, async (t) => {
    const { healthy } = await world(backend);
    online = [];
    let full = fullDisk(t, backend, healthy);
    set(healthy, 60);
    healthy.saveLast();
    await assert.rejects(backend.flush(healthy), /disk full/);
    if (backend === json) assert.deepEqual(fs.readdirSync(JsonPlayerPersistence.SAVE_DIRECTORY).filter((file) => file.endsWith(".tmp")), []);
    assert.equal(coins(backend, healthy), 60);
    assert.equal(backend.exists(healthy.getUsername()), true);

    const cancelled = [];
    await Server.gracefulShutdown("test", "exit", { onCancelled: (reason) => cancelled.push(reason) });
    assert.match(cancelled.join(), /disk full/, "still full: nothing may be lost");
    assert.equal(exit.mock.callCount(), 0);
    assert.equal(coins(backend, healthy), 60);

    full.end();
    await Server.gracefulShutdown("test");
    assert.equal(exit.mock.callCount(), 1);
    assert.equal(storedCoins(backend, healthy), 60);
    assert.deepEqual([backend.unstored.size, backend.failedWrites.size], [0, 0]);
    if (backend === sqlite) assert.equal(sqlite.listSnapshots(healthy.getUsername())[0].reason, "logout");
  });

  test(`${name}: a save the disk failed is never written over a newer one`, async (t) => {
    const { healthy } = await world(backend);
    const full = fullDisk(t, backend, healthy);
    set(healthy, 60);
    backend.save(healthy, "autosave");
    await assert.rejects(backend.flush(healthy), /disk full/);
    // An update that fails too is its caller's: what the player has stays as it was.
    await assert.rejects(backend.updateOffline(healthy.getUsername(), (save) => save.getInventory()[0].setAmount(61)), /disk full/);
    assert.equal(coins(backend, healthy), 60);
    full.end();
    // One that is stored follows on from it.
    await backend.updateOffline(healthy.getUsername(), (save) => save.getInventory()[0].setAmount(save.getInventory()[0].getAmount() + 5));
    assert.equal(storedCoins(backend, healthy), 65);
    online = [];
    await Server.gracefulShutdown("test");
    assert.equal(exit.mock.callCount(), 1);
    assert.equal(storedCoins(backend, healthy), 65);
  });

  test(`${name}: with an earlier save the disk failed and a later one refused, both are kept`, async (t) => {
    const { healthy: p } = await world(backend);
    const full = fullDisk(t, backend, p);
    set(p, 60);
    backend.save(p, "autosave");
    await assert.rejects(backend.flush(p), /disk full/);
    full.end();
    set(p, 70);
    set(p, NaN, 2);
    online = [p];
    await Server.gracefulShutdown("test");
    assert.equal(exit.mock.callCount(), 1);
    assert.equal(storedCoins(backend, p), 60);
    const [file] = unusedRecoveryFiles(recovery);
    assert.equal(readRecoveryFile(file).save.inventory[0].amount, 70);
    assert.equal((await recover([file, ...saves, "--apply", "--repair"])).restored, true, "it follows on from the stored one");
  });

  test(`${name}: a recovery file that can't be written, or a later step that fails, cancels and leaves none`, async (t) => {
    const { broken, healthy } = await world(backend);
    const second = player(NaN);
    online = [broken, second, healthy];
    const renameSync = fs.renameSync;
    let renames = 0;
    const failing = t.mock.method(fs, "renameSync", (...args) => {
      if (++renames === 2) throw new Error("disk full");
      return renameSync(...args);
    });
    const cancelled = [];
    const options = { onCancelled: (reason) => cancelled.push(reason) };
    await Server.gracefulShutdown("test", "exit", options);
    failing.mock.restore();
    assert.equal(renames, 2);
    assert.deepEqual([exit.mock.callCount(), fs.readdirSync(recovery)], [0, []]);

    await Server.gracefulShutdown("test", "exit", { ...options, afterPersist() {
      assert.equal(unusedRecoveryFiles(recovery).length, 2);
      throw new Error("hook failed");
    } });
    assert.deepEqual([exit.mock.callCount(), fs.readdirSync(recovery)], [0, []]);
    assert.match(cancelled.join(), /disk full.*hook failed/);

    // A file another program holds open stays, but not the world with it.
    const rmSync = fs.rmSync;
    const locked = t.mock.method(fs, "rmSync", (file, ...rest) => {
      if (String(file).endsWith(".json")) throw new Error("EBUSY");
      return rmSync(file, ...rest);
    });
    cancelled.length = 0;
    await Server.gracefulShutdown("test", "exit", { ...options, afterPersist() { throw new Error("hook failed"); } });
    locked.mock.restore();
    assert.deepEqual([exit.mock.callCount(), Server.isShuttingDown(), cancelled.length], [0, false, 1]);
    const left = unusedRecoveryFiles(recovery);
    assert.equal(left.length, 2);
    for (const file of left) {
      assert.ok(logged().includes(`${file} could not be removed`));
      fs.rmSync(file);
    }

    await Server.gracefulShutdown("test", "exit", options);
    assert.equal(exit.mock.callCount(), 1);
    assert.equal(unusedRecoveryFiles(recovery).length, 2, "one each");
  });

  test(`${name}: a recovery file is shown, restored once, and never twice`, async () => {
    const { broken } = await world(backend);
    // They have another password and remembered login by then, neither stored.
    broken.setPasswordHashWithSalt("unsaved:hash");
    broken.setAttribute("login:tokens", [{ hash: "unsaved" }]);
    await Server.gracefulShutdown("test");
    const [file] = unusedRecoveryFiles(recovery);
    assert.equal(readRecoveryFile(file).save.passwordHashWithSalt, "unsaved:hash");
    const listed = await recover(saves);
    assert.ok(listed.files.includes(file));

    fs.writeFileSync(`${inUse}.pid`, String(process.pid));
    const { run } = await import("../scripts/recover-saves.mjs");
    assert.throws(() => run([file, ...saves, "--apply", "--repair"], { log() {} }), /Stop it first/);

    const shown = await recover([file, ...saves]);
    assert.deepEqual([shown.restored, shown.newer, shown.repairs], [false, false, 1]);
    assert.match(shown.log, /needs --repair: inventory slot 3 \(item 995, amount \?\) is emptied/);
    assert.match(shown.log, /inventory item 995: 100 -> 700/);
    assert.match(shown.log, /inventory item 4151: 0 -> 1/);
    assert.equal(shown.log.includes("stored:hash"), false);
    await assert.rejects(recover([file, ...saves, "--apply"]), /Add --repair/);
    assert.equal(coins(backend, broken), 100, "nothing changed yet");

    const done = await recover([file, ...saves, "--apply", "--repair"]);
    assert.equal(done.restored, true);
    assert.ok(fs.existsSync(done.backup));
    const loaded = new Player(null);
    backend.load(broken.getUsername()).applyToPlayer(loaded);
    assert.deepEqual([loaded.getInventory().getAmount(COINS), loaded.getInventory().getAmount(WHIP)], [700, 1]);
    assert.equal(loaded.getPasswordHashWithSalt(), "stored:hash");
    assert.deepEqual(backend.load(broken.getUsername()).attributes["login:tokens"], [{ hash: "stored" }]);
    if (backend === sqlite) {
      assert.deepEqual(sqlite.listSnapshots(broken.getUsername()).slice(0, 2).map(({ reason }) => reason).sort(), ["autosave", "recovery"]);
    } else {
      assert.equal(JSON.parse(fs.readFileSync(done.backup, "utf8")).inventory[0].amount, 100);
    }

    assert.deepEqual(unusedRecoveryFiles(recovery), []);
    await assert.rejects(recover([done.used, ...saves, "--apply", "--repair"]), /restored already/);
    fs.copyFileSync(done.used, file);
    await assert.rejects(recover([file, ...saves, "--apply", "--repair"]), /has changed since/, "nor from a copy");
    assert.equal(coins(backend, broken), 700);
  });

  test(`${name}: a character who has played on isn't restored over`, async () => {
    const { broken } = await world(backend);
    await Server.gracefulShutdown("test");
    const [file] = unusedRecoveryFiles(recovery);
    Server.shuttingDown = false;
    backend.resumeSaves();
    const again = player(1, broken.getUsername());
    backend.load(broken.getUsername()).applyToPlayer(again);
    set(again, 40);
    backend.save(again, "logout");
    await backend.flush();
    await assert.rejects(recover([file, ...saves, "--apply", "--repair"]), (error) => /has changed since/.test(error.message) && /995: 40 -> 700/.test(error.log));
    assert.equal(coins(backend, broken), 40);
    assert.deepEqual(unusedRecoveryFiles(recovery), [file], "still there to look at");
    const forced = await recover([file, ...saves, "--apply", "--repair", "--force"]);
    assert.equal(forced.restored, true);
    assert.equal(coins(backend, broken), 700);
  });
}

test("a file doesn't follow on from an offline update sent before the refusal was known", async (t) => {
  GameConstants.PLAYER_PERSISTENCE = sqlite;
  const p = player(100);
  sqlite.save(p, "autosave");
  await sqlite.flush();
  const answers = [];
  const onWritten = sqlite.onWritten.bind(sqlite);
  const held = t.mock.method(sqlite, "onWritten", (answer) => answers.push(answer));
  set(p, 700);
  p.getLocation().setX(NaN); // loading puts a position right, so the update below is stored
  p.saveLast();
  const update = sqlite.updateOffline(p.getUsername(), (save) => save.getInventory()[0].setAmount(150));
  while (answers.length < 2) await new Promise((resolve) => setTimeout(resolve, 5));
  held.mock.restore();
  answers.forEach(onWritten);
  assert.equal(await update, true);
  await Server.gracefulShutdown("test");
  assert.equal(exit.mock.callCount(), 1);
  const [file] = unusedRecoveryFiles(BACKENDS[0][2]);
  await assert.rejects(recover([file, "--database", DATABASE, "--apply", "--repair"]), /has changed since/);
  assert.equal(coins(sqlite, p), 150);
});

for (const [name, backend, recovery, saves, inUse] of BACKENDS) {
  test(`${name}: a server started while the script copies the saves is noticed before anything is written`, async () => {
    const { broken } = await world(backend);
    await Server.gracefulShutdown("test");
    const [file] = unusedRecoveryFiles(recovery);
    for (const [, , , , used] of BACKENDS) fs.rmSync(`${used}.pid`, { force: true });
    const { run } = await import("../scripts/recover-saves.mjs");
    const kill = process.kill;
    process.kill = (pid, signal) => (signal === 0 ? true : kill.call(process, pid, signal));
    const readFileSync = fs.readFileSync;
    // The first two looks find no server; the one after the copy does.
    let looks = 0;
    fs.readFileSync = (target, ...rest) => (target === `${inUse}.pid` && ++looks > 2 ? "4242" : readFileSync(target, ...rest));
    try {
      assert.throws(() => run([file, ...saves, "--apply", "--repair"], { log() {} }), /pid 4242.*Stop it first/);
    } finally {
      fs.readFileSync = readFileSync;
      process.kill = kill;
    }
    assert.equal(looks, 3);
    assert.equal(coins(backend, broken), 100);
    assert.deepEqual(unusedRecoveryFiles(recovery), [file]);
  });
}

test("a character with no stored save is added", async () => {
  GameConstants.PLAYER_PERSISTENCE = sqlite;
  const fresh = player(9);
  set(fresh, NaN, 1);
  online = [fresh];
  await Server.gracefulShutdown("test");
  const [file] = unusedRecoveryFiles(BACKENDS[0][2]);
  assert.equal(readRecoveryFile(file).base, null);
  assert.equal((await recover([file, "--database", DATABASE, "--apply", "--repair"])).restored, true);
  assert.equal(coins(sqlite, fresh), 9);
});

test("a file that is cut short, changed or for an odd name is refused", () => {
  const folder = path.join(directory, "odd");
  const record = { backend: "json", key: "someone", refusal: "x", omitted: [], base: null, skillCount: 1, save: { inventory: [] } };
  const file = writeRecoveryFile(folder, record);
  const text = fs.readFileSync(file, "utf8");
  assert.equal(readRecoveryFile(file).key, "someone");
  fs.writeFileSync(file, text.slice(0, -20));
  assert.throws(() => readRecoveryFile(file), /can't be read/);
  fs.writeFileSync(file, text.replace("someone", "another"));
  assert.throws(() => readRecoveryFile(file), /was changed/);
  for (const key of ["../someone", "a/b", "C:\\x", ""]) assert.throws(() => writeRecoveryFile(folder, { ...record, key }), /Not a save key/);
  assert.equal(fs.readdirSync(folder).length, 1);
});

test("two players whose trade the disk failed are stored together at the shutdown", async (t) => {
  GameConstants.PLAYER_PERSISTENCE = sqlite;
  const [a, b, c, d] = [1, 1, 1, 1].map((amount) => player(amount));
  for (const p of [a, b, c, d]) sqlite.save(p, "autosave");
  await sqlite.flush();
  const full = fullDisk(t, sqlite, b);
  const other = fullDisk(t, sqlite, d);
  for (const p of [a, b, c, d]) set(p, 2);
  sqlite.saveTogether([a, b], "trade");
  sqlite.saveTogether([c, d], "trade");
  await assert.rejects(sqlite.flush(), /disk full/);
  assert.deepEqual([a, b].map((p) => storedCoins(sqlite, p)), [1, 1]);
  full.end();
  other.end();
  const sent = t.mock.method(sqlite.writer, "postMessage");
  await Server.gracefulShutdown("test");
  assert.equal(exit.mock.callCount(), 1);
  assert.deepEqual([a, b, c, d].map((p) => storedCoins(sqlite, p)), [2, 2, 2, 2]);
  assert.deepEqual(sent.mock.calls.map((call) => call.arguments[0].players.map(({ username }) => username)), [[a, b], [c, d]].map((group) => group.map((p) => p.getUsername())));
});

test("players whose trade the disk failed are only stored together, whoever saves first", async (t) => {
  GameConstants.PLAYER_PERSISTENCE = sqlite;
  const [a, b, c] = [player(1), player(1), player(1)];
  for (const p of [a, b, c]) sqlite.save(p, "autosave");
  await sqlite.flush();
  const both = () => [a, b, c].map((p) => storedCoins(sqlite, p));
  const attempt = async (...save) => {
    save[0]();
    await sqlite.flush().catch(() => {});
    return both();
  };
  const full = fullDisk(t, sqlite, b);
  set(a, 2);
  set(b, 2);
  assert.deepEqual(await attempt(() => sqlite.saveTogether([a, b], "trade")), [1, 1, 1]);
  set(a, 3);
  assert.deepEqual(await attempt(() => sqlite.save(a, "autosave")), [1, 1, 1], "not one side alone");
  // Traded on: the third joins them.
  set(a, 4);
  set(c, 4);
  assert.deepEqual(await attempt(() => sqlite.saveTogether([a, c], "trade")), [1, 1, 1]);
  // One whose own save is refused doesn't make the others' refused.
  t.mock.method(console, "error", () => {});
  const bad = player(NaN, c.getUsername());
  await attempt(() => sqlite.save(bad, "autosave"));
  assert.deepEqual([a, b, c].map((p) => Boolean(sqlite.failedWrites.get(p.getUsername()).unsaved)), [false, false, true]);
  full.end();
  set(c, 5);
  assert.deepEqual(await attempt(() => sqlite.save(c, "logout")), [4, 2, 5], "each with their newest");
  assert.deepEqual([sqlite.unstored.size, sqlite.failedWrites.size], [0, 0]);
  const sent = t.mock.method(sqlite.writer, "postMessage");
  set(a, 6);
  assert.deepEqual(await attempt(() => sqlite.save(a, "logout")), [6, 2, 5]);
  assert.equal(sent.mock.calls[0].arguments[0].players.length, 1, "on their own again");

  // Saves sent before the trade's answer is back, and two in a row once the disk works.
  const again = [a, b].map((p) => fullDisk(t, sqlite, p));
  set(a, 7);
  set(b, 7);
  assert.deepEqual(await attempt(() => {
    sqlite.saveTogether([a, b], "trade");
    sqlite.save(a, "autosave");
  }), [6, 2, 5]);
  for (const each of again) each.end();
  set(a, 8);
  assert.deepEqual(await attempt(() => sqlite.save(a, "autosave")), [8, 7, 5]);
  const last = fullDisk(t, sqlite, b);
  set(a, 9);
  set(b, 9);
  await attempt(() => sqlite.saveTogether([a, b], "trade"));
  last.end();
  set(b, 10);
  assert.deepEqual(await attempt(() => {
    sqlite.save(b, "autosave");
    sqlite.save(a, "autosave");
  }), [9, 10, 5], "the newest of each, sent already or not");
});

test("a save made before the trade's answer is back is stored with both sides, or not at all", async (t) => {
  GameConstants.PLAYER_PERSISTENCE = sqlite;
  const [a, b] = [player(1), player(1)];
  for (const p of [a, b]) sqlite.save(p, "autosave");
  await sqlite.flush();
  sqlite.database.exec("CREATE TRIGGER once BEFORE UPDATE ON player_saves WHEN NEW.updated_at = 'failing' BEGIN SELECT RAISE(ABORT, 'disk full'); END");
  try {
    const post = sqlite.writer.postMessage.bind(sqlite.writer);
    const sent = t.mock.method(sqlite.writer, "postMessage", (message) => post(sent.mock.callCount() === 0 ? { ...message, savedAt: "failing" } : message));
    for (const p of [a, b]) set(p, 2);
    sqlite.saveTogether([a, b], "trade");
    set(a, 3);
    sqlite.save(a, "autosave");
    await sqlite.flush();
    assert.equal(sent.mock.callCount(), 2);
    assert.deepEqual([a, b].map((p) => storedCoins(sqlite, p)), [3, 2]);
    assert.deepEqual([sqlite.unstored.size, sqlite.failedWrites.size], [0, 0]);
  } finally {
    sqlite.database.exec("DROP TRIGGER once");
  }
});

for (const brokenFirst of [true, false]) {
  test(`a trade the disk failed is stored whole at a shutdown though one side's save is refused since (${brokenFirst ? "that one" : "the other"} saved first)`, async (t) => {
    GameConstants.PLAYER_PERSISTENCE = sqlite;
    const [broken, healthy] = [player(1), player(1)];
    for (const p of [broken, healthy]) sqlite.save(p, "autosave");
    await sqlite.flush();
    const full = fullDisk(t, sqlite, healthy);
    for (const p of [broken, healthy]) set(p, 2);
    sqlite.saveTogether([broken, healthy], "trade");
    await assert.rejects(sqlite.flush(), /disk full/);
    full.end();
    set(broken, NaN, 1);
    set(broken, 3);
    set(healthy, 3);
    online = brokenFirst ? [broken, healthy] : [healthy, broken];
    await Server.gracefulShutdown("test");
    assert.equal(exit.mock.callCount(), 1);
    assert.deepEqual([broken, healthy].map((p) => storedCoins(sqlite, p)), [2, 3], "the traded state of one, the last of the other");
    const files = unusedRecoveryFiles(BACKENDS[0][2]);
    assert.deepEqual(files.map((file) => readRecoveryFile(file).key), [broken.getUsername()]);
    // It follows on from what is stored now.
    assert.equal((await recover([files[0], ...BACKENDS[0][3], "--apply", "--repair"])).restored, true);
    assert.equal(storedCoins(sqlite, broken), 3);
  });
}

test("one whose save was refused only for a partner's waits until theirs is stored", async (t) => {
  GameConstants.PLAYER_PERSISTENCE = sqlite;
  const [broken, healthy, third] = [player(1), player(1), player(1)];
  for (const p of [broken, healthy, third]) sqlite.save(p, "autosave");
  await sqlite.flush();
  const full = fullDisk(t, sqlite, healthy);
  for (const p of [broken, healthy]) set(p, 2);
  sqlite.saveTogether([broken, healthy], "trade");
  await assert.rejects(sqlite.flush(), /disk full/);
  full.end();
  set(broken, NaN);
  sqlite.save(broken, "autosave");
  for (const p of [healthy, third]) set(p, 5);
  sqlite.saveTogether([healthy, third], "trade");
  await sqlite.flush(healthy);
  assert.deepEqual([broken, healthy, third].map((p) => storedCoins(sqlite, p)), [2, 5, 5], "that trade is whole too");
  await assert.rejects(sqlite.flush(broken), /finite number/);
  assert.deepEqual([...sqlite.failedWrites.keys()], [broken.getUsername()]);
  assert.equal(sqlite.unstored.size, 0);
});

test("deleting a character doesn't depend on a partner's save", async (t) => {
  GameConstants.PLAYER_PERSISTENCE = sqlite;
  const [broken, healthy] = [player(1), player(1)];
  for (const p of [broken, healthy]) sqlite.save(p, "autosave");
  await sqlite.flush();
  const full = fullDisk(t, sqlite, healthy);
  sqlite.saveTogether([broken, healthy], "trade");
  await assert.rejects(sqlite.flush(), /disk full/);
  full.end();
  set(broken, NaN);
  sqlite.save(broken, "autosave");
  await sqlite.delete(healthy.getUsername());
  assert.equal(sqlite.exists(healthy.getUsername()), false);
});

test("a trade held up by a third player's refused save stays whole when one side is refused next", async (t) => {
  GameConstants.PLAYER_PERSISTENCE = sqlite;
  const [a, b, third] = [player(10), player(10), player(10)];
  for (const p of [a, b, third]) sqlite.save(p, "autosave");
  await sqlite.flush();
  const full = fullDisk(t, sqlite, b);
  sqlite.saveTogether([b, third], "trade");
  await assert.rejects(sqlite.flush(), /disk full/);
  full.end();
  set(third, NaN);
  sqlite.save(third, "autosave");
  set(a, 3);
  set(b, 17);
  sqlite.saveTogether([a, b], "trade");
  set(b, NaN, 1);
  sqlite.save(b, "autosave");
  await assert.rejects(sqlite.flush(), /finite number/);
  assert.deepEqual([a, b, third].map((p) => storedCoins(sqlite, p)), [3, 17, 10]);
});

test("what a refused save held stays unsaved while the state before it is stored with a partner's", async (t) => {
  GameConstants.PLAYER_PERSISTENCE = sqlite;
  const [broken, healthy] = [player(1), player(1)];
  for (const p of [broken, healthy]) sqlite.save(p, "autosave");
  await sqlite.flush();
  const full = fullDisk(t, sqlite, healthy);
  for (const p of [broken, healthy]) set(p, 2);
  sqlite.saveTogether([broken, healthy], "trade");
  await assert.rejects(sqlite.flush(), /disk full/);
  full.end();
  set(broken, 3);
  set(broken, NaN, 1);
  sqlite.save(broken, "autosave");
  // The trade is on its way again as the healthy one saves once more.
  const { onWritten } = sqlite;
  sqlite.onWritten = (answer) => {
    delete sqlite.onWritten;
    onWritten.call(sqlite, answer);
    set(healthy, 4);
    sqlite.save(healthy, "autosave");
  };
  await sqlite.flush().catch(() => {});
  assert.deepEqual([broken, healthy].map((p) => storedCoins(sqlite, p)), [2, 4]);
  assert.equal(JSON.parse(sqlite.failedWrites.get(broken.getUsername()).unsaved.json).inventory[0].amount, 3);
});

test("a trade with a side that can't be stored is stored on neither", async () => {
  GameConstants.PLAYER_PERSISTENCE = sqlite;
  const [broken, healthy] = [player(1), player(1)];
  for (const p of [broken, healthy]) sqlite.save(p, "autosave");
  await sqlite.flush();
  set(broken, NaN);
  set(healthy, 2);
  sqlite.saveTogether([broken, healthy], "trade");
  await assert.rejects(sqlite.flush(), /finite number/);
  assert.equal(storedCoins(sqlite, healthy), 1);
  assert.equal(sqlite.failedWrites.size, 2);
});

test("a database that is full reports that, stores nothing of the write, and saves again once there is room", () => {
  const { DatabaseSync } = require("node:sqlite");
  const { createWriter } = require("../plugins/persistence/SaveWorker.SqlitePlayerPersistence");
  const database = new DatabaseSync(path.join(directory, "full.sqlite"));
  try {
    database.exec("PRAGMA journal_mode = WAL; CREATE TABLE player_saves (username TEXT PRIMARY KEY, save_json TEXT NOT NULL, updated_at TEXT NOT NULL)");
    const write = createWriter(database, SkillManager.AMOUNT_OF_SKILLS);
    const message = (seq, p, padding = "") => ({ seq, savedAt: "x", players: [{ username: p.getUsername(), writes: [{ kind: "row", json: sqlite.serialize(p) + padding }] }] });
    const [a, b] = [player(1), player(1)];
    assert.equal(write(message(1, a)).ok, true);
    const { page_count: pages } = database.prepare("PRAGMA page_count").get();
    database.exec(`PRAGMA max_page_count = ${pages + 4}`);
    const answers = write.all([message(2, a), message(3, b, " ".repeat(200_000)), message(4, a)]);
    assert.deepEqual(answers.map(({ seq, ok }) => [seq, ok]), [[2, false], [3, false], [4, false]]);
    for (const { error } of answers) assert.match(error, /full/);
    assert.equal(database.prepare("SELECT count(*) AS n FROM player_saves").get().n, 1);
    database.exec("PRAGMA max_page_count = 1000000");
    assert.equal(write(message(5, b, " ".repeat(200_000))).ok, true);
  } finally {
    database.close();
  }
});

test("saves sent again after the writer died are stored in one go, a failed one left out", async () => {
  const { DatabaseSync } = require("node:sqlite");
  const { createWriter } = require("../plugins/persistence/SaveWorker.SqlitePlayerPersistence");
  const file = path.join(directory, "resent.sqlite");
  const [database, reader] = [new DatabaseSync(file), new DatabaseSync(file)];
  try {
    database.exec("PRAGMA journal_mode = WAL; CREATE TABLE player_saves (username TEXT PRIMARY KEY, save_json TEXT NOT NULL, updated_at TEXT NOT NULL)");
    const write = createWriter(database, SkillManager.AMOUNT_OF_SKILLS);
    const row = (p, amount) => {
      set(p, amount);
      return { username: p.getUsername(), writes: [{ kind: "row", json: sqlite.serialize(p) }] };
    };
    const [a, b] = [player(0), player(0)];
    const messages = [
      { seq: 1, savedAt: "x", players: [row(a, 1), row(b, 1)] },
      { seq: 2, savedAt: "x", players: [{ username: "bad", writes: [{ kind: "row", json: "{}" }] }] },
      { seq: 3, savedAt: "x", players: [row(a, 2)] },
    ];
    const seen = [];
    const read = () => reader.prepare("SELECT save_json AS json FROM player_saves ORDER BY username").all().map(({ json }) => JSON.parse(json).inventory[0].amount);
    write.all(messages);
    assert.deepEqual(read(), [2, 1]);
    database.function("look", () => { seen.push(read().join()); return 0; });
    database.exec("CREATE TEMP TRIGGER watch AFTER UPDATE ON main.player_saves BEGIN SELECT look(); END");
    assert.deepEqual(write.all(messages).map(({ seq, ok, refused }) => [seq, ok, Boolean(refused)]), [[1, true, false], [2, false, true], [3, true, false]]);
    assert.deepEqual([...new Set(seen)], ["2,1"], "the older save is never seen");
    assert.deepEqual(read(), [2, 1]);
  } finally {
    database.close();
    reader.close();
  }

  GameConstants.PLAYER_PERSISTENCE = sqlite;
  const [c, d] = [player(1), player(1)];
  const old = sqlite.writer;
  const posted = [];
  const start = sqlite.startWriter.bind(sqlite);
  sqlite.startWriter = () => { start(); const post = sqlite.writer.postMessage.bind(sqlite.writer); sqlite.writer.postMessage = (message) => { posted.push(message); post(message); }; };
  try {
    sqlite.save(c, "logout");
    sqlite.save(d, "logout");
    await old.terminate();
    await sqlite.flush();
  } finally {
    delete sqlite.startWriter;
  }
  assert.ok(posted.length <= 1 && posted.every((message) => message.resent), "one message, if they weren't answered yet");
  assert.deepEqual([c, d].map((p) => storedCoins(sqlite, p)), [1, 1]);
});

test("a writer that gave up is started once more by the shutdown", async () => {
  GameConstants.PLAYER_PERSISTENCE = sqlite;
  const p = player(5);
  sqlite.writerFailures = 2;
  sqlite.save(p, "logout");
  await sqlite.writer.terminate();
  assert.equal(sqlite.writer, null);
  await Server.gracefulShutdown("test");
  assert.equal(exit.mock.callCount(), 1);
  assert.equal(storedCoins(sqlite, p), 5);
});

test("the browser backend has no recovery files: a refused save still cancels", async () => {
  const browser = GameConstants.PLAYER_PERSISTENCE = new IndexedDbPlayerPersistence();
  online = [player(NaN)];
  await Server.gracefulShutdown("test");
  assert.equal(exit.mock.callCount(), 0);
  assert.equal(fs.existsSync(path.join(directory, "browser", "recovery")), false);
  browser.failedWrites.clear();
});

test("both scripts run through a linked folder", () => {
  const link = path.join(directory, "linked");
  fs.symlinkSync(path.join(__dirname, "../scripts"), link, "junction");
  const script = (name, ...args) => spawnSync(process.execPath, [path.join(link, name), "--database", DATABASE, ...args], { encoding: "utf8", timeout: 30_000 });
  assert.match(script("recover-saves.mjs", "--characters", JsonPlayerPersistence.SAVE_DIRECTORY).stdout, /0 recovery file\(s\)/);
  assert.match(script("rollback-saves.mjs").stderr, /--before <time> is required/);
});

test("the script runs from the command line", () => {
  const run = spawnSync(process.execPath, [path.join(__dirname, "../scripts/recover-saves.mjs"), "--database", DATABASE, "--characters", JsonPlayerPersistence.SAVE_DIRECTORY], { encoding: "utf8", timeout: 30_000 });
  assert.match(run.stdout, /0 recovery file\(s\) neither restored nor dismissed/, run.stderr);
  assert.equal(spawnSync(process.execPath, [path.join(__dirname, "../scripts/recover-saves.mjs"), "missing.json"], { encoding: "utf8", timeout: 30_000 }).status, 1);
});
