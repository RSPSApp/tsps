// Import the same pure engine the Hub client bundles. Never load or execute a downloaded plugin.
const fs = require("node:fs");
const path = require("node:path");
const { execFileSync } = require("node:child_process");
const ts = require("typescript");
const assert = require("node:assert/strict");
const dir = path.resolve(__dirname, "../plugins/quests/questhelper/native");
const source = "plugins/quest-helper/client/engine";
const repo = process.argv[2];
assert(repo, "Pass a tsps-plugins checkout and optionally --update");
function git(...args) {
  return execFileSync("git", ["-C", repo, ...args], { encoding: "utf8", maxBuffer: 64 * 1024 * 1024 });
}
const update = process.argv.includes("--update");
const revision = update ? git("rev-parse", "HEAD").trim() : require(dir + "/SOURCE.json").revision;
assert.match(revision, /^[a-f0-9]{40}$/);
const files = {};
for (const name of git("ls-tree", "--name-only", revision + ":" + source).trim().split("\n")) {
  if (!/^[a-zA-Z0-9_-]+\.(ts|json)$/.test(name) || name === "tsconfig.json") continue;
  const input = git("show", revision + ":" + source + "/" + name);
  if (name.endsWith(".json")) files[name] = input;
  else {
    const result = ts.transpileModule(input, {
      fileName: name, reportDiagnostics: true,
      compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020, newLine: ts.NewLineKind.LineFeed },
    });
    assert.equal(result.diagnostics.length, 0, name);
    files[name.replace(/\.ts$/, ".js")] =
      "// Generated from the Quest Helper Hub plugin by server/scripts/sync-quest-helper.cjs.\n" + result.outputText;
  }
}
assert(files["Guide.js"] && files["guides.json"] && files["NOTICE.json"]);
const sha256 = Object.fromEntries(Object.entries(files).map(([name, contents]) =>
  [name, require("node:crypto").createHash("sha256").update(contents).digest("hex")]));
files["SOURCE.json"] = JSON.stringify({ repository: "RSPSApp/tsps-plugins", revision, source, sha256 }, null, 2) + "\n";
for (const [name, contents] of Object.entries(files)) {
  const target = path.join(dir, name);
  if (update) fs.writeFileSync(target, contents);
  else assert(fs.readFileSync(target, "utf8") === contents, name + " differs from " + revision);
}
console.log(update ? "Imported" : "Verified", revision);
