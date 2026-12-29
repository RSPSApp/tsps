"use strict";

const assert = require("node:assert/strict");
const test = require("node:test");
const { scenario } = require("./helpers/scenario.cjs");

const ABOVE = [3229, 3111];
const QUEEN = [3508, 9493];
const ROPE = 954;

const ropes = (sdk) => sdk.client.read.getInventory().filter((item) => item.name === "Rope").length;

/** A rope tied by the test before hangs there for 200 ticks, for everyone. */
const ropesRot = (s) => { for (let tick = 0; tick < 210; tick++) s.core.World.process(); };

test("walkTo: a rope from the bag is tied in each of the Kalphite Lair's two holes, and climbed", async (t) => {
  const s = await scenario(t, { at: ABOVE, quests: { all: "complete" }, inventory: ["Rope", "Rope", "Rope"] });
  const run = await s.run(async (sdk) => sdk.client.actions.walkTo(...QUEEN, 1, { z: 0 }), { maxTicks: 200 });
  assert.equal(run.result?.success, true, run.why ?? run.result?.message);
  assert.deepEqual(run.result.legs.filter((leg) => leg.failed), []);
  assert.equal(ropes(s.sdk), 1);
});

test("walkTo: without a rope the hole is no way down", async (t) => {
  const s = await scenario(t, { at: ABOVE, quests: { all: "complete" } });
  ropesRot(s);
  const run = await s.run(async (sdk) => sdk.client.actions.walkTo(...QUEEN, 1, { z: 0 }), { maxTicks: 200 });
  assert.notEqual(run.result?.success, true);
});

test("walkTo: notes of ropes in front of the ropes are left alone", async (t) => {
  const s = await scenario(t, { at: ABOVE, quests: { all: "complete" } });
  ropesRot(s);
  s.player.getInventory().add(new s.core.Item(955, 2));
  for (let i = 0; i < 2; i++) s.player.getInventory().add(new s.core.Item(ROPE, 1));
  const run = await s.run(async (sdk) => sdk.client.actions.walkTo(...QUEEN, 1, { z: 0 }), { maxTicks: 200 });
  assert.equal(run.result?.success, true, run.why ?? run.result?.message);
  assert.deepEqual(s.sdk.client.read.getInventory().map(({ id }) => id), [955]);
});

test("walkTo: out of time as the rope is tied, it stays upstairs", async (t) => {
  const s = await scenario(t, { at: [3508, 9498, 2], quests: { all: "complete" }, inventory: ["Rope"] });
  ropesRot(s);
  const run = await s.run(async (sdk) => sdk.client.actions.walkTo(...QUEEN, 1, { z: 0, timeoutTicks: 1 }), { maxTicks: 50 });
  assert.notEqual(run.result?.success, true);
  assert.equal(ropes(s.sdk), 0, "the rope was tied");
  await s.ticks(10);
  assert.equal(s.sdk.client.read.getPlayer().z, 2);
});
