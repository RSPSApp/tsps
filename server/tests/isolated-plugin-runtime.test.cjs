const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const vm = require('node:vm');
const { spawnSync } = require('node:child_process');
const { setTimeout: delay } = require('node:timers/promises');
const { test } = require('node:test');

for (const owned of [true, false]) {
  test(`fixture cleanup closes ${owned ? 'its own' : 'no unrelated'} SQLite handles`, async () => {
    const directory = path.resolve('fixture-runtime');
    const databasePath = path.join(directory, 'players.sqlite');
    let readerOpen = true, writerOpen = true, removed = false, flushed = false;
    const handlers = {};
    const persistence = {
      constructor: { DATABASE_PATH: owned ? databasePath : path.resolve('other.sqlite') },
      async flush() { flushed = true; },
      writer: { ref() {}, async terminate() { writerOpen = false; } },
      database: { close() { readerOpen = false; } },
    };
    const fakeFs = {
      mkdtempSync: () => directory,
      rmSync(target) {
        assert.equal(target, directory);
        // Windows refuses to remove a database while either SQLite connection is open.
        if (owned && (readerOpen || writerOpen)) throw Object.assign(new Error('File is locked'), { code: 'EPERM' });
        removed = true;
      },
    };
    const helper = path.join(__dirname, 'helpers/isolated-plugin-runtime.cjs');
    const fakeRequire = name => name === 'node:fs' ? fakeFs : require(name);
    fakeRequire.cache = { [path.resolve(__dirname, '../dist/game/GameConstants.js')]: { exports: { GameConstants: { PLAYER_PERSISTENCE: persistence } } } };
    const fixture = { exports: {} };
    const env = { TSPS_CLANS_FILE: path.resolve('other-clans.json') };
    vm.runInNewContext(fs.readFileSync(helper, 'utf8'), {
      module: fixture, require: fakeRequire, __dirname: path.dirname(helper),
      process: { env, once(event, handler) { handlers[event] = handler; } },
    });
    fixture.exports('test');
    assert.equal(env.TSPS_CLANS_FILE, path.join(directory, 'clans.json'));
    await handlers.beforeExit();
    assert.equal(removed, true);
    removed = false;
    handlers.exit(0);
    assert.equal(removed, false, 'exit after a finished beforeExit cleanup removes nothing again');
    assert.equal(flushed, owned);
    assert.equal(readerOpen, !owned);
    assert.equal(writerOpen, !owned);
  });
}

// process.exit() and uncaught throws skip beforeExit, so only the 'exit' handler can remove the directory.
const ENDINGS = {
  'process.exit()': 'process.exit(3);',
  'an uncaught throw': "throw new Error('fixture failed');",
  // A worker thread holding the database open, as the save writer does, locks it on Windows until the process ends.
  'process.exit() while a thread holds the database': `
    const { Worker } = require('node:worker_threads');
    const worker = new Worker("const { DatabaseSync } = require('node:sqlite'); const { workerData, parentPort } = require('node:worker_threads'); const db = new DatabaseSync(workerData); db.exec('CREATE TABLE t (x)'); parentPort.postMessage('open'); setInterval(() => {}, 1000);", { eval: true, workerData: require('node:path').join(directory, 'players.sqlite') });
    worker.once('message', () => process.exit(3));`,
};
for (const [ending, code] of Object.entries(ENDINGS)) {
  test(`fixture temp directory is removed after ${ending}`, async () => {
    const helper = path.join(__dirname, 'helpers/isolated-plugin-runtime.cjs');
    const script = `const directory = require(${JSON.stringify(helper)})('exit-test');
      require('node:fs').writeFileSync(require('node:path').join(directory, 'players.sqlite'), '');
      console.log(directory);
      ${code}`;
    const child = spawnSync(process.execPath, ['-e', script], { encoding: 'utf8', timeout: 30000 });
    const directory = child.stdout.trim().split(/\r?\n/)[0];
    assert.notEqual(child.status, 0);
    assert.ok(directory && path.isAbsolute(directory), child.stderr);
    for (let wait = 0; fs.existsSync(directory) && wait < 100; wait++) await delay(100);
    assert.equal(fs.existsSync(directory), false, `${directory} left behind`);
  });
}

