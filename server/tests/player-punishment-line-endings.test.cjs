// A hand-edited Bans.txt or Mutes.txt (Windows line endings, any case) still bans or mutes each name, and ::unban/::unmute remove it.
const assert = require("node:assert/strict");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const { test } = require("node:test");
const { PlayerPunishment } = require("../dist/util/PlayerPunishment");

test("names on CRLF lines are read without the carriage return", (t) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "punish-"));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  fs.writeFileSync(path.join(dir, "Bans.txt"), "alice\r\nbob\r\ncarol\n");
  const list = [];
  PlayerPunishment.initializeList(dir + path.sep, "Bans", list);
  assert.deepEqual(list.filter(Boolean), ["alice", "bob", "carol"]);
});

test("hand-added names in any case, on CRLF lines, are banned and muted, and unban/unmute removes them for good", async (t) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "punish-"));
  const cwd = process.cwd();
  process.chdir(dir);
  t.after(() => { process.chdir(cwd); fs.rmSync(dir, { recursive: true, force: true }); PlayerPunishment.AccountsBanned = []; PlayerPunishment.AccountsMuted = []; });
  t.mock.method(PlayerPunishment, "saveOnlineAccount", () => {}); // no online players here
  fs.mkdirSync("data/saves", { recursive: true });
  fs.writeFileSync("data/saves/Bans.txt", "Alice\r\nbob\r\n");
  fs.writeFileSync("data/saves/Mutes.txt", "carol\r\n");
  PlayerPunishment.init();
  assert.deepEqual([PlayerPunishment.banned("alice"), PlayerPunishment.banned("Bob"), PlayerPunishment.muted("Carol")], [true, true, true]);
  PlayerPunishment.unban("Bob");
  PlayerPunishment.unmute("Carol");
  await PlayerPunishment.flush();
  PlayerPunishment.init(); // a restart reads the files again
  assert.deepEqual([PlayerPunishment.banned("alice"), PlayerPunishment.banned("bob"), PlayerPunishment.muted("carol")], [true, false, false]);
});
