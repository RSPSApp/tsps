// Run from server/: node --test tests/player-sdk-walk-cut-through.test.cjs
//
// Plants a player cuts a way through (the Kharazi Jungle's bushes and trees, the dead trees before the Kendal's cave) put them on the
// tile beyond the plant they cut. Where two are as near, walkTo took either, and was left between plants with no way on.
"use strict";
const assert = require("node:assert/strict");
const { test } = require("node:test");
const { scenario } = require("./helpers/scenario.cjs");

const RADIMUS_NOTES = 714;
const walk = async (bot, [x, y], timeoutTicks = 900) => {
  const { result, why } = await bot.run(async (sdk) => {
    const walked = await sdk.client.actions.walkTo(x, y, 0, { timeoutTicks });
    const me = sdk.client.read.getPlayer();
    return { walked, at: [me.x, me.y] };
  }, { maxTicks: timeoutTicks + 100 });
  assert.ok(result, why);
  return result;
};
const said = ({ walked, at }) => `${at}: ${JSON.stringify(walked).slice(0, 900)}`;

const CLEARING = [2790, 2915];
for (const [seed, from] of [[1, [2762, 2946, 0]], [2, [2793, 2944, 0]]]) {
  test(`walkTo cuts its way into the Kharazi Jungle from (${from[0]}, ${from[1]}) and out again`, async (t) => {
    const bot = await scenario(t, { at: from, seed, quests: { "Legends' Quest": 1 }, skills: { woodcutting: 60, hitpoints: 90 },
      inventory: [{ id: RADIMUS_NOTES, amount: 1 }, "Rune axe", "Machete"] });
    const into = await walk(bot, CLEARING);
    assert.equal(into.walked.success, true, said(into));
    assert.deepEqual(into.at, CLEARING);
    const out = await walk(bot, from);
    assert.equal(out.walked.success, true, said(out));
  });
}

test("a dead tree somebody has just cut is waited for, not the other one cut", async (t) => {
  const west = [2801, 3703], east = [2803, 3703];
  const bot = await scenario(t, { at: [...east, 0], seed: 3, skills: { woodcutting: 60 }, inventory: ["Rune axe"] });
  const over = await walk(bot, west, 60);
  assert.deepEqual([over.walked.success, over.at], [true, west], said(over));
  // The tree is a stump for 11 ticks; the other dead tree, 5 tiles on, is whole.
  const back = await walk(bot, east, 60);
  assert.deepEqual([back.walked.success, back.at], [true, east], said(back));
  assert.deepEqual(back.walked.legs?.filter((leg) => leg.failed) ?? [], [], said(back));
});

test("an axe the player cannot use does not keep it clicking", async (t) => {
  const bot = await scenario(t, { at: [2808, 3703, 0], seed: 4, inventory: ["Rune axe"] });
  const refused = await walk(bot, [2806, 3703], 300);
  assert.equal(refused.walked.success, false, said(refused));
  assert.match(JSON.stringify(refused.walked), /Dead tree is not being cut/);
  assert.notEqual(refused.walked.reason, "timeout", said(refused));
});
