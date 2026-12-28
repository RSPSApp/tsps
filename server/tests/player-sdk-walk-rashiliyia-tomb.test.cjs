// Run from server/: node --test tests/player-sdk-walk-rashiliyia-tomb.test.cjs
//
// Shilo Village: inside the carved doors the way to Rashiliyia's tomb is through the ancient metal gate (2255, 2256) and down the rocks
// (2257), with the beads of the dead worn. The planner had neither: "No route from (2929, 9525, 0) to (2893, 9480, 0)".
"use strict";
const assert = require("node:assert/strict");
const { test } = require("node:test");
const { scenario } = require("./helpers/scenario.cjs");

const INSIDE = [2929, 9525, 0], TOMB_DOORS = [2893, 9480, 0], BEADS = 616;
const walk = async (bot, [x, y]) => {
  const { result, why } = await bot.run(async (sdk) => {
    const walked = await sdk.client.actions.walkTo(x, y, 0, { timeoutTicks: 150 });
    const me = sdk.client.read.getPlayer();
    return { walked, at: [me.x, me.y] };
  }, { maxTicks: 220 });
  assert.ok(result, why);
  return result;
};

test("with the beads worn walkTo goes through the gate and down the rocks to the tomb, and back up", async (t) => {
  const bot = await scenario(t, { at: INSIDE, quests: { "Shilo Village": 11 }, equipment: [{ id: BEADS, amount: 1 }] });
  const down = await walk(bot, TOMB_DOORS);
  assert.equal(down.walked.success, true, JSON.stringify(down.walked).slice(0, 700));
  assert.deepEqual(down.at, TOMB_DOORS.slice(0, 2));
  const up = await walk(bot, INSIDE);
  assert.equal(up.walked.success, true, JSON.stringify(up.walked).slice(0, 700));
});

test("with the beads carried, not worn, it says so and is not sent to the gate", async (t) => {
  const { walked, at } = await walk(await scenario(t, { at: INSIDE, quests: { "Shilo Village": 11 }, inventory: [{ id: BEADS, amount: 1 }] }), TOMB_DOORS);
  assert.equal(walked.reason, "needs_requirements", JSON.stringify(walked).slice(0, 700));
  assert.match(JSON.stringify(walked), /WORN_616=1/);
  assert.deepEqual(at, INSIDE.slice(0, 2));
});

test("without the beads it says what it needs", async (t) => {
  const { walked } = await walk(await scenario(t, { at: INSIDE, quests: { "Shilo Village": 11 } }), TOMB_DOORS);
  assert.equal(walked.reason, "needs_requirements", JSON.stringify(walked).slice(0, 700));
});
