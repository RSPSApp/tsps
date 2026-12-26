"use strict";
// sdk.data guards: nothing under sdk.data loads a content plugin at runtime, the exported JSON is fresh, every entry sits in one
// bucket with a reason, the server bucket has a ceiling that only goes down, READ_SOURCES.static stays empty.
// Run: node --test tests/player-sdk-data.test.cjs
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const { spawnSync } = require("node:child_process");
const { test } = require("node:test");

const SERVER = path.join(__dirname, "..");
const SDK = path.join(SERVER, "plugins", "player-sdk");
const strip = (file) => fs.readFileSync(file, "utf8").replace(/\/\*[\s\S]*?\*\//g, "").replace(/\/\/.*$/gm, "");
// A content require: a relative require from the file that reaches another plugin under plugins/ (not the SDK's own files, not the game's src/).
const contentRequires = (file) => [...strip(file).matchAll(/require\(\s*["'`](\.[^"'`]+)["'`]\s*\)/g)]
  .filter(([, spec]) => {
    const target = path.relative(path.join(SERVER, "plugins"), path.resolve(path.dirname(file), spec));
    return !target.startsWith("..") && !target.startsWith(`player-sdk${path.sep}`) && target !== "player-sdk";
  }).length;

// Files that are sdk.data's runtime: the number of content requires each may hold. These only go down (goal: none).
const CEILING = { "DataServer.PlayerSdk.js": 0, "DataBuckets.PlayerSdk.js": 0, "Data.PlayerSdk.js": 3 };

test("sdk.data's runtime files load no content plugin (a ratchet: only down)", () => {
  for (const [name, ceiling] of Object.entries(CEILING)) {
    const count = contentRequires(require("./helpers/sdk-files.cjs").find(name));
    assert.ok(count <= ceiling, `${name} has ${count} content requires, the ceiling is ${ceiling}: export the fact with scripts/player-sdk-data.cjs instead`);
  }
});

test("the exporter's files are fresh: node scripts/player-sdk-data.cjs", { timeout: 300000 }, () => {
  const run = spawnSync("node", [path.join(SERVER, "scripts", "player-sdk-data.cjs"), "--check"], { cwd: SERVER, encoding: "utf8" });
  assert.equal(run.status, 0, `${run.stderr.split("\n").filter((line) => /stale|rror/.test(line)).join("\n")}\nrun node scripts/player-sdk-data.cjs and commit the result`);
});

test("READ_SOURCES.static and .server stay empty; every data entry is in exactly one bucket and has a reason", () => {
  const { READ_SOURCES, DATA_METHODS } = require("../plugins/player-sdk/runtime/Reads.PlayerSdk");
  assert.equal(READ_SOURCES.static, undefined, "the static source category is gone");
  assert.deepEqual(READ_SOURCES.server, []);
  const { entriesOf } = require("../plugins/player-sdk/data/DataBuckets.PlayerSdk");
  const { REASONS } = require("../scripts/player-sdk-api.cjs");
  const seen = new Map();
  for (const [bucket, names] of Object.entries(entriesOf())) {
    for (const name of names) {
      assert.ok(!seen.has(name), `${name} is in ${seen.get(name)} and ${bucket}`);
      seen.set(name, bucket);
      assert.ok(REASONS[`data.${bucket}.${name}`], `data.${bucket}.${name} has no reason`);
    }
  }
  assert.ok(DATA_METHODS.server.length > 0);
});

test("the server bucket's ceiling only goes down", () => {
  const { entriesOf } = require("../plugins/player-sdk/data/DataBuckets.PlayerSdk");
  const CEILING_SERVER = 31;
  assert.ok(entriesOf().server.length <= CEILING_SERVER, `sdk.data.server has ${entriesOf().server.length} entries (ceiling ${CEILING_SERVER}): move it to cache or db, do not add`);
});

test("the exported facts answer from JSON, with no content plugin loaded", () => {
  const { DataServer } = require("../plugins/player-sdk/data/DataServer.PlayerSdk");
  assert.ok(DataServer.wildernessHotspots().length > 0);
  assert.ok(DataServer.salvageSites().length > 0);
  assert.ok(DataServer.catalogObjectIds({ catalog: "tree", tier: "oak" }).length > 0);
  assert.equal(DataServer.bossFight("Scurrius").entrance.object, "Broken bars");
  assert.equal(DataServer.bossFight("Cow"), null);
  assert.ok(DataServer.fireNames().size > 0);
});
