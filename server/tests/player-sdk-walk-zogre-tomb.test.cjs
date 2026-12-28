// Run from server/: node --test tests/player-sdk-walk-zogre-tomb.test.cjs
//
// Zogre Flesh Eaters: Slash Bash's room is a floor below the rest of the tomb, by the stairs at (2443, 9417). The planner had
// neither way of them: whoever beat Slash Bash had "No route" to Grish, and nobody could walk down to the stand.
"use strict";
const assert = require("node:assert/strict");
const { test } = require("node:test");
const { scenario } = require("./helpers/scenario.cjs");

const STAND = [2482, 9445, 0], ABOVE = [2447, 9417, 2];
const walk = async (bot, [x, y, z]) => {
  const { result, why } = await bot.run(async (sdk) => {
    const walked = await sdk.client.actions.walkTo(x, y, 1, { z, timeoutTicks: 150 });
    const me = sdk.client.read.getPlayer();
    return { walked, z: me.z };
  }, { maxTicks: 220 });
  assert.ok(result, why);
  assert.equal(result.walked.success, true, JSON.stringify(result.walked).slice(0, 700));
  assert.equal(result.z, z);
};

test("walkTo takes the stairs up from Slash Bash's room, and down to it", async (t) => {
  const bot = await scenario(t, { at: STAND, quests: { "Zogre Flesh Eaters": 12 } });
  await walk(bot, ABOVE);
  await bot.ticks(8); // the climb fades back in: a click before that is not taken
  await walk(bot, STAND);
});
