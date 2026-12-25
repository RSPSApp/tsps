"use strict";

// The SDK's source files for the ratchet and source tests (scripts/player-sdk-sources.cjs holds the one layout implementation, shared
// with the generators). A core (Sdk, Queries, PlayerActions) counts together with the topic classes installed on it, so moving a
// method into a topic file neither hides it from a ceiling nor raises one.
const fs = require("node:fs");
const path = require("node:path");
const Sources = require("../../scripts/player-sdk-sources.cjs");

const DIR = Sources.SDK;
const walk = (dir) => fs.readdirSync(dir, { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? walk(path.join(dir, e.name)) : [path.join(dir, e.name)]));
const all = walk(DIR).filter((file) => file.endsWith(".js"));
const strip = (text) => text.replace(/\/\*[\s\S]*?\*\//g, "").replace(/\/\/.*$/gm, "");

/** The path of a helper file by its name (Messages.PlayerSdk.js, Travel.PlayerSdk.js ...), wherever it sits. */
function find(name) {
  const hits = all.filter((file) => path.basename(file) === name);
  if (hits.length !== 1) throw new Error(`${name}: ${hits.length} files of that name under plugins/player-sdk`);
  return hits[0];
}

/** The text of a core and its topic classes, or of a helper file by name. */
const textOf = (name) => (Sources.CORES[name] ? Sources.textsOf(name).join("\n") : fs.readFileSync(find(name), "utf8"));

/**
 * { key -> [texts] } for the ratchets: a core's key holds its own class and its topic classes; every other file outside plan/ is its own key
 * (a topic file is counted only through the cores it is installed on).
 */
function owned() {
  const out = new Map();
  const topics = new Set(Sources.topicFiles().map((topic) => topic.file));
  for (const core of Object.keys(Sources.CORES)) out.set(core, Sources.textsOf(core));
  for (const file of all) {
    if (topics.has(file) || file.startsWith(path.join(DIR, "plan") + path.sep) || path.basename(file) in Sources.CORES) continue;
    out.set(path.basename(file), [fs.readFileSync(file, "utf8")]);
  }
  return out;
}

/** The method bodies of a core's class and of the topic classes on it: Map(name -> comment-free body text). */
function bodies(core) {
  const out = new Map();
  for (const block of Sources.blocks(core)) {
    const { lines, start, end } = block;
    for (let i = start + 1; i < end; i++) {
      const match = /^ {2}(?:static )?(?:async )?(?:get )?\*?([a-zA-Z_#]\w*)\(.*\) \{$/.exec(lines[i]);
      if (!match || ["if", "for", "while", "switch", "catch"].includes(match[1])) continue;
      let j = i + 1;
      while (j < end && lines[j] !== "  }") j++;
      out.set(match[1], strip(lines.slice(i + 1, j).join("\n")));
      i = j;
    }
  }
  return out;
}

module.exports = { DIR, all, find, textOf, owned, bodies, strip, Sources };
