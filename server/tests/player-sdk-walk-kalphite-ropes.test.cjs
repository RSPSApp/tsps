"use strict";

const assert = require("node:assert/strict");
const test = require("node:test");
const { scenario } = require("./helpers/scenario.cjs");

const ABOVE = [3229, 3111];
const QUEEN = [3508, 9493];

const ropes = (sdk) => sdk.client.read.getInventory().filter((item) => item.name === "Rope").length;

test("walkTo: a rope from the bag is tied in each of the Kalphite Lair's two holes, and climbed", async (t) => {
  const s = await scenario(t, { at: ABOVE, quests: { all: "complete" }, inventory: ["Rope", "Rope", "Rope"] });
  const run = await s.run(async (sdk) => sdk.client.actions.walkTo(...QUEEN, 1, { z: 0 }), { maxTicks: 200 });
  assert.equal(run.result?.success, true, run.why ?? run.result?.message);
  assert.deepEqual(run.result.legs.filter((leg) => leg.failed), []);
  assert.equal(ropes(s.sdk), 1);
});

test("walkTo: without a rope the hole is no way down", async (t) => {
  const s = await scenario(t, { at: ABOVE, quests: { all: "complete" } });
  for (let tick = 0; tick < 210; tick++) s.core.World.process();
  const run = await s.run(async (sdk) => sdk.client.actions.walkTo(...QUEEN, 1, { z: 0 }), { maxTicks: 200 });
  assert.notEqual(run.result?.success, true);
});
