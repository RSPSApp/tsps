const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const { spawnSync } = require("node:child_process");
const { test } = require("node:test");
const { tempDir } = require("./helpers.cjs");

const windows = path.join(__dirname, "..");
const skip = process.platform !== "win32" && "needs Windows";

function install(t, withNode) {
  const root = path.join(tempDir(t), "tsps");
  fs.cpSync(windows, path.join(root, "windows"), { recursive: true });
  if (withNode) {
    const { version } = require("../scripts/tools.json").node;
    const folder = path.join(root, ".windows", "tools", `node-${version}`);
    fs.mkdirSync(folder, { recursive: true });
    fs.copyFileSync(process.execPath, path.join(folder, "node.exe"));
  }
  return root;
}
// A double-click runs: cmd /c ""<file>" "
const click = (root, name, args = "") => spawnSync(process.env.ComSpec, ["/d", "/s", "/c", `""${path.join(root, "windows", name)}" ${args}"`],
  { encoding: "utf8", windowsVerbatimArguments: true, input: "", timeout: 60000 });

test("a double-click file works from a folder with spaces, & and brackets", { skip }, t => {
  const root = install(t, true);
  const result = click(root, "Stop.cmd", "--help");
  assert.equal(result.status, 0, result.stdout + result.stderr);
  assert.match(result.stdout, /Stop/);
});

test("Setup can fetch Node into a folder with square brackets", { skip }, t => {
  const root = install(t, false);
  const source = tempDir(t);
  fs.mkdirSync(path.join(source, "node-x"));
  fs.copyFileSync(process.execPath, path.join(source, "node-x", "node.exe"));
  const zip = path.join(path.dirname(source), "node.zip");
  assert.equal(spawnSync(path.join(process.env.SystemRoot, "System32", "tar.exe"), ["-a", "-cf", zip, "node-x"], { cwd: source }).status, 0);
  const file = path.join(root, "windows/scripts/tools.json");
  const tools = JSON.parse(fs.readFileSync(file, "utf8"));
  tools.node = { version: "0", url: String(require("node:url").pathToFileURL(zip)), sha256: require("node:crypto").createHash("sha256").update(fs.readFileSync(zip)).digest("hex"), folder: "node-x", exe: "node.exe" };
  fs.writeFileSync(file, JSON.stringify(tools));
  const result = click(root, "Setup.cmd", "--help");
  assert.equal(result.status, 0, result.stdout + result.stderr);
  assert.match(result.stdout, /Setup:/);
});

test("before Setup, the other files say to run Setup and fail", { skip }, t => {
  const result = click(install(t, false), "Play.cmd");
  assert.notEqual(result.status, 0);
  assert.match(result.stdout, /Setup\.cmd/);
});

test("every double-click file is a single line", () => {
  const files = fs.readdirSync(windows).filter(name => name.endsWith(".cmd"));
  assert.equal(files.length, 7);
  for (const file of files) assert.equal(fs.readFileSync(path.join(windows, file), "utf8").trim().split("\n").length, 1, file);
});
