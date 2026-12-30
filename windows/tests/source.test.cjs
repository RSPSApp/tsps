const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const { test } = require("node:test");
const { tempDir, git, put, commit, read } = require("./helpers.cjs");
const { gitIn } = require("../scripts/lib/git.cjs");
const { newestDeployed, relation, developmentReasons, zipToClone } = require("../scripts/lib/source.cjs");

const SHA = "a".repeat(40);
const reply = (body, { status = 200, type = "application/json" } = {}) => async () => new Response(typeof body === "string" ? body : JSON.stringify(body), { status, headers: { "content-type": type } });
const NPCS = "server/data/definitions/npc-spawns.json";
const CLI = { "windows/scripts/cli.cjs": "cli" };

test("the newest deployed commit is the last successful deploy's", async () => {
  assert.deepEqual(await newestDeployed({ fetch: reply({ workflow_runs: [{ head_sha: SHA }] }) }), { sha: SHA });
});

for (const [name, fetch] of [
  ["a Wi-Fi sign-in page", reply("<html>", { type: "text/html" })],
  ["GitHub's rate limit", reply({ message: "API rate limit exceeded" }, { status: 403 })],
  ["no connection", async () => { throw new TypeError("fetch failed"); }],
  ["no deploys", reply({ workflow_runs: [] })],
  ["something that isn't a commit", reply({ workflow_runs: [{ head_sha: "--upload-pack=x" }] })],
]) test(`${name} never picks a version`, async () => assert.equal(await newestDeployed({ fetch }), null));

test("how two commits relate comes from GitHub; a commit it doesn't know is the player's own", async () => {
  assert.equal(await relation(SHA, "b".repeat(40), { fetch: reply({ status: "ahead" }) }), "ahead");
  assert.equal(await relation(SHA, "b".repeat(40), { fetch: reply({ message: "Not Found" }, { status: 404 }) }), "diverged");
  assert.equal(await relation(SHA, "b".repeat(40), { fetch: reply("<html>", { type: "text/html" }) }), "unknown");
  assert.equal(await relation(SHA, SHA, { fetch: () => assert.fail("no need to ask") }), "identical");
});

test("a clone made with Windows line endings doesn't look changed", t => {
  const root = tempDir(t);
  git(root, "init", "-q", "-b", "main");
  commit(root, { "server/a.js": "1\n2\n" });
  put(root, { "server/a.js": "1\r\n2\r\n" });
  assert.deepEqual(developmentReasons(root, { git: gitIn(root) }), []);
});

test("a clone someone develops in is recognised, and playing isn't developing", t => {
  const root = tempDir(t);
  git(root, "init", "-q", "-b", "main");
  commit(root, { "server/a.js": "1", [NPCS]: [], "server/data/saves/Bans.txt": "" });
  const reasons = () => developmentReasons(root, { git: gitIn(root) });
  put(root, { [NPCS]: [{ id: 1 }], "server/data/saves/Bans.txt": "x", "server/data/saves/party-room.json": "{}", "server/plugins/mine.plugin.js": "x" });
  assert.deepEqual(reasons(), []);
  put(root, { "server/a.js": "2" });
  assert.match(reasons().join(), /server\/a\.js/);
  git(root, "add", "server/a.js");
  assert.equal(reasons().length, 1);
  git(root, "reset", "-q", "--hard");
  git(root, "checkout", "-qb", "feature");
  assert.match(reasons().join(), /feature/);
  git(root, "checkout", "-q", "--detach");
  assert.equal(reasons().length, 1);
});

/** The project on "GitHub", and a folder unpacked from a ZIP of an older or newer version. */
function zip(t, files) {
  const upstream = tempDir(t, "upstream");
  git(upstream, "init", "-q", "-b", "main");
  git(upstream, "config", "uploadpack.allowAnySHA1InWant", "true");
  const sha = commit(upstream, { ".gitignore": "/.windows/\n*.sqlite\n.env\n", "server/plugins/New.plugin.js": "new", [NPCS]: "[\n  {\"id\":1}\n]\n", "server/data/saves/Bans.txt": "", ...CLI });
  const root = tempDir(t);
  put(root, { ".gitignore": "/.windows/\n*.sqlite\n.env\n", "server/plugins/Removed.plugin.js": "old", [NPCS]: "[\n  {\"id\":0}\n]\n", "server/data/saves/Bans.txt": "", ...CLI, ...files });
  return { root, upstream, sha, convert: () => zipToClone(root, sha, { git: gitIn(root), url: upstream }) };
}

test("a ZIP becomes a clean clone of the deployed version", async t => {
  const { root, sha, convert } = zip(t, { ".env": "A=1" });
  assert.deepEqual(await convert(), []);
  assert.equal(git(root, "rev-parse", "HEAD"), sha);
  assert.equal(git(root, "branch", "--show-current"), "main");
  assert.equal(git(root, "status", "--porcelain"), "");
  assert.equal(fs.existsSync(path.join(root, "server/plugins/Removed.plugin.js")), false);
  assert.equal(read(root, ".env"), "A=1");
});

test("a ZIP someone has already played keeps their world", async t => {
  const { root, convert } = zip(t, { "server/data/saves/players.sqlite": "characters", "server/data/saves/party-room.json": "hats", "server/data/saves/Bans.txt": "badguy", [NPCS]: `${JSON.stringify([{ id: 0 }, { id: 9 }], null, 2)}\n` });
  const notes = await convert();
  assert.equal(read(root, "server/data/saves/players.sqlite"), "characters");
  assert.equal(read(root, "server/data/saves/party-room.json"), "hats");
  assert.equal(read(root, "server/data/saves/Bans.txt"), "badguy");
  assert.equal(notes.length, 1);
  assert.match(notes[0], /npc-spawns\.json/);
  const [saved] = fs.readdirSync(path.join(root, ".windows/backups"));
  assert.equal(JSON.parse(read(root, `.windows/backups/${saved}/npc-spawns.json`)).length, 2);
});

test("a conversion that was cut off is done again", async t => {
  const { root, sha, convert } = zip(t, {});
  put(root, { ".windows/zip-started": "" });
  git(root, "init", "-q", "-b", "main");
  await convert();
  assert.equal(git(root, "rev-parse", "HEAD"), sha);
  assert.equal(fs.existsSync(path.join(root, ".windows/zip-started")), false);
});
