// Run from server/: node --test tests/player-sdk-walk-tent-door.test.cjs
//
// The Mountain Camp's southern tent is entered by "Go-through" flaps (5891, 5893). They offer no "Open", so the planner saw a wall and
// had no route to the Ancient Rock inside (Mountain Daughter).
"use strict";
const assert = require("node:assert/strict");
const { test } = require("node:test");
const { scenario } = require("./helpers/scenario.cjs");

const OUTSIDE = [2804, 3667, 0];
const ROCK = { x: 2800, y: 3661 };

test("walkTo goes in through the tent's flap and out again", async (t) => {
  const bot = await scenario(t, { at: OUTSIDE });
  const { result, why } = await bot.run(async (sdk) => {
    const at = () => { const me = sdk.client.read.getPlayer(); return [me.x, me.y]; };
    const into = await sdk.client.actions.walkTo(ROCK.x, ROCK.y, 1, { timeoutTicks: 60 }), inside = at();
    const out = await sdk.client.actions.walkTo(OUTSIDE[0], OUTSIDE[1], 1, { timeoutTicks: 60 });
    return { into, inside, out, outside: at() };
  }, { maxTicks: 200 });
  assert.ok(result, why);
  assert.equal(result.into.success, true, JSON.stringify(result.into).slice(0, 500));
  assert.ok(result.inside[1] <= 3665, String(result.inside));
  assert.equal(result.out.success, true, JSON.stringify(result.out).slice(0, 500));
  assert.ok(result.outside[1] >= 3666, String(result.outside));
});

test("only a tent door's Go-through is a way through: other names keep needing Open or Release", () => {
  const { passName } = require("../plugins/player-sdk/client/navigation/Doors.PlayerSdk");
  assert.equal(passName(["Go-through"], "Tent door"), "Go-through");
  assert.equal(passName(["Go-through"], "Ice gate"), undefined);
  assert.equal(passName(["Go-through"]), undefined);
  assert.equal(passName(["Open", "Go-through"], "Tent door"), "Open");
});
