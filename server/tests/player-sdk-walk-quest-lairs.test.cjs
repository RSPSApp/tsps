// Run after `yarn build`: node --test tests/player-sdk-walk-quest-lairs.test.cjs
//
// Two places a quest leads into whose ways out the route data lacked, so a walk away from them found "No route": the Twilight Temple's
// basement (The Final Dawn) and Elvarg's lair, behind its low wall (Dragon Slayer I and II).
"use strict";
const assert = require("node:assert/strict");
const { test } = require("node:test");
const { scenario } = require("./helpers/scenario.cjs");

const WALKS = [
  ["out of the temple's basement", { "The Final Dawn": 9 }, [1690, 9706, 0], [1675, 3243, 0]],
  ["out of the temple's back rooms", { "The Final Dawn": 9 }, [1711, 9704, 0], [1675, 3243, 0]],
  ["back into the temple's basement", { "The Final Dawn": 9 }, [1675, 3243, 0], [1675, 9693, 0]],
  ["out of Elvarg's lair", { "Dragon Slayer I": "complete" }, [2855, 9640, 0], [2842, 9640, 0]],
  ["into Elvarg's lair once she is slain", { "Dragon Slayer I": "complete" }, [2842, 9640, 0], [2855, 9640, 0]],
];
for (const [name, quests, from, to] of WALKS) {
  test(`walkTo gets ${name}`, async (t) => {
    const bot = await scenario(t, { at: from, quests });
    const { result, why } = await bot.run(async (sdk) => {
      const walked = await sdk.client.actions.walkTo(to[0], to[1], to[2], { z: to[2], timeoutTicks: 120 });
      const me = sdk.client.read.getPlayer();
      return { walked, at: [me.x, me.y, me.z] };
    }, { maxTicks: 150 });
    assert.ok(result, why);
    assert.ok(result.walked.success, `${result.at} ${JSON.stringify(result.walked).slice(0, 500)}`);
    assert.deepEqual(result.at, to);
  });
}
