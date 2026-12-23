// Run after `yarn build`: node --test tests/save-database-open-wait.test.cjs
// Another process holds the save database while the server opens it: a short hold is waited out, and one that outlasts
// the wait stops the startup instead of running a world without those saves.
const assert = require("node:assert/strict");
const { spawn } = require("node:child_process");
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

/** The real loader, on a folder that has the SQLite backend only. */
function loadBackend() {
  const plugins = path.join(directory, "plugins");
  fs.mkdirSync(plugins, { recursive: true });
  fs.writeFileSync(path.join(plugins, "Saves.plugin.js"),
    `module.exports = require(${JSON.stringify(path.join(PERSISTENCE, "SqlitePlayerPersistence.plugin.js"))});`);
  PluginManager.initialized = false;
  PluginManager.loadFromDirectory(plugins);
}

test("a database held for longer than the wait stops the startup and says why", async () => {
  const before = GameConstants.PLAYER_PERSISTENCE;
  const holder = await hold(60000);
  try {
    assert.throws(loadBackend, (error) => error.name === "SavesUnavailableError"
      && error.message.includes(DATABASE) && error.message.includes("database is locked"));
    assert.equal(GameConstants.PLAYER_PERSISTENCE, before);
  } finally {
    holder.kill();
    await once(holder, "exit");
  }
});

test("the server waits for a database that is held for a moment", async () => {
  await hold(1000);
  loadBackend();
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
