const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const { spawn } = require("node:child_process");
const { test } = require("node:test");
const { tempDir, put } = require("./helpers.cjs");
const { serverInUse } = require("../scripts/lib/inuse.cjs");

const PID = "server/data/saves/players.sqlite.pid";
/** A Node program running in this world's server folder, as both Play and yarn start leave it. */
function serve(t, root) {
  fs.mkdirSync(path.join(root, "server"), { recursive: true });
  // Windows would keep the folder from being deleted, and its check doesn't look at it.
  const cwd = process.platform === "win32" ? undefined : path.join(root, "server");
  const server = spawn(process.execPath, ["-e", "setInterval(() => {}, 1000)"], { cwd, stdio: "ignore", windowsHide: true });
  const gone = new Promise(resolve => server.once("exit", resolve));
  t.after(async () => { server.kill(); await gone; });
  return server.pid;
}

test("a server that is running counts, and one that is gone doesn't", t => {
  const root = tempDir(t);
  assert.equal(serverInUse(root), null);
  const pid = serve(t, root);
  put(root, { [PID]: String(pid) });
  assert.equal(serverInUse(root), pid);
  put(root, { [PID]: "999999999" });
  assert.equal(serverInUse(root), null);
});

test("a file left by a power cut doesn't count when another program has that number now", t => {
  const root = tempDir(t);
  const [file, args] = process.platform === "win32" ? [path.join(process.env.SystemRoot, "System32/ping.exe"), ["-n", "60", "127.0.0.1"]] : ["sleep", ["60"]];
  const other = spawn(file, args, { stdio: "ignore", windowsHide: true });
  t.after(() => other.kill());
  put(root, { [PID]: String(other.pid) });
  assert.equal(serverInUse(root), null);
  // Another Node program, started after the file was written.
  put(root, { [PID]: String(process.pid) });
  fs.utimesSync(path.join(root, PID), new Date(2020, 1), new Date(2020, 1));
  assert.equal(serverInUse(root), null);
});

test("on Linux, a clock that is corrected doesn't hide a running server", { skip: process.platform !== "linux" && "Linux works out start times from the clock" }, t => {
  const root = tempDir(t);
  const pid = serve(t, root);
  put(root, { [PID]: String(pid) });
  const hourAgo = new Date(Date.now() - 3600e3);
  fs.utimesSync(path.join(root, PID), hourAgo, hourAgo);
  assert.equal(serverInUse(root), pid);
});
