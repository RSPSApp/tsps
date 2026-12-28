// Run after `yarn build`: node --test tests/player-sdk-walk-shut-trapdoor.test.cjs
//
// A trapdoor that is shut opens on the first click and is gone down on the second. The walk makes the second as soon as it lies open, not
// when the time for the way down is over (36 ticks at the base under Varrock's north-east, 22 seconds of standing beside an open trapdoor).
"use strict";
const assert = require("node:assert/strict");
const { test } = require("node:test");
const { scenario } = require("./helpers/scenario.cjs");
const { PlayerActions } = require("../plugins/player-sdk/runtime/PlayerActions.PlayerSdk");

const BESIDE = [3342, 3515, 0], BELOW = [3560, 4552];

test("a shut trapdoor is gone down as soon as the first click has opened it", async (t) => {
  const s = await scenario(t, { at: BESIDE });
  const trapdoor = () => s.sdk.client.read.getNearbyLocs({ radius: 2 }).find(({ name }) => name === "Trapdoor")?.options;
  assert.deepEqual(trapdoor(), ["Open"]);
  const { result, ticks } = await s.run((sdk) => sdk.client.actions.walkTo(...BELOW, 0, { z: 0, timeoutTicks: 60 }), { maxTicks: 80 });
  assert.equal(result.success, true, JSON.stringify(result));
  // Five ticks on a quiet PC; the wait this is about is over 36.
  assert.ok(ticks < 20, `${ticks} ticks`);
});

test("a wall that has to be pushed over first is crossed as soon as it is down", async (t) => {
  const s = await scenario(t, { at: [3604, 3214, 1], quests: { "Darkness of Hallowvale": 65 }, skills: { agility: 60 } });
  const { result, ticks } = await s.run((sdk) => sdk.client.actions.walkTo(3601, 3214, 0, { z: 1, timeoutTicks: 60 }), { maxTicks: 80 });
  assert.equal(result.success, true, JSON.stringify(result));
  assert.ok(ticks < 25, `${ticks} ticks`);
});

test("a hop whose search ends at once is there in the same tick, so a long walk sets off without a wait", () => {
  const actions = new PlayerActions({ client: { read: { tick: () => 1 }, actions: { waitForTicks: async () => {} } } });
  const job = actions._background((function* () { return ["leg"]; })());
  assert.equal(job.done, true);
  assert.deepEqual(job.value, ["leg"]);
});
