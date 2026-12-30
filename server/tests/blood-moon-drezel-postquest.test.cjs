// Run after `yarn build`: node --test tests/blood-moon-drezel-postquest.test.cjs
// The Blood Moon Rises: after the quest, Drezel in his cell (9636 at
// (3417, 3489, 2)) plays his after-the-blood-moon-rises talk about not
// having to worry as much about the vampyres. Control: before the quest he
// does not use that line. Wiki evidence (Transcript:Drezel); no recording
// checked. Real dispatch, cache and map; no client ran.
const assert = require("node:assert/strict");
const { after, before, test } = require("node:test");
const h = require("./quest-capture-harness.cjs");
h.key = "the_blood_moon_rises";

const DREZEL = 9636;
const TILE = [3417, 3489, 2], PLAYER = [3417, 3488, 2];
const AFTER_LINE = "not overly comfortable";
const DONE = ["lost_city", "nature_spirit", "priest_in_peril", "darkness_of_hallowvale", "taste_of_hope", "sins_of_the_father"];
before(() => h.setup([[3417, 3489]], { definitions: true }));
after(() => h.teardown());

async function talk(f) {
  const npc = h.spawn(f, DREZEL, TILE);
  return h.converse(f, () => h.talk(f, npc));
}

test("after The Blood Moon Rises Drezel speaks of the vampyres uneasily", async (t) => {
  const f = h.actor(t, { at: PLAYER, stage: h.quest().completionValue, items: [2952], done: DONE });
  const lines = await talk(f);
  assert.ok(lines.some((line) => line.includes(AFTER_LINE)), JSON.stringify(lines));
});

test("control: before the quest he does not use the after line", async (t) => {
  const f = h.actor(t, { at: PLAYER, stage: 0, items: [2952], done: DONE });
  const lines = await talk(f);
  assert.ok(!lines.some((line) => line.includes(AFTER_LINE)), JSON.stringify(lines));
});
