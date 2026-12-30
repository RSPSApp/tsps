// Run after `yarn build`: node --test tests/taste-of-hope-drezel-postquest.test.cjs
// A Taste of Hope: after the quest, Drezel in his cell (9636 at
// (3417, 3489, 2)) plays his after-a-taste-of-hope talk about the new
// vampyre weapon instead of the Priest-in-Peril/Nature Spirit post-quest
// talks. Control: before the quest he does not use that line. Wiki evidence
// (Transcript:Drezel); no recording checked. Real dispatch, cache and map;
// no client ran.
const assert = require("node:assert/strict");
const { after, before, test } = require("node:test");
const h = require("./quest-capture-harness.cjs");
h.key = "taste_of_hope";

const DREZEL = 9636;
const TILE = [3417, 3489, 2], PLAYER = [3417, 3488, 2];
const AFTER_LINE = "How's everything going";
before(() => h.setup([[3417, 3489], [3440, 9895]], { definitions: true }));
after(() => h.teardown());

async function talk(f) {
  const npc = h.spawn(f, DREZEL, TILE);
  return h.converse(f, () => h.talk(f, npc));
}

test("after A Taste of Hope Drezel asks how everything is going", async (t) => {
  const f = h.actor(t, { at: PLAYER, stage: h.quest().completionValue, items: [2952], done: ["lost_city", "nature_spirit", "priest_in_peril", "darkness_of_hallowvale"] });
  const lines = await talk(f);
  assert.ok(lines.some((line) => line.includes(AFTER_LINE)), JSON.stringify(lines));
});

test("the mausoleum Drezel (9805) also uses the after-ToH talk", async (t) => {
  const f = h.actor(t, { at: [3440, 9894, 0], stage: h.quest().completionValue, items: [2952], done: ["lost_city", "nature_spirit", "priest_in_peril", "darkness_of_hallowvale"] });
  const npc = h.spawn(f, 9805, [3440, 9895, 0]); // the mausoleum spawn form, resolving to 9636 in the cell branch check by tile
  const lines = await h.converse(f, () => h.talk(f, npc));
  assert.ok(lines.some((line) => line.includes(AFTER_LINE)), JSON.stringify(lines));
});

test("control: before the quest he does not use the after line", async (t) => {
  const f = h.actor(t, { at: PLAYER, stage: 0, items: [2952], done: ["lost_city", "nature_spirit", "priest_in_peril", "darkness_of_hallowvale"] });
  const lines = await talk(f);
  assert.ok(!lines.some((line) => line.includes(AFTER_LINE)), JSON.stringify(lines));
});
