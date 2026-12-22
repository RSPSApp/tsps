// The walk_to bot script walks to the tile's floor too (bots/bot-scripts/WalkToScript.plugin.js).
// node --test tests/walk-to-script-floor.test.cjs

const assert = require("node:assert/strict");
const { test } = require("node:test");
const { script } = require("../plugins/bots/bot-scripts/WalkToScript.plugin");

test("walk_to passes the tile's plane to walkTo, so a walk to another floor takes the stairs", async () => {
  const calls = [];
  const sdk = { client: { actions: { walkTo: async (...args) => { calls.push(args); return { success: true, message: "Arrived" }; } } } };
  await script.run({ sdk, params: { tile: { x: 3205, y: 3209, z: 1 }, tolerance: 2, run: true }, log() {} });
  assert.deepEqual(calls, [[3205, 3209, 2, { run: true, z: 1 }]]);
});
