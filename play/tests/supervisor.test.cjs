const assert = require("node:assert/strict");
const fs = require("node:fs");
const http = require("node:http");
const net = require("node:net");
const path = require("node:path");
const { spawnSync } = require("node:child_process");
const { test } = require("node:test");
const { tempDir, serve, put, read } = require("./helpers.cjs");
const { play, stop, status, openWorldSettings } = require("../scripts/lib/control.cjs");
const { layout } = require("../scripts/lib/layout.cjs");

const repo = path.join(__dirname, "../..");
const listen = (port = 0) => new Promise(resolve => { const server = http.createServer((_, res) => res.end("other")); server.listen(port, "127.0.0.1", () => resolve(server)); });
async function freePort() { const s = await listen(); const { port } = s.address(); await new Promise(r => s.close(r)); return port; }

// Stands in for the compiled server: same exports, same /regions answer. Files in its folder choose how it stops.
const SERVER = `
const fs = require("fs"), http = require("http");
exports.Server = {
  main() {
    fs.appendFileSync("starts.txt", "x");
    http.createServer((req, res) => { if (req.url === "/restart") process.exit(75); if (req.url === "/crash") process.exit(9); res.end("[]"); }).listen(+process.env.WEBSOCKET_PORT, "127.0.0.1");
  },
  shutdown() {
    if (fs.existsSync("never-stops")) return;
    if (fs.existsSync("refuses-one")) { fs.mkdirSync("data/saves/recovery", { recursive: true }); fs.writeFileSync("data/saves/recovery/2026-12-30T10-00-00-000Z-0123456789abcdef.json", '{\\n  "key": "zezima",\\n  "backend": "sqlite"\\n}'); }
    setTimeout(() => { fs.writeFileSync("saved.txt", "saved"); process.exit(0); }, 300);
  },
};`;
const WEBSITE = `import http from "node:http"; http.createServer((_, res) => res.end("page")).listen(+process.env.PORT, process.env.HOST);`;

async function world(t, files = {}) {
  const [web, game] = [await freePort(), await freePort()];
  let root;
  // Registered before the folder's own cleanup, so nothing in it is still running when it is deleted.
  t.after(async () => { fs.rmSync(path.join(root, "server/never-stops"), { force: true }); await stop(root).catch(() => {}); });
  root = tempDir(t);
  put(root, { ".env": `HOST=127.0.0.1\nPORT=${web}\nWEBSOCKET_PORT=${game}\n`, "server/dist/Server.js": SERVER, "client/scripts/serve-build.mjs": WEBSITE, "client/build/index.html": "x", ...files });
  for (const name of ["SavesInUse.js", "RecoveryFile.js"]) fs.cpSync(path.join(repo, "server/plugins/persistence", name), path.join(root, "server/plugins/persistence", name));
  const opened = [];
  return { root, web, game, opened, play: options => play(root, { open: url => opened.push(url), ...options }), starts: () => read(root, "server/starts.txt").length };
}
async function until(check, ms = 15000) {
  for (const end = Date.now() + ms; Date.now() < end;) { if (await check()) return; await new Promise(r => setTimeout(r, 100)); }
  assert.fail("waited too long");
}

test("Play starts the game and opens it; Play again only opens it", async t => {
  const w = await world(t);
  await w.play();
  assert.equal((await status(w.root)).running, true);
  await w.play();
  assert.equal(w.starts(), 1);
  assert.deepEqual(w.opened, Array(2).fill(`http://127.0.0.1:${w.web}/`));
});

test("Stop waits for the save, then reports it", async t => {
  const w = await world(t);
  await w.play();
  const result = await stop(w.root);
  assert.equal(read(w.root, "server/saved.txt"), "saved");
  assert.deepEqual([result.saved, result.waiting], [true, []]);
  assert.deepEqual(await status(w.root), { running: false });
  await assert.rejects(fetch(`http://127.0.0.1:${w.web}/`));
});

test("a port another program uses is named, and that program is left alone", async t => {
  const w = await world(t);
  const other = await listen(w.web);
  t.after(() => other.close());
  await assert.rejects(w.play(), error => error.message.includes(String(w.web)));
  assert.equal(await (await fetch(`http://127.0.0.1:${w.web}/`)).text(), "other");
  assert.equal(fs.existsSync(path.join(w.root, "server/starts.txt")), false);
});

