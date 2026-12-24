// Run from server/: node --test tests/player-sdk-walk-odd-wall.test.cjs
//
// The odd-looking wall (26115) in the Seers' Village smithy hides the Elemental Workshop's stairwell, and opens from inside without
// its key. The planner asked for the key both ways: "No route from (2709, 3496, 0)" to anywhere, for a player who had just come up
// the stairs without it.
"use strict";
const assert = require("node:assert/strict");
const { test } = require("node:test");
const { scenario } = require("./helpers/scenario.cjs");

const STAIRWELL = [2709, 3497, 0], SMITHY = [2711, 3493, 0], BATTERED_KEY = 2887;

const walk = async (bot, x, y) => {
  const { result, why } = await bot.run(async (sdk) => {
    const walked = await sdk.client.actions.walkTo(x, y, 0, { timeoutTicks: 60 });
    const me = sdk.client.read.getPlayer();
    return { walked, at: [me.x, me.y] };
  }, { maxTicks: 90 });
  assert.ok(result, why);
  return result;
};

test("walkTo goes out of the stairwell through the odd-looking wall", async (t) => {
  const bot = await scenario(t, { at: STAIRWELL });
  const out = await walk(bot, SMITHY[0], SMITHY[1]);
  assert.equal(out.walked.success, true, JSON.stringify(out.walked).slice(0, 500));
  assert.deepEqual(out.at, [SMITHY[0], SMITHY[1]]);
});

test("without the battered key the wall stays shut from the smithy", async (t) => {
  const bot = await scenario(t, { at: SMITHY });
  const { walked } = await walk(bot, STAIRWELL[0], STAIRWELL[1]);
  assert.equal(walked.reason, "needs_requirements", JSON.stringify(walked).slice(0, 500));
});

test("the battered key opens it", async (t) => {
  const bot = await scenario(t, { at: SMITHY, inventory: [{ id: BATTERED_KEY, amount: 1 }] });
  const into = await walk(bot, STAIRWELL[0], STAIRWELL[1]);
  assert.equal(into.walked.success, true, JSON.stringify(into.walked).slice(0, 500));
  assert.deepEqual(into.at, [STAIRWELL[0], STAIRWELL[1]]);
});
