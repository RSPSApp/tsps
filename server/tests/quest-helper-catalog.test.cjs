"use strict";
// The evaluator's quest list is generated (tools/quest-helper-exporter/scripts/generate_catalog.cjs): a quest without a row
// answers "Unknown quest" in Quest Helper although the client lists it. Sixteen miniquests went missing that way.
const { test } = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");

const root = path.join(__dirname, "../..");
const catalog = JSON.parse(fs.readFileSync(path.join(root, "tools/quest-helper-exporter/src/main/resources/catalog.json"), "utf8"));
/** The pinned Quest Helper has no helper for these. */
const NO_HELPER = ["FrozenDoor", "MudfootsBigAdventure", "TheBirdsAndTheWasps", "TheWritingsOnTheWall"];

test("every quest the server loads has a row in Quest Helper's catalog, or is known to have no helper", () => {
  const plugin = fs.readFileSync(path.join(root, "server/plugins/quests/Quests.plugin.js"), "utf8");
  const quests = [...plugin.split("const QUESTS = [")[1].split("]")[0].matchAll(/"([A-Za-z0-9]+)"/g)].map((m) => m[1]);
  const rows = new Set(catalog.map((row) => row.sourceKey));
  assert.deepEqual(quests.filter((q) => !rows.has(q) && !NO_HELPER.includes(q)), [], "run tools/quest-helper-exporter/scripts/generate_catalog.cjs");
  assert.deepEqual(NO_HELPER.filter((q) => rows.has(q) || !quests.includes(q)), [], "NO_HELPER names only quests without a row");
});

test("miniquests registered by a content plugin have rows under the key they register", () => {
  for (const [key, helper] of [["mage_arena_i", "THE_MAGE_ARENA"], ["mage_arena_ii", "THE_MAGE_ARENA_II"], ["the_enchanted_key", "ENCHANTED_KEY"]]) {
    assert.deepEqual(catalog.find((row) => row.questKey === key)?.variants.map((v) => v.helperVariant), [helper], key);
  }
});

test("each row has its own key, and a helper unless the client shows it natively", () => {
  assert.equal(new Set(catalog.map((row) => row.questKey)).size, catalog.length);
  assert.deepEqual(catalog.filter((row) => !row.native && !row.variants.length), []);
});
