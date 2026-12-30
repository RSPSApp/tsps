const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");

/** A folder with the characters that most often break Windows scripts, removed after the test. */
function tempDir(t, name = "a b & (c)") {
  const base = fs.mkdtempSync(path.join(os.tmpdir(), "tsps-win-"));
  t.after(() => fs.rmSync(base, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 }));
  const folder = path.join(base, name);
  fs.mkdirSync(folder);
  return folder;
}

module.exports = { tempDir };
