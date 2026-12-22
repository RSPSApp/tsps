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
      assert.ok(broken);
    }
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

test("the browser backend has no recovery files: a refused save still cancels", async () => {
  const browser = GameConstants.PLAYER_PERSISTENCE = new IndexedDbPlayerPersistence();
  online = [player(NaN)];
  await Server.gracefulShutdown("test");
  assert.equal(exit.mock.callCount(), 0);
  assert.equal(fs.existsSync(path.join(directory, "browser", "recovery")), false);
  browser.failedWrites.clear();
});

test("the script runs from the command line", () => {
  const run = spawnSync(process.execPath, [path.join(__dirname, "../scripts/recover-saves.mjs"), "--database", DATABASE, "--characters", JsonPlayerPersistence.SAVE_DIRECTORY], { encoding: "utf8", timeout: 30_000 });
  assert.match(run.stdout, /0 recovery file\(s\) not restored yet/, run.stderr);
  assert.equal(spawnSync(process.execPath, [path.join(__dirname, "../scripts/recover-saves.mjs"), "missing.json"], { encoding: "utf8", timeout: 30_000 }).status, 1);
});
