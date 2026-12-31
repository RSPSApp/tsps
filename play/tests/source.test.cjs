const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const { DatabaseSync } = require("node:sqlite");
const { test } = require("node:test");
const { tempDir, git, put, commit, read } = require("./helpers.cjs");
const { gitIn } = require("../scripts/lib/git.cjs");
const { newestDeployed, relation, developmentReasons, zipToClone, halfConverted } = require("../scripts/lib/source.cjs");

const SHA = "a".repeat(40);
const reply = (body, { status = 200, type = "application/json" } = {}) => async () => new Response(typeof body === "string" ? body : JSON.stringify(body), { status, headers: { "content-type": type } });
const NPCS = "server/data/definitions/npc-spawns.json";
const CLI = { "play/scripts/cli.cjs": "cli" };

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
  const sha = commit(upstream, { ".gitignore": "/.tsps/\n*.sqlite\n.env\n", "server/plugins/New.plugin.js": "new", [NPCS]: "[\n  {\"id\":1}\n]\n", "server/data/saves/Bans.txt": "", ...CLI });
  const root = tempDir(t);
  put(root, { ".gitignore": "/.tsps/\n*.sqlite\n.env\n", "server/plugins/Removed.plugin.js": "old", [NPCS]: "[\n  {\"id\":0}\n]\n", "server/data/saves/Bans.txt": "", ...CLI, ...files });
  if (files["server/data/saves/players.sqlite"]) {
    fs.rmSync(path.join(root, "server/data/saves/players.sqlite"));
    const db = new DatabaseSync(path.join(root, "server/data/saves/players.sqlite"));
    try { db.exec(`CREATE TABLE ${files["server/data/saves/players.sqlite"]} (x)`); } finally { db.close(); }
  }
  return { root, upstream, sha, convert: () => zipToClone(root, sha, { git: gitIn(root), url: upstream }) };
}

