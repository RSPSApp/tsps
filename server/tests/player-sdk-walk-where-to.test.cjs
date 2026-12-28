// Run from server/: node --test tests/player-sdk-walk-where-to.test.cjs
//
// The Soul Wars exit asks "Where would you like to go?". The way the walk planned names the answer ("2: Ferox Enclave"), so walkTo
// gives it and walks on, where it used to stop with the question (a bot between Edgeville and Ardougne, 2026-12-26).
"use strict";
const assert = require("node:assert/strict");
const { test } = require("node:test");
const { scenario } = require("./helpers/scenario.cjs");

const ISLE = [2208, 2857, 0];
for (const [name, x, y] of [["Edgeville", 3081, 3475], ["the Ferox Enclave", 3158, 10027]]) {
  test(`off the Soul Wars isle to ${name}: the portal's question is answered with where the way goes`, async (t) => {
    const s = await scenario(t, { at: ISLE });
    const { result } = await s.run(async (sdk) => sdk.client.actions.walkTo(x, y, 3, { z: 0, timeoutTicks: 200 }), { maxTicks: 400 });
    assert.equal(result.success, true, JSON.stringify(result).slice(0, 400));
  });
}
