// Run from server/: node --test tests/player-sdk-walk-quidamortem-cave.test.cjs
//
// Tale of the Righteous: Quidamortem Cave is left by its rope (31967), and its magic gate (32507) lets a player through both ways once the
// corrupt lizardman is dead. The planner had neither, so after the talk at the altar there was "No route" out of the cave.
"use strict";
const assert = require("node:assert/strict");
const { test } = require("node:test");
const { scenario } = require("./helpers/scenario.cjs");

const ALTAR = [1171, 9932, 0], OUTSIDE = { x: 1220, y: 3557 };

test("walkTo leaves Quidamortem Cave from the altar, through the magic gate and up the rope", async (t) => {
  const bot = await scenario(t, { at: ALTAR, quests: { "Tale of the Righteous": 14 } });
  const { result, why } = await bot.run(async (sdk) => {
    const walked = await sdk.client.actions.walkTo(OUTSIDE.x, OUTSIDE.y, 3, { timeoutTicks: 200 });
    const me = sdk.client.read.getPlayer();
    return { walked, at: [me.x, me.y] };
  }, { maxTicks: 300 });
  assert.ok(result, why);
  assert.equal(result.walked.success, true, JSON.stringify(result.walked).slice(0, 700));
});

test("the gate is no way through while the lizardman lives", async (t) => {
  const bot = await scenario(t, { at: ALTAR, quests: { "Tale of the Righteous": 9 } });
  assert.notEqual(bot.sdk.client.queries.planTravel(OUTSIDE.x, OUTSIDE.y, 0).result, "planned");
});
