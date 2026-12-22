// A hand-edited Bans.txt or Mutes.txt with Windows line endings still bans or mutes each name.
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
