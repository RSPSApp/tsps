const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const { DatabaseSync } = require("node:sqlite");
const { test } = require("node:test");
const { tempDir, serve, git, put, commit, read } = require("./helpers.cjs");
const { update, finishInterrupted } = require("../scripts/lib/update.cjs");
const { PlayerError } = require("../scripts/lib/report.cjs");

const repo = path.join(__dirname, "../..");
const MINE = { ".env": "MY=1", "server/data/definitions/world.local.json": "{\"mine\":1}", "server/plugins/imported/x/X.plugin.js": "x", "runelite-gateway/keys/rsa.txt": "key",
  "server/data/saves/party-room.json": "hats", "server/data/saves/Bans.txt": "badguy\n" };
const BUILDS = { "server/dist/Server.js": "old server", "client/build/index.html": "old client" };
const IGNORE = "/.tsps/\n.env\ndist/\n/client/build\nnode_modules\n*.sqlite\n*.sqlite.pid\nrecovery/\nworld.local.json\n/server/plugins/imported/\nkeys/\n";

/** An installed world one version behind "GitHub". */
function world(t, { next = {}, relationship = "ahead", fail } = {}) {
  const upstream = tempDir(t, "upstream");
  git(upstream, "init", "-q", "-b", "main");
  git(upstream, "config", "uploadpack.allowAnySHA1InWant", "true");
  const shared = Object.fromEntries(["SavesInUse.js", "RecoveryFile.js"].map(name => [`server/plugins/persistence/${name}`, fs.readFileSync(path.join(repo, "server/plugins/persistence", name), "utf8")]));
  const old = commit(upstream, { ...shared, ".gitignore": IGNORE, "play/scripts/cli.cjs": "1", "server/a.js": "old", "yarn.lock": "1", "server/yarn.lock": "1", "client/yarn.lock": "1", "server/data/saves/Bans.txt": "" });
  const root = tempDir(t);
  git(root, "clone", "-q", upstream, ".");
  put(root, { ...MINE, ...BUILDS });
  const db = new DatabaseSync(path.join(root, "server/data/saves/players.sqlite"));
  try { db.exec("CREATE TABLE player_saves (username TEXT)"); } finally { db.close(); }
  git(upstream, "config", "core.ignorecase", "false");
  const to = commit(upstream, { "server/a.js": "new", ...next });
  const events = [];
  const parts = Object.fromEntries(["tools", "dependencies", "server", "cache", "client"].map(name => [name, async () => {
    events.push(name);
    // Going back installs the old dependencies again; those are still in the private cache.
    if (name === fail && events.filter(event => event === name).length === 1) { put(root, { "server/dist/half.js": "half" }); throw new PlayerError(`${name} broke`); }
    if (name === "server") put(root, { "server/dist/Server.js": "new server" });
    if (name === "client") put(root, { "client/build/index.html": "new client" });
  }]));
  const json = body => new Response(JSON.stringify(body), { headers: { "content-type": "application/json" } });
  const fetch = async url => json(String(url).includes("/compare/") ? { status: relationship } : { workflow_runs: [{ head_sha: to }] });
  const snapshot = () => Object.fromEntries(fs.readdirSync(root, { recursive: true, withFileTypes: true })
    .filter(entry => entry.isFile()).map(entry => path.relative(root, path.join(entry.parentPath, entry.name)).replaceAll("\\", "/"))
    .filter(name => !/^\.(git|tsps)\//.test(name)).sort().map(name => [name, read(root, name)]));
  return { root, old, to, events, snapshot, head: () => git(root, "rev-parse", "HEAD"), run: options => update(root, { fetch, url: upstream, parts, say: () => {}, ...options }) };
}

test("an update brings the new version and keeps everything of the player's", async t => {
  const w = world(t);
  const characters = w.snapshot()["server/data/saves/players.sqlite"];
  const result = await w.run();
  assert.equal(w.snapshot()["server/data/saves/players.sqlite"], characters);
  assert.deepEqual([result.from, result.to, w.head()], [w.old, w.to, w.to]);
  assert.equal(read(w.root, "server/a.js"), "new");
  assert.equal(read(w.root, "server/dist/Server.js"), "new server");
  for (const [file, text] of Object.entries(MINE)) assert.equal(read(w.root, file), text, file);
  assert.deepEqual(w.events, ["tools", "server", "cache", "client"]);
  for (const left of ["update.json", "carry", "previous"]) assert.equal(fs.existsSync(path.join(w.root, ".tsps", left)), false, left);
});

for (const file of ["yarn.lock", "server/yarn.lock", "client/yarn.lock"]) test(`dependencies are installed again when ${file} changed`, async t => {
  const w = world(t, { next: { [file]: "2" } });
  await w.run();
  assert.deepEqual(w.events, ["tools", "dependencies", "server", "cache", "client"]);
});

for (const relationship of ["behind", "identical"]) test(`nothing changes when this version is already ${relationship === "behind" ? "newer" : "the newest"}`, async t => {
  const w = world(t, { relationship });
  const before = w.snapshot();
  const result = await w.run();
  assert.equal(result.to, result.from);
  assert.deepEqual([w.head(), w.snapshot(), w.events], [w.old, before, []]);
});

for (const [relationship, stops] of [["identical", 0], ["ahead", 1]]) test(`a running game is ${stops ? "stopped once for a new version" : "left running when there is no new version"}`, async t => {
  const w = world(t, { relationship });
  const inUse = "server/data/saves/players.sqlite.pid";
  put(w.root, { [inUse]: String(serve(t, w.root)) });
  let stopped = 0;
  await w.run({ stopFirst: async () => { stopped++; fs.rmSync(path.join(w.root, inUse)); } });
  assert.deepEqual([stopped, w.head()], [stops, stops ? w.to : w.old]);
});

for (const [name, change, expected] of [
  ["edits code", w => put(w.root, { "server/a.js": "mine" }), /server\/a\.js/],
  ["switches branch", w => git(w.root, "checkout", "-qb", "feature"), /feature/],
  ["commits", w => commit(w.root, { "server/a.js": "mine" }), /changed while/],
]) test(`Update changes nothing when the player ${name} while it waits for an answer`, async t => {
  const w = world(t);
  let changed;
  await assert.rejects(w.run({ stopFirst: async () => { change(w); changed = [w.head(), git(w.root, "branch", "--show-current"), w.snapshot()]; } }),
    error => error instanceof PlayerError && expected.test(error.message));
  assert.deepEqual([[w.head(), git(w.root, "branch", "--show-current"), w.snapshot()], w.events], [changed, []]);
});

test("a download that fails leaves a running game running", async t => {
  const w = world(t);
  let stopped = 0;
  await assert.rejects(w.run({ url: path.join(w.root, "no-such-place"), stopFirst: async () => { stopped++; } }), PlayerError);
  assert.deepEqual([stopped, w.head(), w.events], [0, w.old, []]);
});

test("a cut-off update is finished with the game stopped, even when there is no new version", async t => {
  const w = world(t, { relationship: "identical" });
  put(w.root, { ".tsps/update.json": { from: w.old, to: w.to, stage: "carry", dependencies: false } });
  const inUse = "server/data/saves/players.sqlite.pid";
  put(w.root, { [inUse]: String(serve(t, w.root)) });
  await w.run({ stopFirst: async () => fs.rmSync(path.join(w.root, inUse)) });
  assert.equal(fs.existsSync(path.join(w.root, ".tsps/update.json")), false);
});

for (const [name, prepare, expected, options] of [
  ["the player has commits of their own", () => {}, /changes of your own/, { relationship: "diverged" }],
  ["GitHub can't say how the versions relate", () => {}, /try again later/i, { relationship: "?" }],
  ["another branch is checked out", w => git(w.root, "checkout", "-qb", "feature"), /feature/],
  ["code was edited", w => put(w.root, { "server/a.js": "mine" }), /server\/a\.js/],
  ["a file of theirs is where a new one goes", w => put(w.root, { "server/b.js": "mine" }), /server\/b\.js/, { next: { "server/b.js": "new" } }],
  ["the game is running", (w, t) => put(w.root, { "server/data/saves/players.sqlite.pid": String(serve(t, w.root)) }), /running/],
  ["a character is waiting to be restored", w => put(w.root, { "server/data/saves/recovery/2026-12-30T10-00-00-000Z-0123456789abcdef.json": "{\n  \"key\": \"zezima\",\n}" }), /zezima/],
  ["the new version has no Windows files", () => {}, /try again later/i, { next: { "play/scripts/cli.cjs": null } }],
]) test(`Update changes nothing when ${name}`, async t => {
  const w = world(t, options);
  prepare(w, t);
  const before = w.snapshot();
  await assert.rejects(w.run(), error => error instanceof PlayerError && expected.test(`${error.message} ${error.fix}`));
  assert.deepEqual([w.head(), w.snapshot(), w.events], [w.old, before, []]);
});

for (const fail of ["dependencies", "server", "cache", "client"]) test(`when ${fail} fails, the old version is back exactly as it was`, async t => {
  const w = world(t, { fail, next: { "yarn.lock": "2", "server/new.js": "new" } });
  const before = w.snapshot();
  await assert.rejects(w.run(), error => /old version is back/.test(error.message));
  assert.deepEqual([w.head(), w.snapshot()], [w.old, before]);
});

test("a cut-off or failed checkout leaves none of the new version's files", async t => {
  const w = world(t, { next: { "server/plugins/New.plugin.js": "new" } });
  const before = w.snapshot();
  git(w.root, "fetch", "-q", "origin", w.to);
  put(w.root, { ".tsps/update.json": { from: w.old, to: w.to, stage: "moving", dependencies: false }, "server/plugins/New.plugin.js": "new", ".git/index.lock": "" });
  put(w.root, { ".tsps/carry/carried.json": { from: w.old, target: w.to, files: ["server/data/saves/Bans.txt"] }, ".tsps/carry/files/server/data/saves/Bans.txt": "badguy\n" });
  assert.equal(await finishInterrupted(w.root, { say: () => {}, parts: {} }), true);
  assert.deepEqual(w.snapshot(), before);
});

test("a cut-off update that brings a save file the player already had keeps the player's", async t => {
  const HATS = "server/data/saves/party-room.json";
  const w = world(t, { next: { [HATS]: "shipped" } });
  const before = w.snapshot();
  git(w.root, "fetch", "-q", "origin", w.to);
  put(w.root, { ".tsps/update.json": { from: w.old, to: w.to, stage: "moving", dependencies: false }, [HATS]: "shipped",
    ".tsps/carry/carried.json": { from: w.old, target: w.to, files: [HATS, "server/data/saves/Bans.txt"] }, [`.tsps/carry/files/${HATS}`]: "hats", ".tsps/carry/files/server/data/saves/Bans.txt": "badguy\n" });
  await finishInterrupted(w.root, { say: () => {}, parts: {} });
  assert.deepEqual(w.snapshot(), before);
});

test("a save file changed since a cut-off update stays, and the older copy is kept aside", async t => {
  const HATS = "server/data/saves/party-room.json";
  const w = world(t);
  const said = [];
  git(w.root, "fetch", "-q", "origin", w.to);
  put(w.root, { ".tsps/update.json": { from: w.old, to: w.to, stage: "moving", dependencies: false }, [HATS]: "newer hats",
    ".tsps/carry/carried.json": { from: w.old, target: w.to, files: [HATS] }, [`.tsps/carry/files/${HATS}`]: "hats" });
  await finishInterrupted(w.root, { say: line => said.push(line), parts: {} });
  assert.equal(read(w.root, HATS), "newer hats");
  const [aside] = fs.readdirSync(path.join(w.root, ".tsps/backups"));
  assert.equal(read(w.root, `.tsps/backups/${aside}/party-room.json`), "hats");
  assert.match(said.join(), /party-room\.json/);
});

test("an old build left by an earlier update is never put back", async t => {
  const w = world(t, { fail: "client" });
  put(w.root, { ".tsps/previous/server-dist/Server.js": "ancient", ".tsps/previous/client-build/index.html": "ancient" });
  const before = w.snapshot();
  await assert.rejects(w.run(), /old version is back/);
  assert.deepEqual(w.snapshot(), before);
});

test("a file renamed only in capitals doesn't block the update", async t => {
  const w = world(t, { next: { "server/a.js": null, "server/A.js": "new" } });
  await w.run();
  assert.equal(w.head(), w.to);
  assert.equal(read(w.root, "server/A.js"), "new");
});

test("an interrupted update is undone even when the server's own files are missing", async t => {
  const w = world(t);
  put(w.root, { ".tsps/update.json": { from: w.old, to: w.old, stage: "moving", dependencies: false }, "server/plugins/persistence/SavesInUse.js": null });
  assert.equal(await finishInterrupted(w.root, { say: () => {}, parts: {} }), true);
  assert.ok(fs.existsSync(path.join(w.root, "server/plugins/persistence/SavesInUse.js")));
});

test("a full clone keeps its history", async t => {
  const w = world(t);
  await w.run();
  assert.equal(git(w.root, "rev-list", "--count", "HEAD"), "2");
});

for (const stage of ["carry", "moving", "moved", "reset"]) test(`an update cut off at "${stage}" goes back to the old version`, async t => {
  const w = world(t, { next: { "server/new.js": "new" } });
  const before = w.snapshot();
  // Rebuild by hand what a power cut leaves, from what a finished stage has done.
  const data = path.join(w.root, ".tsps");
  put(w.root, { ".tsps/update.json": { from: w.old, to: w.to, stage: stage === "carry" ? "carry" : "moving", dependencies: false } });
  if (stage !== "carry") {
    git(w.root, "fetch", "-q", "origin", w.to);
    put(w.root, { ".tsps/carry/carried.json": { from: w.old, target: w.to, files: ["server/data/saves/Bans.txt"] }, ".tsps/carry/files/server/data/saves/Bans.txt": "badguy\n" });
  }
  if (stage === "moved" || stage === "reset") {
    fs.mkdirSync(path.join(data, "previous"), { recursive: true });
    fs.renameSync(path.join(w.root, "server/dist"), path.join(data, "previous", "server-dist"));
  }
  if (stage === "reset") {
    git(w.root, "reset", "-q", "--hard", w.to);
    put(w.root, { "server/dist/Server.js": "half built", ".git/index.lock": "" });
  }
  assert.equal(await finishInterrupted(w.root, { say: () => {}, parts: {} }), true);
  assert.deepEqual([w.head(), w.snapshot()], [w.old, before]);
  assert.equal(await finishInterrupted(w.root, { say: () => {}, parts: {} }), false);
});

test("a save git ignores, which the new version ships, stays the player's", async t => {
  const CLANS = "server/data/saves/recovery/clans.json";
  for (const fail of [undefined, "client"]) {
    const w = world(t, { next: { ".gitignore": IGNORE.replace("recovery/\n", ""), [CLANS]: "shipped" }, fail });
    put(w.root, { [CLANS]: "my clans" });
    const before = w.snapshot();
    if (fail) { await assert.rejects(w.run(), /old version is back/); assert.deepEqual(w.snapshot(), before); }
    else { await w.run(); assert.equal(w.head(), w.to); }
    assert.equal(read(w.root, CLANS), "my clans");
  }
});

test("a file of the player's where the new version has a folder stops the update", async t => {
  const w = world(t, { next: { "server/plugins/mine/x.js": "new" } });
  put(w.root, { "server/plugins/mine": "my notes" });
  await assert.rejects(w.run(), /server\/plugins\/mine,/);
  assert.equal(read(w.root, "server/plugins/mine"), "my notes");
  assert.equal(w.head(), w.old);
});
