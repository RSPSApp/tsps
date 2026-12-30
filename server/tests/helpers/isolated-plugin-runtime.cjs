const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const crypto = require('node:crypto');
const { spawn } = require('node:child_process');

// Run after this process is gone, when no thread of it can still hold the database open.
const REMOVE_AFTER_EXIT = `const [directory, pid] = process.argv.slice(1);
const alive = () => { try { process.kill(Number(pid), 0); return true; } catch { return false; } };
const deadline = Date.now() + 10000;
(function retry() {
  if (alive() && Date.now() < deadline) return setTimeout(retry, 50);
  require('node:fs').rmSync(directory, {recursive:true, force:true, maxRetries:10, retryDelay:100});
})();`;

/** For fixtures that start every plugin. Never open live persistence or bind a shared TCP port. */
module.exports = function isolatedPluginRuntime(name, options = {}) {
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), `tsps-${name}-`));
  const databasePath = path.join(directory, 'players.sqlite');
  process.env.PLAYER_SAVE_DATABASE_PATH = databasePath;
  process.env.LEGACY_PLAYER_SAVE_DIRECTORY = path.join(directory, 'legacy');
  process.env.PLAYER_SAVE_IMPORT_LEGACY_JSON = '0';
  process.env.TSPS_CLANS_FILE = path.join(directory, 'clans.json');
  process.env.TSPS_WORLD_ADMIN_SOCKET = path.join(directory, 'admin.sock');
  process.env.WORLD_ADMIN_TOKEN = crypto.randomBytes(32).toString('hex');
  // Every other env-configured persistent store startup may open or migrate also points at this
  // fixture's disposable directory, unconditionally: an inherited configured path from the test
  // launcher must never be opened or rewritten by a fixture. A caller that needs its own store
  // file passes it explicitly via `options.stores` (env name -> path); inherited env is not
  // honoured. Stores with no env override still default under data/saves and are untouched here.
  const stores = {
    TSPS_GROUPS_FILE: 'groups.json',
    TSPS_GROUP_STORAGE_FILE: 'group-storage.json',
    TSPS_GROUP_IRONMAN_FILE: 'group-ironman.json',
    TSPS_ABUSE_REPORTS_FILE: 'abuse-reports.jsonl',
    TSPS_SLAYER_PARTNERS_FILE: 'slayer-partners.json',
    TSPS_ACCOUNTS_FILE: 'accounts.json',
    TSPS_DISPLAY_NAMES_FILE: 'display-names.json',
  };
  for (const [env, file] of Object.entries(stores)) {
    process.env[env] = path.join(directory, file);
  }
  process.env.TSPS_PARTY_ROOM_DIR = directory;
  for (const [env, value] of Object.entries(options.stores ?? {})) {
    process.env[env] = value;
  }
  const ownPersistence = () => {
    const constants = require.cache[path.resolve(__dirname, '../../dist/game/GameConstants.js')]?.exports.GameConstants;
    const persistence = constants?.PLAYER_PERSISTENCE;
    return persistence?.constructor.DATABASE_PATH === databasePath ? persistence : null;
  };
  let removed = false;
  process.once('beforeExit', async () => {
    // Close only this fixture's SQLite handles before Windows removes its files.
    const persistence = ownPersistence();
    try {
      if (persistence) {
        try {
          await persistence.flush();
        } finally {
          const writer = persistence.writer;
          persistence.writer = null; // Its exit handler must not restart a terminated worker.
          writer?.ref();
          await writer?.terminate();
          persistence.database.close();
        }
      }
    } finally {
      fs.rmSync(directory, {recursive:true, force:true, maxRetries:3, retryDelay:50});
      removed = true;
    }
  });
  // process.exit() and uncaught throws skip beforeExit; 'exit' handlers must be synchronous.
  process.once('exit', () => {
    if (removed) return;
    const database = ownPersistence()?.database;
    if (database?.isOpen) database.close();
    try {
      fs.rmSync(directory, {recursive:true, force:true});
    } catch (error) {
      // The writer thread still holds the database until the process ends, so remove it afterwards.
      if (error.code !== 'EPERM' && error.code !== 'EBUSY') throw error;
      spawn(process.execPath, ['-e', REMOVE_AFTER_EXIT, directory, String(process.pid)], {detached:true, stdio:'ignore', windowsHide:true}).unref();
    }
  });
  return directory;
};