test("a ZIP becomes a clean clone of the deployed version", async t => {
  const { root, sha, convert } = zip(t, { ".env": "A=1" });
  assert.match((await convert()).join("|"), /^Files that aren't part of this version were moved to [^|]*Removed\.plugin\.js\.$/);
  assert.equal(git(root, "rev-parse", "HEAD"), sha);
  assert.equal(git(root, "branch", "--show-current"), "main");
  assert.equal(git(root, "status", "--porcelain"), "");
  assert.equal(fs.existsSync(path.join(root, "server/plugins/Removed.plugin.js")), false);
  assert.equal(read(root, ".env"), "A=1");
});

test("a ZIP someone has already played keeps their world", async t => {
  const { root, convert } = zip(t, { "server/data/saves/players.sqlite": "characters", "server/data/saves/party-room.json": "hats", "server/data/saves/Bans.txt": "badguy", [NPCS]: `${JSON.stringify([{ id: 0 }, { id: 9 }], null, 2)}\n` });
  const notes = await convert();
  assert.match(read(root, "server/data/saves/players.sqlite"), /characters/);
  assert.equal(read(root, "server/data/saves/party-room.json"), "hats");
  assert.equal(read(root, "server/data/saves/Bans.txt"), "badguy");
  assert.match(notes.join(), /npc-spawns\.json/);
  assert.equal(JSON.parse(read(root, `.tsps/backups/${aside(root)}/${NPCS}`)).length, 2);
});

const aside = root => fs.readdirSync(path.join(root, ".tsps/backups")).find(name => name.startsWith("changed-"));

test("a player's own files in a ZIP are moved to a named folder, never deleted", async t => {
  const { root, convert } = zip(t, { "server/plugins/My.plugin.js": "mine", "my notes/a b.txt": "notes", "server/plugins/New.plugin.js": "my edit", "server/data/assets/item/a.dat": "model", "server/data/saves/clans.json": "clan" });
  const notes = await convert();
  assert.match(notes.join(), /My\.plugin\.js/);
  assert.equal(fs.existsSync(path.join(root, "server/plugins/My.plugin.js")), false);
  const folder = `.tsps/backups/${aside(root)}`;
  assert.deepEqual(["server/plugins/My.plugin.js", "my notes/a b.txt", "server/plugins/New.plugin.js"].map(file => read(root, `${folder}/${file}`)), ["mine", "notes", "my edit"]);
  assert.equal(read(root, "server/data/assets/item/a.dat"), "model");
  assert.equal(read(root, "server/data/saves/clans.json"), "clan");
});

test("trying a failed conversion again later doesn't bring old saves back", async t => {
  const files = { "server/data/saves/players.sqlite": "x", "server/data/saves/accounts.json": "day1", "server/data/saves/Bans.txt": "day1" };
  const { root, sha, upstream, convert } = zip(t, files);
  const broken = { ...gitIn(root), text: (...args) => { if (args[0] === "reset") { gitIn(root).text(...args); throw new Error("locked"); } return gitIn(root).text(...args); } };
  await assert.rejects(zipToClone(root, sha, { git: broken, url: upstream }), /locked/);
  assert.equal(halfConverted(root), true);
  assert.equal(read(root, "server/data/saves/Bans.txt"), "day1");
  put(root, { "server/data/saves/accounts.json": "day30", "server/data/saves/Bans.txt": "day30" });
  await convert();
  assert.equal(halfConverted(root), false);
  assert.equal(read(root, "server/data/saves/accounts.json"), "day30");
  assert.equal(read(root, "server/data/saves/Bans.txt"), "day30");
});

test("a power cut just after the new files arrive still keeps the ban list", async t => {
  const { root, sha, upstream, convert } = zip(t, { "server/data/saves/players.sqlite": "x", "server/data/saves/Bans.txt": "badguy" });
  const script = `const {gitIn}=require(process.argv[1]+"/git.cjs"),g=gitIn(process.argv[2]);const text=g.text;
    require(process.argv[1]+"/source.cjs").zipToClone(process.argv[2],process.argv[3],{url:process.argv[4],git:{...g,text:(...a)=>{const r=text(...a);if(a[0]==="reset")process.kill(process.pid,"SIGKILL");return r;}}})`;
  require("node:child_process").spawnSync(process.execPath, ["-e", script, path.join(__dirname, "../scripts/lib"), root, sha, upstream]);
  assert.equal(read(root, "server/data/saves/Bans.txt"), "");
  await convert();
  assert.equal(read(root, "server/data/saves/Bans.txt"), "badguy");
});

test("a conversion that was cut off is done again", async t => {
  const { root, sha, convert } = zip(t, {});
  put(root, { ".tsps/zip-started": "" });
  git(root, "init", "-q", "-b", "main");
  await convert();
  assert.equal(git(root, "rev-parse", "HEAD"), sha);
  assert.equal(fs.existsSync(path.join(root, ".tsps/zip-started")), false);
});

test("a folder in a ZIP with a repository of its own is moved aside whole", async t => {
  const { root, convert } = zip(t, { "server/plugins/Mine/Mine.plugin.js": "mine" });
  git(path.join(root, "server/plugins/Mine"), "init", "-q");
  commit(path.join(root, "server/plugins/Mine"), { "other.txt": "x" });
  await convert();
  assert.equal(fs.existsSync(path.join(root, "server/plugins/Mine")), false);
  assert.equal(read(root, `.tsps/backups/${aside(root)}/server/plugins/Mine/Mine.plugin.js`), "mine");
});

test("files that lost or gained their run permission don't look changed", { skip: process.platform === "win32" && "Windows has no such permission" }, async t => {
  const { root, convert } = zip(t, {});
  for (const entry of fs.readdirSync(root, { recursive: true, withFileTypes: true })) if (entry.isFile()) fs.chmodSync(path.join(entry.parentPath, entry.name), 0o755);
  await convert();
  const copies = path.join(root, ".tsps/backups");
  assert.equal(fs.existsSync(copies) && fs.existsSync(path.join(copies, aside(root) ?? "-", "play/scripts/cli.cjs")), false);
  fs.chmodSync(path.join(root, "play/scripts/cli.cjs"), 0o777);
  assert.deepEqual(developmentReasons(root, { git: gitIn(root) }), []);
});

test("a half-written file from a cut-off conversion is kept aside, not thrown away with the good copy", async t => {
  const { root, convert } = zip(t, { "server/data/saves/players.sqlite": "x" });
  put(root, { ".tsps/zip-started": { stage: "replacing", kept: { "server/data/saves/Bans.txt": "0" } }, ".tsps/zip-kept/server/data/saves/Bans.txt": "badguy", "server/data/saves/Bans.txt": "bad" });
  await convert();
  const copies = fs.readdirSync(path.join(root, ".tsps/backups")).filter(name => name.startsWith("changed-")).map(name => path.join(root, ".tsps/backups", name, "server/data/saves/Bans.txt"));
  assert.ok(copies.some(file => fs.existsSync(file) && fs.readFileSync(file, "utf8") === "badguy"));
});
