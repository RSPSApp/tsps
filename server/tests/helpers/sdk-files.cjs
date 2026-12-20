"use strict";

// The SDK's source files by owner: a core file (Sdk, Queries, PlayerActions) plus the topic files installed on its class
// (their header says "Installed on X.prototype by <Core>.PlayerSdk.js"). Ratchet tests count a core's files together, so
// moving a method into a topic file neither hides it from a ceiling nor raises one.
const fs = require("node:fs");
const path = require("node:path");

const DIR = path.join(__dirname, "../../plugins/player-sdk");
const walk = (dir) => fs.readdirSync(dir, { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? walk(path.join(dir, e.name)) : [path.join(dir, e.name)]));
const all = walk(DIR).filter((file) => file.endsWith(".js"));
const owner = (file) => {
  if (path.dirname(file) === DIR) return path.basename(file);
  return /^\/\/ .*\bby (\w+\.PlayerSdk\.js)/m.exec(fs.readFileSync(file, "utf8").slice(0, 600))?.[1] ?? null; // null: a folder the ratchets never scanned (plan/, ...)
};

/** { "Queries.PlayerSdk.js": [paths...] } for every file under plugins/player-sdk. */
function byOwner() {
  const out = new Map();
  for (const file of all) {
    const key = owner(file);
    if (!key) continue;
    if (!out.has(key)) out.set(key, []);
    out.get(key).push(file);
  }
  return out;
}

/** The text of a core and its topic files. */
const textOf = (core) => (byOwner().get(core) ?? []).map((file) => fs.readFileSync(file, "utf8")).join("\n");

module.exports = { DIR, all, byOwner, owner, textOf };
