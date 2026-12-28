// Run after `yarn build`: node --test tests/save-database-open-wait.test.cjs
// Another process holds the save database while the server opens it: a short hold is waited out, and one that outlasts
// the wait stops the startup instead of running a world without those saves.
const assert = require("node:assert/strict");
const { spawn, spawnSync } = require("node:child_process");
const { once } = require("node:events");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const { after, test } = require("node:test");
const { Worker } = require("node:worker_threads");

const directory = fs.mkdtempSync(path.join(os.tmpdir(), "tsps-open-wait-"));
const DATABASE = path.join(directory, "players.sqlite");
process.env.PLAYER_SAVE_DATABASE_PATH = DATABASE;
process.env.PLAYER_SAVE_IMPORT_LEGACY_JSON = "0";
const { Server } = require("../dist/Server");
Server.installProductionPathResolver();
const { GameConstants } = require("../dist/game/GameConstants");
const { SkillManager } = require("../dist/game/content/skill/SkillManager");
const { PluginManager } = require("../dist/plugins/PluginManager");
const { SqlitePlayerPersistence } = require("../plugins/persistence/SqlitePlayerPersistence.plugin");

const PERSISTENCE = path.join(__dirname, "..", "plugins", "persistence");
const HOLD = `
  const database = new (require("node:sqlite").DatabaseSync)(process.argv[1]);
  database.exec("PRAGMA busy_timeout = 5000; PRAGMA locking_mode = EXCLUSIVE; BEGIN EXCLUSIVE");
  console.log("held");
  setTimeout(() => database.close(), Number(process.argv[2]));
`;
const holders = [];
after(() => {
  for (const holder of holders) holder.kill();
  fs.rmSync(directory, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 });
});

/** Another process that has the database to itself for `ms`. */
async function hold(ms) {
  const holder = spawn(process.execPath, ["-e", HOLD, DATABASE, String(ms)], { stdio: ["ignore", "pipe", "inherit"] });
  holders.push(holder);
  await once(holder.stdout, "data");
  return holder;
}

/** A plugin folder that has these save backends only. */
function pluginFolder(...backends) {
  const plugins = fs.mkdtempSync(path.join(directory, "plugins-"));
  for (const backend of backends) {
    fs.writeFileSync(path.join(plugins, `${backend}.plugin.js`),
      `module.exports = require(${JSON.stringify(path.join(PERSISTENCE, `${backend}PlayerPersistence.plugin.js`))});`);
  }
  return plugins;
}

/** The real loader on such a folder. */
function loadBackend(...backends) {
  const plugins = pluginFolder(...backends);
  PluginManager.initialized = false;
  PluginManager.loadFromDirectory(plugins);
}

test("a database held for longer than the wait stops the startup and says why", async () => {
  const before = GameConstants.PLAYER_PERSISTENCE;
  const holder = await hold(60000);
  try {
    assert.throws(() => loadBackend("Sqlite"), (error) => error.name === "SavesUnavailableError"
      && error.message.includes(DATABASE) && error.message.includes("database is locked"));
    assert.equal(GameConstants.PLAYER_PERSISTENCE, before);
  } finally {
    holder.kill();
    await once(holder, "exit");
  }
});

test("the server waits for a database that is held for a moment", async () => {
  await hold(1000);
  loadBackend("Sqlite");
  const backend = GameConstants.PLAYER_PERSISTENCE;
  assert.ok(backend instanceof SqlitePlayerPersistence);
  assert.equal(backend.database.prepare("PRAGMA journal_mode").get().journal_mode, "wal");
  const { writer } = backend;
  backend.writer = null;
  await writer.terminate();
  backend.database.close();
});

test("the save writer waits for it too", async () => {
  await hold(1000);
  const writer = new Worker(path.join(PERSISTENCE, "SaveWorker.SqlitePlayerPersistence.js"), {
    workerData: { databasePath: DATABASE, skillCount: SkillManager.AMOUNT_OF_SKILLS },
  });
  const [message] = await once(writer, "message");
  assert.deepEqual(message, { ready: true });
  await writer.terminate();
});

test("a browser-hosted world keeps the browser's saves, whatever SQLite could do", async (t) => {
  const before = GameConstants.PLAYER_PERSISTENCE;
  const host = process.env.BROWSER_HOST;
  t.after(() => {
    if (host === undefined) delete process.env.BROWSER_HOST; else process.env.BROWSER_HOST = host;
    GameConstants.setPlayerPersistence(before);
  });
  process.env.BROWSER_HOST = "1";
  const holder = await hold(60000);
  try {
    loadBackend("Json", "Sqlite", "IndexedDb");
    assert.equal(GameConstants.PLAYER_PERSISTENCE.constructor.name, "IndexedDbPlayerPersistence");
  } finally {
    holder.kill();
    await once(holder, "exit");
  }
});

const DIST = JSON.stringify(path.join(__dirname, "..", "dist"));
/** Another process: the plugin loader on the folder it is given. */
const START = `
  const { Server } = require(${DIST} + "/Server");
  Server.installProductionPathResolver();
  const { PluginManager } = require(${DIST} + "/plugins/PluginManager");
  try {
    PluginManager.loadFromDirectory(process.argv[1]);
    console.log("started");
  } catch (error) {
    console.log("stopped: " + error.name + ": " + error.message);
  }
  process.exit(0);
`;

test("a Node without SQLite stops the startup too", () => {
  const { stdout } = spawnSync(process.execPath, ["--no-experimental-sqlite", "-e", START, pluginFolder("Json", "Sqlite")], { encoding: "utf8", timeout: 60000 });
  assert.match(stdout, /stopped: SavesUnavailableError: .*node:sqlite/);
  assert.doesNotMatch(stdout, /^started$/m);
});

/** Another process: opens a new database file every 400 ms from the time it is given, and prints what went wrong. */
const OPEN_NEW = `
  const { Server } = require(${DIST} + "/Server");
  Server.installProductionPathResolver();
  const { SqlitePlayerPersistence } = require(${JSON.stringify(path.join(PERSISTENCE, "SqlitePlayerPersistence.plugin.js"))});
  console.log("ready");
  process.stdin.once("data", (start) => {
    const failed = [];
    for (let i = 0; i < 12; i++) {
      SqlitePlayerPersistence.DATABASE_PATH = process.argv[1] + "/new-" + i + ".sqlite";
      while (Date.now() < Number(start) + i * 400);
      const opened = {};
      try {
        SqlitePlayerPersistence.prototype.openDatabase.call(opened);
        opened.database.close();
      } catch (error) {
        failed.push(error.message);
      }
    }
    console.log("failed: " + JSON.stringify(failed));
    process.exit(0);
  });
`;

test("several servers that make a new database at the same moment all open it", async () => {
  const servers = Array.from({ length: 4 }, () => spawn(process.execPath, ["-e", OPEN_NEW, directory], { stdio: ["pipe", "pipe", "inherit"] }));
  holders.push(...servers);
  const output = servers.map((server) => {
    const read = { text: "" };
    server.stdout.on("data", (data) => { read.text += data; });
    return read;
  });
  const exits = servers.map((server) => once(server, "exit"));
  while (!output.every(({ text }) => text.includes("ready"))) await new Promise((resolve) => setTimeout(resolve, 20));
  const start = Date.now() + 200;
  for (const server of servers) server.stdin.write(String(start));
  await Promise.all(exits);
  assert.deepEqual(output.map(({ text }) => text.match(/failed: .*/)?.[0]), servers.map(() => "failed: []"));
});
