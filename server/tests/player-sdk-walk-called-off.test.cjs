"use strict";
// walkTo's `until`: a walk the script no longer waits for is called off, and does not pull the player back. Run after `yarn build`.
const test = require("node:test");
const assert = require("node:assert/strict");
const { scenario } = require("./helpers/scenario.cjs");

const START = [3222, 3218, 0];
const FAR = [3222, 3260];
const NEAR = [3222, 3214];

test("a walk called off clicks no more and says so; the player goes where it is sent next", async (t) => {
  const bot = await scenario(t, { at: START });
  let result = null;
  const run = await bot.run(async (sdk) => {
    const { actions, write } = sdk.client;
    let off = false;
    const walk = actions.walkTo(...FAR, 1, { until: () => off });
    await actions.waitForTicks(5);
    off = true;
    write.walk(...NEAR);
    result = await walk;
    await actions.waitForTicks(20);
  }, { maxTicks: 200 });
  assert.equal(run.status, "finished", run.error);
  assert.equal(result.success, false);
  assert.equal(result.reason, "called_off");
  const { x, y } = bot.sdk.client.read.getPlayer();
  assert.deepEqual([x, y], NEAR);
});

test("a walk nobody calls off arrives", async (t) => {
  const bot = await scenario(t, { at: START });
  let result = null;
  await bot.run(async (sdk) => { result = await sdk.client.actions.walkTo(...FAR, 1, { until: () => false }); }, { maxTicks: 200 });
  assert.equal(result.success, true, result.message);
});
