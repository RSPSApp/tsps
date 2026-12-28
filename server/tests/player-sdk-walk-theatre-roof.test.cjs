// Run after `yarn build`: node --test tests/player-sdk-walk-theatre-roof.test.cjs
//
// A Taste of Hope takes the player over the Theatre of Blood's roof to the spy window. The route data had none of its obstacles, so a walk
// away from the window found "No route" and only a teleport got the player down.
"use strict";
const assert = require("node:assert/strict");
const { test } = require("node:test");
const { scenario } = require("./helpers/scenario.cjs");

const GROUND = [3644, 3205, 0];
for (const [place, at] of [["the spy window", [3686, 3231, 2]], ["the ridge", [3663, 3237, 3]], ["the first roof", [3644, 3220, 2]]]) {
  test(`walkTo gets down from ${place}`, async (t) => {
    const bot = await scenario(t, { at });
    const { result, why } = await bot.run(async (sdk) => {
      const walked = await sdk.client.actions.walkTo(...GROUND.slice(0, 2), 0, { z: 0, timeoutTicks: 300 });
      const me = sdk.client.read.getPlayer();
      return { walked, at: [me.x, me.y, me.z] };
    }, { maxTicks: 330 });
    assert.ok(result, why);
    assert.equal(result.walked.success, true, JSON.stringify(result.walked).slice(0, 600));
    assert.deepEqual(result.at, GROUND);
  });
}
