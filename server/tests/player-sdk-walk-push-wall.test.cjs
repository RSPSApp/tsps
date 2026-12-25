// Run from server/: node --test tests/player-sdk-walk-push-wall.test.cjs
//
// Two ways along Meiyerditch's walls have no floor until a wall beside them is pushed over: the wall (18131, varbit 2600; 18134, varbit
// 2601) offers "Push", falls, and only then does the "Walk-across Floor" (18132, 18135) of the same multiloc varbit show
// (quests/hallowvale/Ghetto.DarknessOfHallowvale.js). A walk along them found no floor to click and gave the way up.
"use strict";
const assert = require("node:assert/strict");
const { test } = require("node:test");
const { scenario } = require("./helpers/scenario.cjs");

const walk = async (bot, [x, y, z]) => {
  const { result, why } = await bot.run(async (sdk) => {
    const walked = await sdk.client.actions.walkTo(x, y, 0, { z, timeoutTicks: 60 });
    const me = sdk.client.read.getPlayer();
    return { walked, at: [me.x, me.y, me.z] };
  }, { maxTicks: 90 });
  assert.ok(result, why);
  return result;
};
const said = ({ walked, at }) => `${at} ${JSON.stringify(walked).slice(0, 500)}`;
const FOUND_THE_ROUTE = 65;

for (const [name, near, far] of [
  ["the first", [3604, 3214, 1], [3601, 3214, 1]],
  ["the second", [3623, 3207, 1], [3623, 3210, 1]],
]) {
  test(`walkTo pushes over ${name} wall in its way, and crosses the floor it makes`, async (t) => {
    const bot = await scenario(t, { at: near, quests: { "Darkness of Hallowvale": FOUND_THE_ROUTE }, skills: { agility: 60 } });
    const over = await walk(bot, far);
    assert.ok(over.walked.success, said(over));
    assert.deepEqual(over.at, far);
    // The wall is down now: back, and over again, with nothing to push.
    const back = await walk(bot, near);
    assert.ok(back.walked.success, said(back));
    const again = await walk(bot, far);
    assert.ok(again.walked.success, said(again));
    assert.deepEqual(again.at, far);
  });
}
