const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const { test } = require("node:test");
const { tempDir, git, put, commit, read } = require("./helpers.cjs");
const { setup } = require("../scripts/lib/setup.cjs");
const { writeDefaultEnv } = require("../scripts/lib/build.cjs");
const { readInstall } = require("../scripts/lib/layout.cjs");
const { PlayerError } = require("../scripts/lib/report.cjs");

const ENV = "HOST=127.0.0.1\nWEBSOCKET_BIND_HOST=127.0.0.1\n";
const BUILT = { "server/dist/Server.js": "x", "client/build/index.html": "x" };

/** A checkout and a Setup whose slow parts only record that they ran. `fail` names one that fails. */
function checkout(t, { fail, answers = {} } = {}) {
  const root = tempDir(t);
  git(root, "init", "-q", "-b", "main");
  fs.cpSync(path.join(__dirname, "../../server/plugins/persistence/SavesInUse.js"), path.join(root, "server/plugins/persistence/SavesInUse.js"));
  const head = commit(root, { ".gitignore": "/.windows/\n.env\ndist\nbuild\n*.pid\n" });
  const events = [];
  const parts = Object.fromEntries(["tools", "dependencies", "server", "cache", "client", "questHelper", "runelite", "shortcut", "play"].map(name => [name, async () => {
    events.push(name);
    if (name === fail) throw new PlayerError(`${name} broke`);
    if (name === "client") put(root, BUILT);
  }]));
  const ask = async (question, preset) => {
    events.push(`? ${question}`);
    const key = Object.keys(answers).find(name => question.includes(name));
    return key ? answers[key] : preset;
  };
  const pc = { platform: "win32", arch: "x64", build: 26100, freeBytes: 2 ** 40, root: "C:\\tsps" };
  return { root, head, events, run: () => setup(root, { ask, parts, pc }), work: () => events.filter(event => !event.startsWith("?")), questions: () => events.filter(event => event.startsWith("?")) };
}

test("the world is only open to this PC, and the player's own .env is left alone", t => {
  const root = tempDir(t);
  assert.equal(writeDefaultEnv(root), true);
  assert.equal(read(root, ".env"), ENV);
  put(root, { ".env": "HOST=0.0.0.0\n" });
  assert.equal(writeDefaultEnv(root), false);
  assert.equal(read(root, ".env"), "HOST=0.0.0.0\n");
});

test("every question comes before the work; by default Quest Helper is added and RuneLite isn't", async t => {
  const c = checkout(t);
  await c.run();
  assert.match(c.events[0], /Quest Helper/);
  assert.match(c.events[1], /RuneLite/);
  assert.deepEqual(c.events.slice(2), ["tools", "dependencies", "server", "cache", "client", "questHelper", "shortcut", "play"]);
  assert.deepEqual(readInstall(c.root), { revision: c.head, questHelper: true });
  assert.equal(read(c.root, ".env"), ENV);
});

test("a failed build stops there, and the next run starts it again", async t => {
  const c = checkout(t, { fail: "server" });
  await assert.rejects(c.run(), error => error.message === "server broke" && error.step === "Building the server");
  assert.deepEqual(c.work(), ["tools", "dependencies", "server"]);
  assert.equal(readInstall(c.root).revision, undefined);
});

test("an extra that fails doesn't stop the player from playing", async t => {
  const c = checkout(t, { fail: "questHelper" });
  const { notes } = await c.run();
  assert.match(notes.join(), /Quest Helper/);
  assert.equal(c.work().at(-1), "play");
  assert.equal(readInstall(c.root).questHelper, undefined);
});

test("run again to add RuneLite, it asks only about RuneLite and doesn't rebuild the game", async t => {
  const c = checkout(t, { answers: { RuneLite: false } });
  await c.run();
  c.events.length = 0;
  const again = checkout(t, { answers: { RuneLite: true } });
  put(again.root, BUILT);
  fs.mkdirSync(path.join(again.root, ".windows"));
  fs.writeFileSync(path.join(again.root, ".windows/install.json"), JSON.stringify({ revision: again.head, questHelper: true }));
  await again.run();
  assert.equal(again.questions().length, 1);
  assert.deepEqual(again.work(), ["tools", "runelite", "shortcut", "play"]);
});

test("run again with nothing to add, it repairs the build", async t => {
  const c = checkout(t);
  await c.run();
  c.events.length = 0;
  await c.run();
  assert.deepEqual(c.work(), ["tools", "dependencies", "server", "cache", "client", "shortcut", "play"]);
});

test("Setup refuses while a server uses the saves, however it was started", async t => {
  const c = checkout(t);
  put(c.root, { "server/data/saves/players.sqlite.pid": String(process.pid) });
  await assert.rejects(c.run(), /running/);
  assert.deepEqual(c.events, []);
});
