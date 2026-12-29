"use strict";

const assert = require("node:assert/strict");
const test = require("node:test");
const { scenario } = require("./helpers/scenario.cjs");

test("walkTo: a boat ride that begins with a message box is waited out, not taken for a refusal (Larry's boat home from Weiss)", async (t) => {
  const s = await scenario(t, { at: [2849, 3965], quests: { all: "complete" } });
  const run = await s.run(async (sdk) => sdk.client.actions.walkTo(2706, 3733, 2, { z: 0 }), { maxTicks: 120 });
  assert.equal(run.result?.success, true, run.why ?? run.result?.message);
  assert.deepEqual(run.result.legs.filter((leg) => leg.failed), []);
});
