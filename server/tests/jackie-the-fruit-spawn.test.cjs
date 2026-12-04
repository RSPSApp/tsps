// Run: node --test tests/jackie-the-fruit-spawn.test.cjs
// Pirate Jackie the Fruit (NPC 7650) keeps her stall by the Brimhaven Agility Arena; without a wanderRadius the
// loader's default of 5 let her walk out of her hut.
const test = require("node:test");
const assert = require("node:assert/strict");

const spawns = require("../data/definitions/npc-spawns.json").filter((row) => row.id === 7650);

test("Jackie the Fruit is spawned once, at her stall, and stays there", () => {
  assert.equal(spawns.length, 1);
  assert.deepEqual({ x: spawns[0].x, y: spawns[0].y }, { x: 2811, y: 3192 });
  assert.equal(spawns[0].wanderRadius, 0);
});
