const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const { test } = require("node:test");
const { tempDir } = require("./helpers.cjs");
const { PlayerError, redact, writeHelpReport } = require("../scripts/lib/report.cjs");
const { exec } = require("../scripts/lib/exec.cjs");

test("redact removes the Windows user, tokens, .env values and player names", () => {
  const text = redact("C:\\Users\\Jane Doe\\x token=abc123 Zezima my-secret-world c:/users/jane doe/y C:\\\\Users\\\\Old Name\\\\z", {
    userName: "Jane Doe", tokens: ["abc123"], players: ["zezima"], envValues: ["my-secret-world"],
  });
  assert.doesNotMatch(text, /jane|old name|abc123|zezima|my-secret-world/i);
});

test("redact leaves ordinary words alone when a value is too short to be a secret", () => {
  assert.equal(redact("port 3000 is on", { userName: "on", envValues: ["3000", ""] }), "port 3000 is on");
});

test("the help report holds the failed step and its last log lines, without the .env token", t => {
  const root = tempDir(t);
  fs.writeFileSync(path.join(root, ".env"), "WEBRTC_WORLD_TOKEN=super-secret-token\n");
  const logFile = path.join(root, "build.log");
  fs.writeFileSync(logFile, `${"old line\n".repeat(500)}using super-secret-token\nerror TS2322: broken\n`);
  const file = writeHelpReport(root, { step: "Building the game", error: new PlayerError("The game didn't build."), logFile });
  const report = fs.readFileSync(file, "utf8");
  assert.match(report, /Building the game/);
  assert.match(report, /The game didn't build\./);
  assert.match(report, /error TS2322: broken/);
  assert.doesNotMatch(report, /super-secret-token/);
  assert.ok(report.split("\n").length < 100);
});

test("a command that hangs is stopped and reported", async t => {
  const root = tempDir(t);
  await assert.rejects(
    exec(process.execPath, ["-e", "setInterval(() => {}, 1000)"], { cwd: root, log: path.join(root, "x.log"), timeoutMs: 700 }),
    error => error instanceof PlayerError && /took too long/.test(error.message));
});

test("a command's output reaches both the caller and its log", async t => {
  const root = tempDir(t);
  const log = path.join(root, "logs", "x.log");
  const result = await exec(process.execPath, ["-e", "console.log('hello'); process.exit(3)"], { cwd: root, log });
  assert.equal(result.code, 3);
  assert.match(result.output, /hello/);
  assert.match(fs.readFileSync(log, "utf8"), /hello/);
});
