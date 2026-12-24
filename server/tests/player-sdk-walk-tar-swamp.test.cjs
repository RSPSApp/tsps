// Run from server/: node --test tests/player-sdk-walk-tar-swamp.test.cjs
//
// Fossil Island's rowboats ask where to, and the Tar Swamp's plants are cut or raked away and walked across before they grow back.
"use strict";
const assert = require("node:assert/strict");
const { test } = require("node:test");
const { scenario } = require("./helpers/scenario.cjs");

const walk = async (t, from, [x, y], inventory) => {
  const bot = await scenario(t, { at: from, seed: 1, quests: { "Bone Voyage": "complete" }, inventory });
  const { result, why } = await bot.run(async (sdk) => {
    const walked = await sdk.client.actions.walkTo(x, y, 0, { timeoutTicks: 700 });
    const me = sdk.client.read.getPlayer();
    return { walked, at: [me.x, me.y] };
  }, { maxTicks: 800 });
  assert.ok(result, why);
  return result;
};
const CAMP = [3724, 3807], BANK_ISLAND = [3766, 3899], LAIR = [3682, 3715];

for (const [from, to] of [[CAMP, BANK_ISLAND], [BANK_ISLAND, CAMP], [CAMP, LAIR], [LAIR, CAMP]]) {
  test(`walkTo goes from (${from}) to (${to})`, async (t) => {
    const { walked, at } = await walk(t, from, to, ["Bronze axe", "Rake"]);
    assert.deepEqual([walked.success, at], [true, to], JSON.stringify(walked).slice(0, 900));
  });
}

test("without an axe and a rake there is no way through the swamp", async (t) => {
  const { walked } = await walk(t, CAMP, LAIR, []);
  assert.equal(walked.success, false);
  assert.match(JSON.stringify(walked), /AXE=1|5341=1/);
});
