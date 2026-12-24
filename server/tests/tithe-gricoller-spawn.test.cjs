// Run: node --test tests/tithe-gricoller-spawn.test.cjs
// Farmer Gricoller (NPC 6920) sits at 1799,3498 facing north: every live capture that reaches the
// Tithe Farm house adds him with angle 1024 (rsprox 648, 3028, 105536, 106222). His cache
// spawnDirection is the default south, which had him facing the wall behind his chair (issue 8553).
const test = require("node:test");
const assert = require("node:assert/strict");

const FARMER_GRICOLLER = 6920;
const spawns = require("../data/definitions/npc-spawns.json").filter((row) => row.id === FARMER_GRICOLLER);

test("Farmer Gricoller has one spawn, seated in the Tithe Farm house", () => {
  assert.deepEqual(spawns.map(({ x, y, level }) => ({ x, y, level })), [{ x: 1799, y: 3498, level: 0 }]);
});

test("Farmer Gricoller faces north and stays on his tile", () => {
  // Spawn `direction` counts from south-west: 6 is north (NpcSpawnDefinitionLoader).
  assert.equal(spawns[0].direction, 6);
  assert.equal(spawns[0].wanderRadius, 0);
});
