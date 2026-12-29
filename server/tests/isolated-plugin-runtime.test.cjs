const assert = require('node:assert/strict');
const fs = require('node:fs');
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
