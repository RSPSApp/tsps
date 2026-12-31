const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const { test } = require("node:test");
const { tempDir, serve, git, put, commit, read } = require("./helpers.cjs");
const { setup } = require("../scripts/lib/setup.cjs");
const { writeDefaultEnv } = require("../scripts/lib/build.cjs");
const { readInstall } = require("../scripts/lib/layout.cjs");
const { PlayerError } = require("../scripts/lib/report.cjs");

const HERE = `${process.platform}-${process.arch}`;
const ENV = "HOST=127.0.0.1\nWEBSOCKET_BIND_HOST=127.0.0.1\n";
const BUILT = { "server/dist/Server.js": "x", "client/build/index.html": "x" };

/** A checkout and a Setup whose slow parts only record that they ran. `fail` names one that fails. */
function checkout(t, { fail, answers = {} } = {}) {
  const root = tempDir(t);
  git(root, "init", "-q", "-b", "main");
  fs.cpSync(path.join(__dirname, "../../server/plugins/persistence/SavesInUse.js"), path.join(root, "server/plugins/persistence/SavesInUse.js"));
  const head = commit(root, { ".gitignore": "/.tsps/\n.env\ndist\nbuild\n*.pid\n" });
  const events = [];
  const tools = [];
  const repaired = [];
  const parts = Object.fromEntries(["tools", "dependencies", "server", "cache", "client", "questHelper", "runelite", "repairExtras", "shortcut", "play"].map(name => [name, async (_, given) => {
    if (name === "tools") tools.push(...given);
    if (name === "repairExtras") repaired.push(...given);
    if (name !== "repairExtras") events.push(name);
    if (name === fail) throw new PlayerError(`${name} broke`);
    if (name === "client") put(root, BUILT);
    return [];
  }]));
  const ask = async (question, preset) => {
    events.push(`? ${question}`);
    const key = Object.keys(answers).find(name => question.includes(name));
    return key ? answers[key] : preset;
  };
  const pc = { platform: "win32", arch: "x64", build: 26100, freeBytes: 2 ** 40, root: "C:\\tsps" };
  return { root, head, events, tools, repaired, run: source => setup(root, { ask, parts, pc, offerRunelite: true, source: { newestDeployed: async () => null, relation: async () => "behind", ...source } }), stopFailing: () => { fail = undefined; }, work: () => events.filter(event => !event.startsWith("?")), questions: () => events.filter(event => event.startsWith("?")) };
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
  assert.deepEqual(readInstall(c.root), { revision: c.head, system: HERE, questHelper: true });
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

test("run again with nothing to add, it also repairs the extras that are there", async t => {
  const c = checkout(t, { answers: { RuneLite: true } });
  await c.run();
  assert.deepEqual(c.repaired, []);
  c.tools.length = 0;
  await c.run();
  assert.deepEqual(c.repaired, ["questHelper", "runelite"]);
  assert.ok(c.tools.includes("jdk21") && c.tools.includes("jdk17"));
});

test("a folder that came from another system is built again even when only an extra is added", async t => {
  const c = checkout(t, { answers: { RuneLite: true } });
  put(c.root, { ...BUILT, ".tsps/install.json": { revision: c.head, system: "plan9-mips", questHelper: true } });
  await c.run();
  assert.ok(c.work().includes("dependencies"));
  assert.deepEqual(c.repaired, ["questHelper"]);
});

test("run again to add RuneLite, it asks only about RuneLite and doesn't rebuild the game", async t => {
  const c = checkout(t, { answers: { RuneLite: false } });
  await c.run();
  c.events.length = 0;
  const again = checkout(t, { answers: { RuneLite: true } });
  put(again.root, BUILT);
  fs.mkdirSync(path.join(again.root, ".tsps"));
  fs.writeFileSync(path.join(again.root, ".tsps/install.json"), JSON.stringify({ revision: again.head, system: HERE, questHelper: true }));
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
  put(c.root, { "server/data/saves/players.sqlite.pid": String(serve(t, c.root)) });
  await assert.rejects(c.run(), /running/);
  assert.deepEqual(c.events, []);
});

const UP = "b".repeat(40);
test("a ZIP is connected to its updates before it is built", async t => {
  const c = checkout(t);
  fs.renameSync(path.join(c.root, ".git"), path.join(c.root, "..", "upstream.git"));
  let converted;
  await c.run({ newestDeployed: async () => ({ sha: UP }), zipToClone: async (root, sha) => { converted = sha; c.events.push("zip"); fs.renameSync(path.join(root, "..", "upstream.git"), path.join(root, ".git")); return ["a note"]; } });
  assert.equal(converted, UP);
  assert.deepEqual(c.work().slice(0, 3), ["tools", "zip", "dependencies"]);
  assert.equal(readInstall(c.root).revision, c.head);
});

test("a ZIP is still built when GitHub can't be reached, and the player is told", async t => {
  const c = checkout(t);
  fs.rmSync(path.join(c.root, ".git"), { recursive: true, force: true });
  const { notes } = await c.run({ newestDeployed: async () => null });
  assert.match(notes.join(), /Update won't work/);
  assert.equal(c.work().at(-1), "play");
});

for (const accept of [true, false]) test(`when the newest code doesn't build, the last working version is offered (${accept ? "yes" : "no"})`, async t => {
  const c = checkout(t, { fail: "client", answers: { "last version": accept } });
  const moves = [];
  const source = { newestDeployed: async () => ({ sha: UP }), moveTo: async (root, sha) => { moves.push(sha); c.stopFailing(); } };
  if (accept) await c.run(source); else await assert.rejects(c.run(source), /client broke/);
  assert.deepEqual(moves, accept ? [UP] : []);
});

test("when that version can't be had either, the player hears why the build failed", async t => {
  const c = checkout(t, { fail: "client" });
  await assert.rejects(c.run({ newestDeployed: async () => ({ sha: UP }), moveTo: async () => { throw new PlayerError("no internet"); } }), /client broke/);
});

test("a clone with commits of its own is never moved to another version", async t => {
  const c = checkout(t, { fail: "client", answers: { "last version": true } });
  let moved = false;
  await assert.rejects(c.run({ newestDeployed: async () => ({ sha: UP }), relation: async () => "diverged", moveTo: async () => { moved = true; } }), /client broke/);
  assert.equal(moved, false);
});

test("someone's edited clone is never moved to another version", async t => {
  const c = checkout(t, { fail: "client", answers: { "last version": true } });
  commit(c.root, { "server/a.js": "1" });
  put(c.root, { "server/a.js": "2" });
  await assert.rejects(c.run({ newestDeployed: async () => ({ sha: UP }), moveTo: () => assert.fail("moved") }), /client broke/);
  assert.ok(!c.questions().some(question => /last version/.test(question)));
});

test("a cut-off update is finished first, even when the computer no longer passes the checks", async t => {
  const c = checkout(t);
  put(c.root, { ".tsps/update.json": { from: c.head, to: c.head, stage: "carry" } });
  await assert.rejects(setup(c.root, { ask: async () => true, pc: { platform: "win32", arch: "x64", build: 26100, freeBytes: 0, root: "C:\\tsps" } }), /free space/);
  assert.equal(fs.existsSync(path.join(c.root, ".tsps/update.json")), false);
});

test("a first Setup that stopped halfway isn't asked for the full space again", async t => {
  const c = checkout(t);
  const pc = freeGb => ({ platform: "win32", arch: "x64", build: 26100, freeBytes: freeGb * 2 ** 30, root: "C:\\tsps" });
  const parts = { tools: async () => {}, dependencies: async () => { throw new PlayerError("the server is down"); } };
  const run = freeGb => setup(c.root, { ask: async () => false, parts, pc: pc(freeGb), source: { newestDeployed: async () => null } });
  await assert.rejects(run(3.5), /5 GB/);
  await assert.rejects(run(6), /server is down/);
  await assert.rejects(run(3.5), /server is down/);
  await assert.rejects(run(0.5), /1 GB/);
});
