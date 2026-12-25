// Run after `yarn build`: node --test tests/player-sdk-walk-thickets.test.cjs
//
// Isafdar's thickets stand three in a row, one tile apart, and the game holds the player for three ticks after each. The walk clicked the
// second at once, the click was dropped, and after half a minute the thicket was taken for shut: "No route" from the tile between two.
"use strict";
const assert = require("node:assert/strict");
const { test } = require("node:test");
const { scenario } = require("./helpers/scenario.cjs");

const EAST = [2274, 3192, 0], WEST = [2265, 3192, 0];
for (const [way, from, to] of [["west", EAST, WEST], ["east", WEST, EAST]]) {
  test(`a walk ${way} through three thickets in a row clicks each until it is let in`, async (t) => {
    const bot = await scenario(t, { at: from, skills: { agility: 70 }, quests: { Regicide: "complete" } });
    const { result } = await bot.run(async (sdk) => {
      const route = sdk.client.queries.planTravel(...to), start = sdk.client.read.tick();
      const walked = await sdk.client.actions.walkTo(to[0], to[1], 0, { z: 0 });
      return { thickets: route.legs.filter((l) => /Dense forest/i.test(l.transport?.menu ?? "")).length, walked, ticks: sdk.client.read.tick() - start, at: sdk.client.read.getPlayer() };
    }, { maxTicks: 400 });
    assert.equal(result.thickets, 3);
    assert.equal(result.walked.success, true, JSON.stringify(result.walked).slice(0, 400));
    assert.deepEqual([result.at.x, result.at.y], to.slice(0, 2));
    assert.ok(result.ticks <= 50, `${result.ticks} ticks for three thickets`);
  });
}

// The tries after the first had a waiting time of their own, so a walk with a few ticks left went on past them.
for (const held of [true, false]) {
  test(`a walk that runs out of time at a thicket ends then, ${held ? "held where it stands" : "on its way through"}`, async (t) => {
    for (const budget of [1, 2, 4, 6, 7, 8, 11, 14]) {
      const bot = await scenario(t, { at: EAST, skills: { agility: 70 }, quests: { Regicide: "complete" } });
      if (held) bot.player.getMovementQueue().setBlockMovement(true);
      const { result, why } = await bot.run(async (sdk) => {
        const start = sdk.client.read.tick();
        const walked = await sdk.client.actions.walkTo(2265, 3192, 0, { z: 0, timeoutTicks: budget });
        return { walked, ticks: sdk.client.read.tick() - start };
      }, { maxTicks: 100 });
      assert.ok(result, why);
      assert.equal(result.walked.reason, "timeout", JSON.stringify(result.walked).slice(0, 400));
      assert.equal(result.ticks, budget, `${budget} ticks to walk in`);
    }
  });
}
