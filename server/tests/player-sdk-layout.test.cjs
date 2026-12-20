"use strict";
// Run: node --test tests/player-sdk-layout.test.cjs
//
// The SDK's layout (docs/player-sdk.md, "Where the code lives"): the methods of PlayerSDK, ClientQueries and PlayerActions live in files by
// group, under plugins/player-sdk/{client/{read,queries,write,actions},admin,data}/, and
//   1. a topic file's folder is the group of every method in it (folder = group);
//   2. requires point one way: read -> nothing of the client groups, queries -> read, write -> write, actions -> read, queries, write and
//      actions; no client file requires admin/ or plan/ (the plan side), and no topic file requires another group's folder by a path
//      the rule above forbids.

const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const { test } = require("node:test");

require("../dist/Server").Server.installProductionPathResolver();
const SDK = path.join(__dirname, "..", "plugins", "player-sdk");
const Groups = require("../plugins/player-sdk/Groups.PlayerSdk");
const { CLIENT_READS, DATA_NAMES, PLAN_READS } = require("../plugins/player-sdk/Reads.PlayerSdk");

// The cores first: a topic file loaded alone would meet its core half-built.
for (const core of ["Sdk", "Queries", "PlayerActions"]) require(`../plugins/player-sdk/${core}.PlayerSdk`);

const FOLDERS = ["client/read", "client/queries", "client/write", "client/actions", "admin", "data"];

function topicFiles() {
  return FOLDERS.flatMap((folder) => {
    const dir = path.join(SDK, folder);
    if (!fs.existsSync(dir)) return [];
    return fs.readdirSync(dir).filter((name) => name.endsWith(".PlayerSdk.js")).map((name) => ({ folder, file: path.join(dir, name), rel: `${folder}/${name}` }));
  });
}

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
  if (PLAN_READS.includes(name)) return "host";
  return "admin";
}

test("there are topic files, and each folder holds only the methods of its group (folder = group)", () => {
  const files = topicFiles();
  assert.ok(files.length > 20, `found ${files.length} topic files`);
  const wrong = [];
  for (const { folder, file, rel } of files) {
    const mixin = require(file);
    const owner = /PlayerActions/.test(mixin.name) ? "actions" : /ClientQueries/.test(mixin.name) ? "queries" : "sdk";
    for (const name of Object.getOwnPropertyNames(mixin.prototype)) {
      if (name === "constructor" || name.startsWith("_")) continue;
      const group = groupOf(owner, name);
      if (group !== folder) wrong.push(`${rel}: ${mixin.name}.${name} is ${group}`);
    }
  }
  assert.deepEqual(wrong, []);
});

test("every method is installed once, so a method has exactly one file", () => {
  const { PlayerSDK } = require("../plugins/player-sdk/Sdk.PlayerSdk");
  const { ClientQueries } = require("../plugins/player-sdk/Queries.PlayerSdk");
  const { PlayerActions } = require("../plugins/player-sdk/PlayerActions.PlayerSdk");
  for (const cls of [PlayerSDK, ClientQueries, PlayerActions]) assert.ok(Object.getOwnPropertyNames(cls.prototype).length > 30, cls.name);
  const { install } = require("../plugins/player-sdk/MixIn.PlayerSdk");
  class A { x() {} }
  class B { x() {} }
  class Target {}
  assert.throws(() => install(Target, [A, B]), /defined twice/);
});

const ALLOWED = {
  "client/read": [],
  "client/queries": ["client/read"],
  "client/write": [],
  "client/actions": ["client/read", "client/queries", "client/write"],
  admin: ["client/read", "client/queries", "client/write", "client/actions", "data"],
  data: ["client/read", "client/queries", "data"],
};

test("requires point one way: read <- queries <- actions, write <- actions; no client file reaches admin or the plan", () => {
  const offenders = [];
  for (const { folder, file, rel } of topicFiles()) {
    const text = fs.readFileSync(file, "utf8").replace(/\/\*[\s\S]*?\*\//g, "").replace(/(^|[^:])\/\/.*$/gm, "$1");
    for (const [, spec] of text.matchAll(/require\(\s*["'](\.[^"']*)["']\s*\)/g)) {
      const target = path.relative(SDK, path.resolve(path.dirname(file), spec)).split(path.sep).join("/");
      const other = FOLDERS.find((entry) => target === entry || target.startsWith(`${entry}/`));
      if (other && other !== folder && !ALLOWED[folder].includes(other)) offenders.push(`${rel} requires ${target}`);
      if (folder.startsWith("client/") && (target.startsWith("plan/") || target.startsWith("host/") || target.startsWith("admin/"))) offenders.push(`${rel} requires ${target}`);
    }
  }
  assert.deepEqual(offenders, []);
});

test("the checker catches a client/read file that requires a query topic", () => {
  assert.ok(!ALLOWED["client/read"].includes("client/queries"));
  assert.ok(!ALLOWED["client/queries"].includes("client/actions"));
  assert.ok(!ALLOWED["client/write"].includes("client/read"));
});
