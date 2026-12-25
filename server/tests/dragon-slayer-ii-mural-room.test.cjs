// Run after `yarn build`: node --test tests/dragon-slayer-ii-mural-room.test.cjs
// The mural room beyond the blockage in Elvarg's lair (Dragon Slayer II): its Cave Entrance leads out beside the tunnel, and the tunnel
// leads back in. The Cave Entrance answered nothing, so only a teleport left the room, and the tunnel worked once.
"use strict";
const assert = require("node:assert/strict");
const { test } = require("node:test");
const { scenario } = require("./helpers/scenario.cjs");

const MURAL_READ = 5; // Progress.DragonSlayerII: MAP, the step after the room
test("walkTo leaves the mural room and comes back to it", async (t) => {
  const bot = await scenario(t, { at: [2867, 9678, 0], quests: { "Dragon Slayer I": "complete", "Dragon Slayer II": MURAL_READ } });
  const { result, why } = await bot.run(async (sdk) => {
    const at = () => { const me = sdk.client.read.getPlayer(); return [me.x, me.y, me.z]; };
    const out = await sdk.client.actions.walkTo(2856, 9644, 0, { z: 0, timeoutTicks: 60 }), lair = at();
    const back = await sdk.client.actions.walkTo(2866, 9678, 0, { z: 0, timeoutTicks: 60 });
    return { out, lair, back, room: at() };
  }, { maxTicks: 140 });
  assert.ok(result, why);
  assert.equal(result.out.success, true, JSON.stringify(result.out).slice(0, 500));
  assert.deepEqual(result.lair, [2856, 9644, 0]);
  assert.equal(result.back.success, true, JSON.stringify(result.back).slice(0, 500));
  assert.deepEqual(result.room, [2866, 9678, 0]);
});
