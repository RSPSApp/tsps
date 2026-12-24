// Run after `yarn build`: node --test tests/memoriam-crystals-members.test.cjs
// Prifddinas' memoriam crystals are members content (server rule 6): the plugin must export `members: true`,
// or it leaks into free-to-play worlds. Reads the real plugin module; no client ran.
const assert = require("node:assert/strict");
const { test } = require("node:test");
const MemoriamCrystals = require("../plugins/areas/MemoriamCrystals.plugin");

test("MemoriamCrystals is members content", () => {
  assert.equal(MemoriamCrystals.name, "MemoriamCrystals");
  assert.equal(MemoriamCrystals.members, true);
});
