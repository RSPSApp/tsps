"use strict";
// Run: node --test tests/player-sdk-layout.test.cjs
//
// The SDK's layout (docs/player-sdk.md, "Where the code lives"). Under plugins/player-sdk/:
//   client/read, queries, write, actions   the four groups of `sdk.client`: the folder is the group, a file is one topic
//   client/mirror                          what the client was sent and decodes (ClientView, scene, widgets, frames, sync)
//   client/navigation                      routes, doors, transports and reach: what a client works out about getting somewhere
//   admin/  data/                          sdk.admin and sdk.data, in topic files too
//   llm/  runtime/  core/  plan/           sdk.llm; the cores, classification and script runtime; the one door to the game's core; sdk.plan
// and these rules hold:
//   1. a topic file's folder is the group of every method in it (folder = group), and a topic is one file (no catch-all file);
//   2. a method has one home (installing a second one of the same name throws);
//   3. requires point one way: read <- queries <- actions, write <- actions; no client file requires admin/, plan/ or llm/, and the one
//      door from the client folders to the game's core is core/Core.PlayerSdk;
//   4. nothing but the plugin file, the generated reference and Sdk.PlayerSdk.js (the path the browser host's build checks) sits beside
//      the folders.

const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const { test } = require("node:test");

require("../dist/Server").Server.installProductionPathResolver();
const SDK = path.join(__dirname, "..", "plugins", "player-sdk");
const Groups = require("../plugins/player-sdk/runtime/Groups.PlayerSdk");
const { CLIENT_READS, DATA_NAMES, PLAN_READS } = require("../plugins/player-sdk/runtime/Reads.PlayerSdk");

// The cores first: a topic file loaded alone would meet its core half-built.
for (const core of ["Sdk", "Queries", "PlayerActions"]) require(`../plugins/player-sdk/runtime/${core}.PlayerSdk`);

const FOLDERS = ["client/read", "client/queries", "client/write", "client/actions", "admin", "data"];

const Sources = require("../scripts/player-sdk-sources.cjs");
const topicFiles = () => Sources.topicFiles().map((topic) => ({ folder: topic.dir, file: topic.file, rel: path.relative(SDK, topic.file).split(path.sep).join("/"), topic }));
const OWNER_OF_KEY = { Sdk: "sdk", Queries: "queries", Actions: "actions" };

/** The group a method of a core class belongs to, as the SDK lays it out. */
function groupOf(owner, name) {
  if (owner === "actions") return "client/actions";
  if (owner === "sdk") {
    const where = Groups.classify(name);
    if (where) return `client/${where.group}`;
    return DATA_NAMES.includes(name) ? "data" : null;
  }
  // ClientQueries: a client read is classified like an sdk method; the rest is admin (or data / plan)
  if (CLIENT_READS.includes(name)) {
    const where = Groups.classify(name);
    return where ? `client/${where.group}` : "data";
  }
  if (DATA_NAMES.includes(name)) return "data";
  if (PLAN_READS.includes(name)) return "plan";
  return "admin";
}

test("there are topic files, and each folder holds only the methods of its group (folder = group)", () => {
  const files = topicFiles();
  assert.ok(files.length > 30, `found ${files.length} topic files`);
  const wrong = [];
  for (const { folder, file, rel } of files) {
    const exported = require(file);
    assert.ok(Object.keys(exported).length > 0 && Object.keys(exported).every((key) => OWNER_OF_KEY[key]), `${rel} exports { Sdk, Queries, Actions } classes`);
    for (const [key, mixin] of Object.entries(exported)) {
      for (const name of Object.getOwnPropertyNames(mixin.prototype)) {
        if (name === "constructor" || name.startsWith("_")) continue;
        const group = groupOf(OWNER_OF_KEY[key], name);
        if (group !== folder) wrong.push(`${rel}: ${mixin.name}.${name} is ${group}`);
      }
    }
  }
  assert.deepEqual(wrong, []);
});

test("one topic per file: a folder's files have distinct topics, and a method is declared in one file only", () => {
  const seen = new Map();
  const twice = [];
  for (const { folder, file, rel } of topicFiles()) {
    for (const [key, mixin] of Object.entries(require(file))) {
      for (const name of Object.getOwnPropertyNames(mixin.prototype)) {
        if (name === "constructor") continue;
        const at = `${key}.${name}`;
        if (seen.has(at)) twice.push(`${at}: ${seen.get(at)} and ${rel}`);
        seen.set(at, rel);
      }
    }
  }
  assert.deepEqual(twice, []);
  const titles = topicFiles().map(({ folder, topic }) => `${folder}: ${topic.title}`);
  assert.equal(new Set(titles).size, titles.length, "two files of one folder share a topic");
});

test("every top-level file is the plugin, a generated reference or the browser host's path: the rest sits in a folder", () => {
  const top = fs.readdirSync(SDK, { withFileTypes: true }).filter((entry) => entry.isFile()).map((entry) => entry.name).sort();
  assert.deepEqual(top, ["API.md", "PlayerSdk.plugin.js", "Sdk.PlayerSdk.js", "llm-tools.json"]);
  assert.equal(require("../plugins/player-sdk/Sdk.PlayerSdk").PlayerSDK === require("../plugins/player-sdk/runtime/Sdk.PlayerSdk").PlayerSDK, true);
  const folders = fs.readdirSync(SDK, { withFileTypes: true }).filter((entry) => entry.isDirectory()).map((entry) => entry.name).sort();
  assert.deepEqual(folders, ["admin", "client", "core", "data", "llm", "plan", "runtime"]);
  const client = fs.readdirSync(path.join(SDK, "client"), { withFileTypes: true }).map((entry) => entry.name).sort();
  assert.deepEqual(client, ["actions", "mirror", "navigation", "queries", "read", "write"]);
});

