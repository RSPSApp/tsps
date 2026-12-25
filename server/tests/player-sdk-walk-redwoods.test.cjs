// Run from server/: node --test tests/player-sdk-walk-redwoods.test.cjs
//
// The Woodcutting Guild's redwoods are cut from a platform round each trunk, up a rope ladder on its west or east side (28857 up, 28858
// down). The route data had none of the four ladders, so a walk to a redwood found "No route".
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
  assert.ok(result.walked.success, `${result.at} ${JSON.stringify(result.walked).slice(0, 500)}`);
  assert.deepEqual(result.at, [x, y, z]);
};

const LADDERS = [
  ["south tree, west side", [1565, 3483, 0], [1567, 3484, 1]],
  ["south tree, east side", [1576, 3483, 0], [1574, 3484, 1]],
  ["north tree, west side", [1565, 3493, 0], [1567, 3492, 1]],
  ["north tree, east side", [1576, 3493, 0], [1574, 3492, 1]],
];
for (const [name, ground, platform] of LADDERS) {
  test(`walkTo climbs to a redwood's platform and down again: ${name}`, async (t) => {
    const bot = await scenario(t, { at: ground, skills: { Woodcutting: 90 } });
    await walk(bot, platform);
    await walk(bot, ground);
  });
}
