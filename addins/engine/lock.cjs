"use strict";

// addin.lock.json: a fingerprint of every part of main that an addin builds on, written after testing (`yarn addin lock <name>`). When
// main changes such a part, plan.cjs warns.

const { execFileSync } = require("node:child_process");
const fs = require("node:fs");
const path = require("node:path");
const { makePlan } = require("./plan.cjs");
const { writeFile } = require("./ids.cjs");

function commitOf(root) {
  try { return execFileSync("git", ["rev-parse", "HEAD"], { cwd: root, encoding: "utf8", stdio: ["ignore", "pipe", "ignore"] }).trim(); }
  catch { return ""; }
}

/** Writes the lock and the commit of main (`tsps` in addin.json). Returns { parts, commit }. */
function lock(root, name, options = {}) {
  const plan = makePlan(root, options);
  const addin = plan.addins.find((one) => one.name === name);
  if (!addin) throw new Error(`No addin "${name}" in ${plan.installed}`);
  if (!addin.active) throw new Error(`${name} is off: ${addin.reason}`);
  const commit = commitOf(root);
  const parts = Object.fromEntries(Object.entries(plan.fingerprints.get(name) ?? {}).sort(([a], [b]) => a < b ? -1 : 1));
  writeFile(path.join(addin.folder, "addin.lock.json"), `${JSON.stringify({ tsps: commit, parts }, null, 2)}\n`);
  if (commit) {
    const file = path.join(addin.folder, "addin.json");
    writeFile(file, `${JSON.stringify({ ...JSON.parse(fs.readFileSync(file, "utf8")), tsps: commit }, null, 2)}\n`);
  }
  return { parts: Object.keys(parts).length, commit };
}

module.exports = { lock, commitOf };
