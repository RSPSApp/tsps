// Run without a build, from server/:
//   node --test tests/dead-log-pipe.test.cjs
// A server whose log reader has gone away (a closed terminal behind `| tee`) gets EPIPE on
// stdout/stderr. The fatal handler logs to the same pipe, so that error must not reach it.
const assert = require('node:assert/strict');
const { spawnSync } = require('node:child_process');
const path = require('node:path');
const { test } = require('node:test');

// The stream error is raised by hand: whether a real write to a closed pipe reports it
// this way differs between operating systems.
const CHILD = `
require('ts-node/register/transpile-only');
const { Server } = require('./src/main/typescript/elvarg/Server');
Server.installGlobalCrashHandlers();
let fatals = 0;
process.on('uncaughtException', () => { fatals++; });
for (const out of [process.stdout, process.stderr]) {
  process.nextTick(() => out.emit('error', Object.assign(new Error('write EPIPE'), { code: 'EPIPE' })));
}
setImmediate(() => { require('node:fs').writeSync(3, String(fatals)); process.exit(0); });
`;

test('a failed log write does not reach the fatal handler', { timeout: 120_000 }, () => {
  const child = spawnSync(process.execPath, ['-e', CHILD], {
    cwd: path.resolve(__dirname, '..'),
    stdio: ['ignore', 'ignore', 'pipe', 'pipe'],
    timeout: 90_000,
    encoding: 'utf8',
  });
  assert.equal(child.status, 0, child.stderr);
  assert.equal(child.output[3], '0');
});
