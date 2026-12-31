const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const { DatabaseSync } = require("node:sqlite");
const { test } = require("node:test");
const { tempDir, git, commit, put, read } = require("./helpers.cjs");
const { backup } = require("../scripts/lib/backup.cjs");

function database(root) {
  fs.mkdirSync(path.join(root, "server/data/saves"), { recursive: true });
  const db = new DatabaseSync(path.join(root, "server/data/saves/players.sqlite"));
  db.exec("PRAGMA journal_mode=WAL; CREATE TABLE player_saves (username TEXT, save_json TEXT)");
  return db;
}

test("before the first character there is nothing to back up", t => {
  assert.equal(backup(tempDir(t), { reason: "test" }), null);
});

test("a backup of a running game holds the last save, the settings and the add-ons", t => {
  const root = tempDir(t);
  const db = database(root);
  db.exec("INSERT INTO player_saves VALUES ('zezima', '{}')");
  put(root, { ".env": "A=1", "server/data/saves/party-room.json": "hats", "server/data/saves/players.sqlite.pid": "1",
    "server/data/definitions/world.local.json": "{}", "server/plugins/imported/x/X.plugin.js": "x", "server/data/map-edits/1.json": "{}",
    "server/data/client-artwork/a.png": "png", "runelite-gateway/keys/rsa.txt": "key", "server/data/assets/item/a.dat": "m" });
  let folder;
  try { folder = backup(root, { reason: "stop" }); } finally { db.close(); }
  const copy = new DatabaseSync(path.join(folder, "server/data/saves/players.sqlite"));
  try { assert.equal(copy.prepare("SELECT username FROM player_saves").get().username, "zezima"); } finally { copy.close(); }
  for (const file of [".env", "server/data/saves/party-room.json", "server/data/definitions/world.local.json", "server/plugins/imported/x/X.plugin.js",
    "server/data/map-edits/1.json", "server/data/client-artwork/a.png", "runelite-gateway/keys/rsa.txt", "server/data/assets/item/a.dat"]) {
    assert.equal(read(folder, file), read(root, file), file);
  }
  assert.deepEqual(fs.readdirSync(path.join(folder, "server/data/saves")).sort(), ["party-room.json", "players.sqlite"]);
});

test("placed NPCs are backed up apart, and only when the player placed any", t => {
  const root = tempDir(t);
  const file = "server/data/definitions/npc-spawns.json";
  git(root, "init", "-q");
  commit(root, { ".gitignore": "/.tsps/\n", [file]: [] });
  database(root).close();
  const first = backup(root, { reason: "test", now: new Date(1e12) });
  assert.equal(fs.existsSync(path.join(first, "placed npcs and custom items")), false);
  put(root, { [file]: [{ id: 1 }] });
  const second = backup(root, { reason: "test", now: new Date(2e12) });
  assert.equal(fs.existsSync(path.join(second, file)), false);
  assert.equal(read(second, `placed npcs and custom items/${file}`), read(root, file));
});

test("the 21st backup removes the oldest, and never a folder we didn't make", t => {
  const root = tempDir(t);
  database(root).close();
  put(root, { ".tsps/backups/2000-my own copy/players.sqlite": "mine" });
  const made = Array.from({ length: 21 }, (_, i) => backup(root, { reason: "test", now: new Date(Date.UTC(2027, 0, 1, 0, i)) }));
  assert.equal(fs.existsSync(made[0]), false);
  assert.ok(made.slice(1).every(folder => fs.existsSync(folder)));
  assert.equal(read(root, ".tsps/backups/2000-my own copy/players.sqlite"), "mine");
});

test("a backup that fails leaves nothing half made", t => {
  const root = tempDir(t);
  put(root, { "server/data/saves/players.sqlite": "not a database" });
  assert.throws(() => backup(root, { reason: "test" }));
  assert.deepEqual(fs.readdirSync(path.join(root, ".tsps/backups")), []);
});
