// Run from server/: node --test tests/death-on-the-isle-head-butler-spawn.test.cjs
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const { test } = require("node:test");

const spawns = JSON.parse(fs.readFileSync(path.join(__dirname, "..", "data", "definitions", "npc-spawns.json"), "utf8"));

test("Death on the Isle: the Head Butler is placed inside the villa as well as at the staff entrance", () => {
  const inside = spawns.filter((spawn) => spawn.id === 14087);
  assert.ok(
    inside.some((spawn) => spawn.x === 1427 && spawn.y === 2919 && spawn.level === 0),
    `expected Head Butler 14087 at 1427,2919; found ${JSON.stringify(inside)}`
  );
});
