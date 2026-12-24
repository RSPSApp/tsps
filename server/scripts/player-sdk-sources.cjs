"use strict";

// Where the SDK's classes live, for the generators and the tests (one implementation, so they cannot disagree).
//
//   runtime/Sdk.PlayerSdk.js, Queries.PlayerSdk.js, PlayerActions.PlayerSdk.js   the three cores: the class, its state and its shared helpers
//   client/{read,queries,write,actions}/<Topic>.PlayerSdk.js, admin/, data/        topic files: the methods of one group about one topic
//
// A topic file holds one class per core it is installed on (`// Installed on PlayerSDK by Sdk.PlayerSdk.js` above the class), and
// exports `{ Sdk, Queries, Actions }` (runtime/Install.PlayerSdk.js lists them). The folder is the group, the file the topic.
const fs = require("node:fs");
const path = require("node:path");

const SDK = path.join(__dirname, "..", "plugins", "player-sdk");
const GROUP_DIRS = ["client/read", "client/queries", "client/write", "client/actions", "admin", "data"];
const CORES = {
  "Sdk.PlayerSdk.js": { key: "Sdk", className: "PlayerSDK" },
  "Queries.PlayerSdk.js": { key: "Queries", className: "ClientQueries" },
  "PlayerActions.PlayerSdk.js": { key: "Actions", className: "PlayerActions" },
};
const coreFile = (core) => path.join(SDK, "runtime", core);
const groupOf = (dir) => path.basename(dir);

/** Every topic file: { file, dir (client/read, admin, ...), group (read, admin, ...), topic (the file's name), title (its Topic: line) }. */
function topicFiles() {
  const out = [];
  for (const dir of GROUP_DIRS) {
    const full = path.join(SDK, dir);
    if (!fs.existsSync(full)) continue;
    for (const name of fs.readdirSync(full).sort()) {
      const file = path.join(full, name);
      if (!name.endsWith(".js")) continue;
      const text = fs.readFileSync(file, "utf8");
      if (!/^\/\/ Installed on \w+ by \S+\.PlayerSdk\.js/m.test(text)) continue; // a helper (Messages, Data, ...), not a mixin
      out.push({ file, dir, group: groupOf(dir), topic: name.split(".")[0], title: /^\/\/ Topic: (.*)$/m.exec(text)?.[1] ?? name.split(".")[0] });
    }
  }
  return out;
}

/** The class blocks of a core: its own class, then every topic class installed on it: { file, lines (the whole file), start, end, title, topic, group }. */
function blocks(core) {
  const { className } = CORES[core];
  const out = [];
  const read = (file) => fs.readFileSync(file, "utf8").split("\n");
  const own = read(coreFile(core));
  const start = own.findIndex((line) => line.startsWith(`class ${className}`));
  out.push({ file: coreFile(core), lines: own, start, end: own.findIndex((line, i) => i > start && line === "}"), title: null, topic: null, group: null });
  for (const topic of topicFiles()) {
    const lines = read(topic.file);
    lines.forEach((line, i) => {
      if (!/^class \w+/.test(line)) return;
      const installed = /^\/\/ Installed on \w+ by (\S+\.PlayerSdk\.js)/.exec(lines[i - 1] ?? "")?.[1];
      if (installed !== core) return;
      out.push({ file: topic.file, lines, start: i, end: lines.findIndex((l, j) => j > i && l === "}"), title: topic.title, topic: topic.topic, group: topic.group });
    });
  }
  return out;
}

/** The source text of a core and of its topic classes, one string per block (what a ratchet counts together). */
const textsOf = (core) => blocks(core).map((block) => (block.title === null ? block.lines : block.lines.slice(block.start, block.end + 1)).join("\n"));

module.exports = { SDK, GROUP_DIRS, CORES, coreFile, topicFiles, blocks, textsOf };
