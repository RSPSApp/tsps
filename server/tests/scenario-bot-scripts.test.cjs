// Run after `yarn build`: node --test tests/scenario-bot-scripts.test.cjs
//
// Scenario tests (tests/helpers/scenario.cjs): the bot scripts in plugins/bots/bot-scripts played in
// a real headless world, judged by what the player ends up with, not by what the code calls.
const assert = require("node:assert/strict");
const { test } = require("node:test");
const { scenario } = require("./helpers/scenario.cjs");

// West of Varrock: trees, and the west bank close by.
const VARROCK_WEST_TREES = [3165, 3415];
const VARROCK_WEST_BANK = { x: 3185, y: 3436, z: 0 };

test("gather: chops trees with a worn axe and drops the logs when the inventory is full", async (t) => {
  const s = await scenario(t, {
    at: VARROCK_WEST_TREES, skills: { woodcutting: 15 }, equipment: ["Bronze axe"], seed: 1,
    // A full inventory but for one slot, so the drop has to happen.
    inventory: Array.from({ length: 27 }, () => "Logs"),
  });
  const run = await s.runScript("gather", { target: "Tree", whenFull: "drop", keep: ["axe"] }, {
    until: (sdk) => sdk.client.read.getSkill("woodcutting").experience >= 50 && sdk.client.read.countInventoryItems(/^logs$/i) < 27,
    maxTicks: 600,
  });
  assert.equal(run.reached, true, run.why);
});

test("walk_to: arrives at the tile it was given", async (t) => {
  const s = await scenario(t, { at: VARROCK_WEST_TREES });
  const run = await s.runScript("walk_to", { tile: `${VARROCK_WEST_BANK.x} ${VARROCK_WEST_BANK.y} 0`, tolerance: 2 }, { maxTicks: 200 });
  assert.equal(run.reached, true, run.why);
  const p = s.sdk.client.read.getPlayer();
  assert.ok(Math.max(Math.abs(p.x - VARROCK_WEST_BANK.x), Math.abs(p.y - VARROCK_WEST_BANK.y)) <= 2, `ended at ${p.x},${p.y}`);
});

test("SDK code as a scenario: a sandboxed run reads the world", async (t) => {
  const s = await scenario(t, { at: VARROCK_WEST_TREES });
  const run = await s.run("const tree = await sdk.client.read.findNearbyLoc(/^tree$/i); await sdk.client.actions.waitForTicks(3); return tree && tree.name;", { maxTicks: 20 });
  assert.equal(run.reached, true, run.why);
  assert.equal(run.result, "Tree");
});