test("when saving isn't confirmed, Stop fails and the game keeps running", async t => {
  const w = await world(t, { "server/never-stops": "" });
  await w.play();
  await assert.rejects(stop(w.root, { saveMs: 1000 }), /still running/);
  assert.equal((await status(w.root)).running, true);
  assert.equal(await (await fetch(`http://127.0.0.1:${w.game}/regions`)).text(), "[]");
});

test("a character the server refused to save is not reported as saved", async t => {
  const w = await world(t, { "server/refuses-one": "" });
  await w.play();
  const { saved, waiting } = await stop(w.root);
  assert.equal(saved, false);
  assert.deepEqual(waiting.map(character => character.key), ["zezima"]);
});

test("Save and restart brings the game back, but not for ever", async t => {
  const w = await world(t);
  await w.play();
  const answers = async () => { try { return (await fetch(`http://127.0.0.1:${w.game}/regions`)).ok; } catch { return false; } };
  for (let restart = 1; restart <= 5; restart++) {
    await fetch(`http://127.0.0.1:${w.game}/restart`).catch(() => {});
    await until(async () => w.starts() === restart + 1 && await answers());
  }
  await fetch(`http://127.0.0.1:${w.game}/restart`).catch(() => {});
  await until(async () => !(await status(w.root)).running);
  assert.equal(w.starts(), 6);
});

test("a state file left by a crash is ignored, and the program now using its process id is left alone", async t => {
  const w = await world(t);
  fs.mkdirSync(layout(w.root).data, { recursive: true });
  fs.writeFileSync(layout(w.root).stateFile, JSON.stringify({ port: await freePort(), token: "old", pid: process.pid }));
  assert.deepEqual(await status(w.root), { running: false });
  await assert.rejects(stop(w.root), /isn't running/);
  await w.play();
  assert.equal((await status(w.root)).running, true);
});

test("Play refuses while yarn start already runs this world", async t => {
  const w = await world(t);
  put(w.root, { "server/data/saves/players.sqlite.pid": String(serve(t, w.root)) });
  await assert.rejects(w.play(), /already running/);
});

test("a game that dies while starting is reported at once, with its log", async t => {
  const w = await world(t, { "server/dist/Server.js": "throw new Error('broken build')" });
  const began = Date.now();
  await assert.rejects(w.play(), error => /didn't start/.test(error.message) && /broken build/.test(fs.readFileSync(error.logFile, "utf8")));
  assert.ok(Date.now() - began < 20000);
});

test("the control port refuses callers without the token", async t => {
  const w = await world(t);
  await w.play();
  const { port } = JSON.parse(fs.readFileSync(layout(w.root).stateFile, "utf8"));
  assert.equal((await fetch(`http://127.0.0.1:${port}/stop`, { method: "POST" })).status, 403);
  assert.equal((await status(w.root)).running, true);
});

test("Stop says so when no backup could be made", async t => {
  const w = await world(t, { "server/data/saves/players.sqlite": "not a database" });
  fs.cpSync(path.join(repo, "play"), path.join(w.root, "play"), { recursive: true });
  await w.play();
  const { stdout, status: code } = spawnSync(process.execPath, [path.join(w.root, "play/scripts/cli.cjs"), "stop"], { encoding: "utf8", input: "", timeout: 60000 });
  assert.equal(code, 0);
  assert.match(stdout, /is saved/);
  assert.match(stdout, /no backup could be made/);
});

test("World settings opens only the game's own page, and never hands the token to another program", async t => {
  const admin = await freePort();
  const w = await world(t, { "server/data/definitions/world-admin.token": "secret\n" });
  fs.appendFileSync(path.join(w.root, ".env"), `WORLD_ADMIN_PORT=${admin}\n`);
  const opened = [];
  const open = () => openWorldSettings(w.root, { open: url => opened.push(url), tries: 2 });
  await assert.rejects(open(), /isn't available/);
  const other = await listen(admin);
  await assert.rejects(open(), /isn't available/);
  await new Promise(resolve => other.close(resolve));
  assert.deepEqual(opened, []);
  const page = http.createServer((_, res) => { res.statusCode = 401; res.end(); });
  await new Promise(resolve => page.listen(admin, "127.0.0.1", resolve));
  t.after(() => page.close());
  await open();
  assert.deepEqual(opened, [`http://127.0.0.1:${admin}/?token=secret`]);
});
