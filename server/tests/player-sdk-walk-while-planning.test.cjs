"use strict";
// actions.walkTo steps toward its goal while a long route is still being searched. Upstairs there is no floor beyond a building's
// walls and nothing blocks the empty tiles, so a step that way leaves the building for good: from the Meiyerditch mine (floor 2)
// a bot walked out over half the map, 20 tiles a search, and no route led down again.
const assert = require("node:assert/strict");
const { test } = require("node:test");
const { scenario } = require("./helpers/scenario.cjs");

/** The tiles a player stood on during a walk to `goal` whose planning starts cold (the coarse map is built again). */
async function stoodOn(t, at, goal, timeoutTicks) {
  const Travel = require("../plugins/player-sdk/client/navigation/Travel.PlayerSdk");
  const bot = await scenario(t, { at });
  const { result } = await bot.run(async (sdk) => {
    Travel.setTransports(null);
    const seen = [];
    let walked = null;
    const walk = sdk.client.actions.walkTo(goal[0], goal[1], 2, { z: goal[2], timeoutTicks }).then((r) => { walked = r; });
    while (!walked) {
      const { x, y, z } = sdk.client.read.getPlayer();
      seen.push([x, y, z]);
      await sdk.client.actions.waitForTicks(1);
    }
    await walk;
    const { x, y, z } = sdk.client.read.getPlayer();
    return { walked, seen: [...seen, [x, y, z]] };
  }, { maxTicks: timeoutTicks + 200 });
  return result;
}

test("upstairs, a player stands where they are until the way is found", async (t) => {
  const MINE = [2391, 4620, 2]; // the Meiyerditch mine: the only way out is the vyrewatch's
  const { walked, seen } = await stoodOn(t, MINE, [3627, 9644, 0], 120);
  assert.equal(walked.success, false, JSON.stringify(walked).slice(0, 200));
  assert.deepEqual([...new Set(seen.map(String))], [String(MINE)], "it left its tile with no way known");
});

test("on the ground they still set off toward it meanwhile", async (t) => {
  const { seen } = await stoodOn(t, [2957, 3425, 0], [3103, 9571, 0], 6);
  assert.ok(new Set(seen.map(String)).size > 1, JSON.stringify(seen));
});
