const assert = require("node:assert/strict");
const path = require("node:path");
const { spawn } = require("node:child_process");
const { once } = require("node:events");
const { test } = require("node:test");
const { tempDir } = require("./helpers.cjs");
const { takeLock } = require("../scripts/lib/lock.cjs");

test("a second Setup or Update is refused until the first is gone, even if it was killed", async t => {
  const root = tempDir(t);
  const script = `require(${JSON.stringify(path.join(__dirname, "../scripts/lib/lock.cjs"))}).takeLock(process.argv[1]).then(() => { console.log("held"); setInterval(() => {}, 1000); })`;
  const other = spawn(process.execPath, ["-e", script, root], { stdio: ["ignore", "pipe", "inherit"] });
  await once(other.stdout, "data");
  await assert.rejects(takeLock(root), /already running/);
  other.kill("SIGKILL");
  await once(other, "exit");
  await (await takeLock(root))();
});
