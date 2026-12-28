// Run from server/: node --test tests/player-sdk-walk-curtain.test.cjs
//
// A closed curtain (1533) is the only way into the captain's building in the Desert Mining Camp, as in Pollnivneach's houses. The
// planner knew doors and gates by name and saw a wall, so it had no route to the ladder The Tourist Trap sends a player up.
"use strict";
const assert = require("node:assert/strict");
const { test } = require("node:test");
const { scenario } = require("./helpers/scenario.cjs");

const YARD = [3291, 3028, 0];
const LADDER = { x: 3290, y: 3035 };

test("walkTo goes in through a closed curtain and out again", async (t) => {
  const bot = await scenario(t, { at: YARD });
  const { result, why } = await bot.run(async (sdk) => {
    const at = () => { const me = sdk.client.read.getPlayer(); return [me.x, me.y]; };
    const into = await sdk.client.actions.walkTo(LADDER.x, LADDER.y, 0, { timeoutTicks: 60 }), inside = at();
    const out = await sdk.client.actions.walkTo(YARD[0], YARD[1], 0, { timeoutTicks: 60 });
    return { into, inside, out, outside: at() };
  }, { maxTicks: 200 });
  assert.ok(result, why);
  assert.equal(result.into.success, true, JSON.stringify(result.into).slice(0, 500));
  assert.deepEqual(result.inside, [LADDER.x, LADDER.y]);
  assert.equal(result.out.success, true, JSON.stringify(result.out).slice(0, 500));
  assert.deepEqual(result.outside, [YARD[0], YARD[1]]);
});

test("a curtain is a way through only where it stands in a doorway, not hung on a wall", () => {
  const { isDoor } = require("../plugins/player-sdk/client/navigation/Doors.PlayerSdk");
  assert.equal(isDoor("Curtain", 0), true);
  assert.equal(isDoor("Curtain", 4), false);
  assert.equal(isDoor("Curtain", 10), false);
  assert.equal(isDoor("Large door", 0), true);
  assert.equal(isDoor("Gate", 9), true);
  assert.equal(isDoor("Window", 0), false);
});