// Every env-configured persistent store startup may open or migrate is pointed at the helper's
// disposable directory unless the caller already set the env, so a fixture that starts every
// plugin can never rewrite the configured clan file (or the other stores). Each case runs in a
// child process with its own env and cwd.
{
  const STORE_ENVS = [
    'TSPS_CLANS_FILE', 'TSPS_GROUPS_FILE', 'TSPS_GROUP_STORAGE_FILE', 'TSPS_GROUP_IRONMAN_FILE',
    'TSPS_ABUSE_REPORTS_FILE', 'TSPS_SLAYER_PARTNERS_FILE', 'TSPS_ACCOUNTS_FILE',
    'TSPS_DISPLAY_NAMES_FILE', 'TSPS_PARTY_ROOM_DIR',
  ];
  const CHILD = `
const [helperPath, storePath, mode] = process.argv.slice(2);
const fs = require("node:fs");
const path = require("node:path");
if (mode === "preset") {
  // An inherited configured path (as the test launcher may pass): the helper must not honour it.
  process.env.TSPS_CLANS_FILE = path.join(process.cwd(), "caller-clans.json");
}
const callerClans = path.join(process.cwd(), "caller-clans.json");
const directory = require(helperPath)("isolated-runtime-check", mode === "option" ? { stores: { TSPS_CLANS_FILE: callerClans } } : {});
const envs = {};
for (const key of ["TSPS_CLANS_FILE","TSPS_GROUPS_FILE","TSPS_GROUP_STORAGE_FILE","TSPS_GROUP_IRONMAN_FILE","TSPS_ABUSE_REPORTS_FILE","TSPS_SLAYER_PARTNERS_FILE","TSPS_ACCOUNTS_FILE","TSPS_DISPLAY_NAMES_FILE","TSPS_PARTY_ROOM_DIR"]) {
  envs[key] = process.env[key] ?? null;
}
const Store = require(storePath);
Store.create({ name: "HelperCheck" });
const savedNames = JSON.parse(fs.readFileSync(process.env.TSPS_CLANS_FILE, "utf8")).clans.map((c) => c.name);
console.log(JSON.stringify({ directory, envs, savedNames }));
`;
  const runChild = (mode) => {
    const work = fs.mkdtempSync(path.join(os.tmpdir(), 'tsps-helper-work-'));
    try {
      const saves = path.join(work, 'data', 'saves');
      fs.mkdirSync(saves, { recursive: true });
      const sentinel = path.join(saves, 'clans.json');
      const legacy = JSON.stringify({ nextKey: 5, clans: [{ key: 4, name: 'SentinelClan' }] }, null, 2);
      fs.writeFileSync(sentinel, legacy);
      const script = path.join(work, 'child.cjs');
      fs.writeFileSync(script, CHILD);
      const env = { ...process.env };
      for (const key of STORE_ENVS) delete env[key];
      delete env.PLAYER_SAVE_DATABASE_PATH;
      delete env.LEGACY_PLAYER_SAVE_DIRECTORY;
      const helper = path.join(__dirname, 'helpers/isolated-plugin-runtime.cjs');
      const store = path.resolve(__dirname, '..', 'plugins', 'interface', 'clans', 'Store.Clans.js');
      const child = spawnSync(process.execPath, [script, helper, store, mode], { cwd: work, env, encoding: 'utf8' });
      assert.equal(child.status, 0, child.stderr);
      return {
        work,
        sentinelAfter: fs.readFileSync(sentinel, 'utf8'),
        legacy,
        result: JSON.parse(child.stdout.trim().split(/\r?\n/).at(-1)),
      };
    } finally {
      fs.rmSync(work, { recursive: true, force: true });
    }
  };

  test('with no store envs set, the helper redirects every store into its disposable directory and leaves the configured clan file untouched', () => {
    const { sentinelAfter, legacy, result } = runChild('unset');
    assert.equal(sentinelAfter, legacy, 'the configured clan file is byte-identical');
    const { directory, envs } = result;
    const inside = (value) => typeof value === 'string' && (value === directory || value.startsWith(directory + path.sep));
    for (const [key, value] of Object.entries(envs)) assert.ok(inside(value), `${key} points inside the helper directory: ${value}`);
    assert.deepEqual(result.savedNames, ['HelperCheck'], 'the clan store saved only its new clan into the helper directory');
  });

  test('an inherited TSPS_CLANS_FILE is ignored and its file left untouched', () => {
    const { sentinelAfter, legacy, result } = runChild('preset');
    assert.equal(sentinelAfter, legacy, 'the configured clan file is byte-identical');
    assert.notEqual(result.envs.TSPS_CLANS_FILE, path.join(result.directory, '..', 'caller-clans.json'));
    assert.ok(result.envs.TSPS_CLANS_FILE.startsWith(result.directory + path.sep), 'the clan file points inside the helper directory');
    assert.deepEqual(result.savedNames, ['HelperCheck'], 'the clan store saved into the helper directory, not the inherited path');
  });

  test('an explicit stores option is honoured', () => {
    const { work, result } = runChild('option');
    assert.equal(result.envs.TSPS_CLANS_FILE, path.join(work, 'caller-clans.json'));
    assert.deepEqual(result.savedNames, ['HelperCheck'], 'the caller-chosen file received the save');
  });
}
