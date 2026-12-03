// Run after `yarn build`: node --test tests/outer-fortis-chicken-spawns.test.cjs
// Chickens by Outer Fortis' cabbage patch (rsprox 1695 and 1098): the Wiki maps only the western coop.
const assert = require("node:assert/strict");
const { test } = require("node:test");

const spawns = require("../data/definitions/npc-spawns.json");

test("the chickens by Outer Fortis' cabbage patch spawn", () => {
  const coop = spawns.filter((s) => s.name === "Chicken" && s.x >= 1729 && s.x <= 1765 && s.y >= 3049 && s.y <= 3062);
  assert.equal(coop.length, 16);
});
