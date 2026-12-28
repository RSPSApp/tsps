// Run from server/: node --test tests/player-sdk-walk-shared-gate.test.cjs
//
// The Tree Gnome Stronghold's gate (190) stands open for a few ticks after somebody goes through. A route planned in those ticks
// is a plain walk through it; when the gate shut first, walkTo gave up ("Stuck at (2460, 3385) walking to (2460, 3382)").
"use strict";
const assert = require("node:assert/strict");
const { test } = require("node:test");
const { scenario } = require("./helpers/scenario.cjs");

const GATE = 190;

test("a route planned through a gate that shuts before the player is there is planned again", async (t) => {
  const bot = await scenario(t, { at: [2460, 3402, 0] });
  const { GameObject, Location, ObjectManager } = bot.core;
  const gate = new GameObject(GATE, new Location(2459, 3383, 0), 10, 2, null);
  ObjectManager.deregister(gate, true);
  let shut = false;
  const { result, why } = await bot.run(async (sdk) => {
    const walking = sdk.client.actions.walkTo(2461, 3370, 1, { timeoutTicks: 80 });
    await sdk.client.actions.waitForTicks(3);
    ObjectManager.register(gate, true);
    shut = true;
    const walked = await walking;
    const me = sdk.client.read.getPlayer();
    return { walked, at: [me.x, me.y] };
  }, { maxTicks: 160 });
  assert.ok(result, why);
  assert.equal(shut, true);
  assert.equal(result.walked.success, true, JSON.stringify(result.walked).slice(0, 500));
  assert.ok(result.at[1] < 3383, `outside: ${result.at}`);
});
