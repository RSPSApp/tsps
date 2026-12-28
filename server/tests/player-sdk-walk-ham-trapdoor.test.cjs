// Run from server/: node --test tests/player-sdk-walk-ham-trapdoor.test.cjs
//
// The H.A.M. Hideout's trapdoor (5492) answers Open with "This trapdoor seems totally locked.": its lock is picked first (Wiki, Trapdoor
// (H.A.M. Hideout)). walkTo only opened it, so the plan went down there and the walk never did.
"use strict";
const assert = require("node:assert/strict");
const { test } = require("node:test");
const { scenario } = require("./helpers/scenario.cjs");

test("walkTo picks the lock of the H.A.M. trapdoor and goes down", async (t) => {
  const bot = await scenario(t, { at: [3166, 3248, 0], skills: { thieving: 99 }, inventory: ["Lockpick"] });
  const { result, why } = await bot.run(async (sdk) => {
    const walked = await sdk.client.actions.walkTo(3155, 9644, 2, { z: 0, timeoutTicks: 300 });
    const me = sdk.client.read.getPlayer();
    return { walked, at: [me.x, me.y] };
  }, { maxTicks: 400 });
  assert.ok(result, why);
  assert.equal(result.walked.success, true, JSON.stringify(result.walked).slice(0, 700));
  assert.ok(result.at[1] > 9600, `stands at ${result.at}`);
});
