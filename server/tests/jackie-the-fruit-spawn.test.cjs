// Run: node --test tests/jackie-the-fruit-spawn.test.cjs
// Pirate Jackie the Fruit (NPC 7650) keeps her stall by the Brimhaven Agility Arena; without a wanderRadius the
// loader's default of 5 let her walk out of her hut. Live she shuffles within one tile of it: the NPC-update captures
// cover x 2810-2811, y 3191-3193, and she stands still in only 18% of the sightings.
const test = require("node:test");
const assert = require("node:assert/strict");

const spawns = require("../data/definitions/npc-spawns.json").filter((row) => row.id === 7650);

test("Jackie the Fruit is spawned once, at her stall, and wanders one tile", () => {
  assert.equal(spawns.length, 1);
  assert.deepEqual({ x: spawns[0].x, y: spawns[0].y }, { x: 2811, y: 3192 });
  assert.equal(spawns[0].wanderRadius, 1, "the captured footprint, not a frozen NPC");
});
