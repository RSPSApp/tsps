const assert = require("node:assert/strict");
const crypto = require("node:crypto");
const fs = require("node:fs");
const path = require("node:path");
const { spawnSync } = require("node:child_process");
const { pathToFileURL } = require("node:url");
const { test } = require("node:test");
const { tempDir } = require("./helpers.cjs");

const play = path.join(__dirname, "..");
const windows = process.platform === "win32";
const [folder, extension] = windows ? ["windows", ".cmd"] : process.platform === "darwin" ? ["mac", ".command"] : ["linux", ".sh"];
const exe = windows ? "node.exe" : "bin/node";

function putNode(home) {
  fs.mkdirSync(path.dirname(path.join(home, exe)), { recursive: true });
  fs.copyFileSync(process.execPath, path.join(home, exe));
}
function install(t, withNode) {
  const root = path.join(tempDir(t), "tsps");
  fs.cpSync(play, path.join(root, "play"), { recursive: true });
  if (withNode) putNode(path.join(root, ".tsps", "tools", `node-${require("../scripts/tools.json").node.version}`));
  return root;
}
/** As a double-click does it: Windows runs cmd /c ""<file>" ". */
function click(root, name, args = "") {
  const file = path.join(root, "play", folder, `${name}${extension}`);
  return windows
    ? spawnSync(process.env.ComSpec, ["/d", "/s", "/c", `""${file}" ${args}"`], { encoding: "utf8", windowsVerbatimArguments: true, input: "", timeout: 60000 })
    : spawnSync(file, args ? [args] : [], { encoding: "utf8", input: "", timeout: 60000 });
}

test("a file works from a folder with spaces, & and brackets", t => {
  const result = click(install(t, true), "Stop", "--help");
  assert.equal(result.status, 0, result.stdout + result.stderr);
  assert.match(result.stdout, /Stop/);
});

test("Setup fetches Node into such a folder, and refuses one that isn't what was expected", t => {
  const root = install(t, false);
  const source = tempDir(t);
  putNode(path.join(source, "node-x"));
  const archive = path.join(path.dirname(source), windows ? "node.zip" : "node.tar.gz");
  const packed = windows ? spawnSync(path.join(process.env.SystemRoot, "System32", "tar.exe"), ["-a", "-cf", archive, "node-x"], { cwd: source }) : spawnSync("tar", ["-czf", archive, "node-x"], { cwd: source });
  assert.equal(packed.status, 0);
  const file = path.join(root, "play/scripts/tools.json");
  const entry = sha256 => `    "${process.platform}-${process.arch}": ${JSON.stringify({ url: String(pathToFileURL(archive)), sha256, folder: "node-x", exe }).replaceAll('":"', '": "')}`;
  const pin = sha256 => fs.writeFileSync(file, `{\n  "node": {\n    "version": "0",\n${entry(sha256)}\n  }\n}\n`);
  pin("0".repeat(64));
  const refused = click(root, "Setup", "--help");
  assert.notEqual(refused.status, 0);
  assert.match(refused.stdout, /did not match/);
  pin(crypto.createHash("sha256").update(fs.readFileSync(archive)).digest("hex"));
  const result = click(root, "Setup", "--help");
  assert.equal(result.status, 0, result.stdout + result.stderr);
  assert.match(result.stdout, /Setup:/);
});

test("before Setup, the other files say to run Setup and fail", t => {
  const result = click(install(t, false), "Play");
  assert.notEqual(result.status, 0);
  assert.match(result.stdout, /Setup/);
});

test("Windows, Linux and Mac have the same files, and each names its own command", () => {
  const names = where => fs.readdirSync(path.join(play, where)).map(name => name.replace(/\.\w+$/, "")).sort();
  assert.deepEqual(names("linux"), names("windows"));
  assert.deepEqual(names("mac"), names("windows").filter(name => name !== "Play-RuneLite")); // RSProx has no Mac version.
  for (const where of ["windows", "linux", "mac"]) for (const name of fs.readdirSync(path.join(play, where))) {
    assert.match(fs.readFileSync(path.join(play, where, name), "utf8"), new RegExp(`run\\.(ps1|sh)" ${name.replace(/\.\w+$/, "").toLowerCase()} `), name);
  }
});

test("run.sh can read every Linux and Mac Node download from tools.json", () => {
  const lines = fs.readFileSync(path.join(play, "scripts/tools.json"), "utf8").split("\n");
  const { node } = require("../scripts/tools.json");
  for (const [key, entry] of Object.entries(node)) if (/^(linux|darwin)/.test(key)) {
    const line = lines.find(text => text.includes(`"${key}"`));
    for (const field of ["url", "sha256", "folder", "exe"]) assert.equal(new RegExp(`"${field}": "([^"]*)"`).exec(line)[1], entry[field]);
  }
});
