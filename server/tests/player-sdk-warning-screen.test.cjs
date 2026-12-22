// Run from server/: node --test tests/player-sdk-warning-screen.test.cjs
//
// The warning screens (interfaces cws_warning_<n>: "Proceed regardless" / "Stay here") open over a transport's click and hold it until
// they are answered. walkTo waited for the crossing or a chatbox question, saw neither and gave the way up, so nobody walked into the
// desert through Shantay Pass until the warning had been turned off by hand.
"use strict";
const assert = require("node:assert/strict");
const { test } = require("node:test");
const { scenario } = require("./helpers/scenario.cjs");

const NORTH = [3303, 3120, 0];
const DESERT = { x: 3304, y: 3110 };
const GATE = { id: 4031, x: 3302, y: 3116 };
const SHANTAY_WARNING = 10;

test("walkTo answers the desert warning at Shantay Pass and walks on", async (t) => {
  const bot = await scenario(t, { at: NORTH, inventory: ["Shantay pass"] });
  const { result } = await bot.run(async (sdk) => {
    const walked = await sdk.client.actions.walkTo(DESERT.x, DESERT.y, 1, { timeoutTicks: 120 });
    return { walked, at: sdk.client.read.getPlayer(), warning: sdk.client.queries.getWarning() };
  }, { maxTicks: 300 });
  assert.equal(result.walked.success, true, JSON.stringify(result.walked).slice(0, 400));
  assert.ok(result.at.y < GATE.y, `still north of the gate at ${result.at.x},${result.at.y}`);
  assert.equal(result.warning, null);
});

test("a script reads the open warning and answers it: No stays, Yes goes through", async (t) => {
  const bot = await scenario(t, { at: [3303, 3117, 0], inventory: ["Shantay pass"] });
  const { result } = await bot.run(async (sdk) => {
    const { read, queries, write, actions } = sdk.client;
    const ask = async () => {
      write.interactLoc(GATE.x, GATE.y, GATE.id, "Go-through");
      await actions.waitForCondition(() => queries.getWarning(), 15);
      return queries.getWarning();
    };
    const none = await actions.answerWarning(true);
    const first = await ask();
    const no = await actions.answerWarning(false);
    const stayed = read.getPlayer().y;
    await ask();
    const yes = await actions.answerWarning(true);
    await actions.waitForCondition(() => read.getPlayer().y < GATE.y, 15);
    return { none, first, no, stayed, yes };
  }, { maxTicks: 200 });
  assert.equal(result.none.reason, "not_open");
  assert.equal(result.first.warning, SHANTAY_WARNING);
  assert.equal(result.first.question, true);
  assert.equal(result.no.success, true, JSON.stringify(result.no));
  assert.equal(result.stayed, 3117);
  assert.equal(result.yes.success, true, JSON.stringify(result.yes));
});
