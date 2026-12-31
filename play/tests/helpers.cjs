const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");

/** A folder with the characters that most often break Windows scripts, removed after the test. */
function tempDir(t, name = "a b & (c) [d]") {
  const base = fs.mkdtempSync(path.join(os.tmpdir(), "tsps-win-"));
  t.after(() => fs.rmSync(base, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 }));
  const folder = path.join(base, name);
  fs.mkdirSync(folder);
  return folder;
}

module.exports = { tempDir };

const { spawnSync } = require("node:child_process");
function git(cwd, ...args) {
  const result = spawnSync("git", ["-c", "user.name=t", "-c", "user.email=t@example.invalid", "-c", "core.autocrlf=false", ...args], { cwd, encoding: "utf8" });
  if (result.status !== 0) throw new Error(`git ${args.join(" ")}: ${result.stderr}`);
  return result.stdout.trim();
}
/** Writes files (an object of path -> text or JSON value; null deletes) under root. */
function put(root, files) {
  for (const [name, value] of Object.entries(files)) {
    const file = path.join(root, name);
    if (value === null) { fs.rmSync(file, { force: true }); continue; }
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(file, typeof value === "string" ? value : `${JSON.stringify(value)}\n`);
  }
}
function commit(root, files, message = "change") {
  put(root, files);
  git(root, "add", "-A");
  git(root, "commit", "-qm", message);
  return git(root, "rev-parse", "HEAD");
}
const read = (root, name) => fs.readFileSync(path.join(root, name), "utf8");
const readJson = (root, name) => JSON.parse(read(root, name));

Object.assign(module.exports, { git, put, commit, read, readJson });