test("every method is installed once, so a method has exactly one file", () => {
  const { PlayerSDK } = require("../plugins/player-sdk/runtime/Sdk.PlayerSdk");
  const { ClientQueries } = require("../plugins/player-sdk/runtime/Queries.PlayerSdk");
  const { PlayerActions } = require("../plugins/player-sdk/runtime/PlayerActions.PlayerSdk");
  for (const cls of [PlayerSDK, ClientQueries, PlayerActions]) assert.ok(Object.getOwnPropertyNames(cls.prototype).length > 30, cls.name);
  const { install } = require("../plugins/player-sdk/runtime/MixIn.PlayerSdk");
  class A { x() {} }
  class B { x() {} }
  class Target {}
  assert.throws(() => install(Target, [A, B]), /defined twice/);
});

// What a folder's files may require from another folder (a require inside its own folder is always fine). The core's helpers are runtime/.
const ALLOWED = {
  "client/read": ["client/mirror", "data", "runtime", "core/Core"],
  "client/queries": ["client/read", "client/mirror", "client/navigation", "data", "runtime", "core/Core"],
  "client/write": ["client/mirror", "client/navigation", "runtime", "core/Core"],
  "client/actions": ["client/read", "client/queries", "client/write", "client/mirror", "client/navigation", "data", "runtime", "core/Core"],
  "client/mirror": ["client/navigation", "core/Core"],
  "client/navigation": ["client/mirror", "client/write", "core/Core"],
  admin: ["client/read", "client/queries", "client/write", "client/actions", "client/mirror", "client/navigation", "data", "runtime", "core/Core"],
  data: ["client/mirror", "client/navigation", "runtime", "core/Core"],
};
const KNOWN = [...Object.keys(ALLOWED), "runtime", "core", "llm", "plan"];

function folderOf(rel) {
  return KNOWN.filter((entry) => rel === entry || rel.startsWith(`${entry}/`)).sort((a, b) => b.length - a.length)[0] ?? null;
}

const sourceFiles = (dir) => fs.readdirSync(dir, { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? sourceFiles(path.join(dir, e.name)) : e.name.endsWith(".js") ? [path.join(dir, e.name)] : []));

function offenders(table = ALLOWED) {
  const out = [];
  for (const file of sourceFiles(SDK)) {
    const rel = path.relative(SDK, file).split(path.sep).join("/");
    const mine = folderOf(rel);
    if (!mine || !table[mine]) continue;
    const text = fs.readFileSync(file, "utf8").replace(/\/\*[\s\S]*?\*\//g, "").replace(/(^|[^:])\/\/.*$/gm, "$1");
    for (const [, spec] of text.matchAll(/require\(\s*["'](\.[^"']*)["']\s*\)/g)) {
      const target = path.relative(SDK, path.resolve(path.dirname(file), spec)).split(path.sep).join("/").replace(/\.js$/, "");
      if (target.startsWith("..")) continue; // the game's own modules: server/AGENTS.md's rule, tested elsewhere
      const there = folderOf(target);
      if (!there || there === mine) continue;
      const door = target.replace(/\.PlayerSdk$/, "");
      if (!table[mine].includes(there) && !table[mine].includes(door)) out.push(`${rel} requires ${target}`);
    }
  }
  return out;
}

test("requires point one way: read <- queries <- actions, write <- actions; no client file reaches admin, the plan or llm", () => {
  assert.deepEqual(offenders(), []);
});

test("no client, admin or data file requires the script supervisor (runtime/ScriptRuntime is the bots host's)", () => {
  const found = [];
  for (const file of sourceFiles(SDK)) {
    const rel = path.relative(SDK, file).split(path.sep).join("/");
    if (!/^(client|admin|data)\//.test(rel)) continue;
    const text = fs.readFileSync(file, "utf8").replace(/\/\*[\s\S]*?\*\//g, "").replace(/(^|[^:])\/\/.*$/gm, "$1");
    if (/require\(\s*["'][^"']*ScriptRuntime[^"']*["']\s*\)/.test(text)) found.push(rel);
  }
  assert.deepEqual(found, []);
});

test("the checker catches a require that points the wrong way", () => {
  // read -> queries, queries -> actions and write -> read are not in the table, and nothing client-side lists admin, plan or llm
  assert.ok(!ALLOWED["client/read"].includes("client/queries"));
  assert.ok(!ALLOWED["client/queries"].includes("client/actions"));
  assert.ok(!ALLOWED["client/write"].includes("client/read"));
  for (const folder of Object.keys(ALLOWED).filter((entry) => entry.startsWith("client/") || entry === "data")) {
    for (const forbidden of ["admin", "plan", "llm", "core"]) assert.ok(!ALLOWED[folder].includes(forbidden), `${folder} -> ${forbidden}`);
  }
  // drill: loosen nothing, tighten read to nothing and the real requires show up
  const strict = { ...ALLOWED, "client/read": [] };
  assert.ok(offenders(strict).some((line) => line.startsWith("client/read/")), "the checker sees a client/read require");
});
