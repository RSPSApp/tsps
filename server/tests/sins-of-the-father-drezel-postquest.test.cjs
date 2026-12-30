// Run after `yarn build`: node --test tests/sins-of-the-father-drezel-postquest.test.cjs
// Sins of the Father: after the quest, Drezel in his cell (9636 at
// (3417, 3489, 2)) plays his after-sins-of-the-father talk ("We lost
// everything, Drezel") instead of the earlier post-quest talks, until The
// Blood Moon Rises owns him. Control: before the quest he does not use that
// line. Wiki evidence (Transcript:Drezel); no recording checked. Real
// dispatch, cache and map; no client ran.
const assert = require("node:assert/strict");
const { after, before, test } = require("node:test");
const h = require("./quest-capture-harness.cjs");
h.key = "sins_of_the_father";

const DREZEL = 9636;
const TILE = [3417, 3489, 2], PLAYER = [3417, 3488, 2];
const AFTER_LINE = "We lost everything, Drezel";
const DONE = ["lost_city", "nature_spirit", "priest_in_peril", "darkness_of_hallowvale", "taste_of_hope"];
before(() => h.setup([[3417, 3489]], { definitions: true }));
after(() => h.teardown());

async function talk(f) {
  const npc = h.spawn(f, DREZEL, TILE);
  return h.converse(f, () => h.talk(f, npc));
}

test("after Sins of the Father Drezel speaks of what was lost", async (t) => {
  const f = h.actor(t, { at: PLAYER, stage: h.quest().completionValue, items: [2952], done: DONE });
  const lines = await talk(f);
  assert.ok(lines.some((line) => line.includes(AFTER_LINE)), JSON.stringify(lines));
});

test("control: before the quest he does not use the after line", async (t) => {
  const f = h.actor(t, { at: PLAYER, stage: 0, items: [2952], done: DONE });
  const lines = await talk(f);
  assert.ok(!lines.some((line) => line.includes(AFTER_LINE)), JSON.stringify(lines));
});
