// Run after `yarn build`: node --test tests/the-dig-site-orlando-postquest.test.cjs
// The Dig Site: after the quest, Orlando Smith (6001 at his spawn tile (1759, 4955, 0))
// thanks the player from his own page's after-quiz variant
// (Transcript:Orlando Smith, "talking-to-him-after-completing-the-natural-history-quiz")
// instead of the quiz-start talk. Before the quest he still gives that talk (control).
// Real dispatch, cache and map; no client ran.
const assert = require("node:assert/strict");
const { after, before, test } = require("node:test");
const h = require("./quest-capture-harness.cjs");
h.key = "the_dig_site";

const ORLANDO = 6001;
const SPAWN_TILE = [1759, 4955, 0], PLAYER_TILE = [1759, 4956, 0];
before(() => h.setup([[1759, 4956]], { definitions: true }));
after(() => h.teardown());

async function talk(t, stage) {
  const f = h.actor(t, { at: PLAYER_TILE, stage });
  const npc = h.spawn(f, ORLANDO, SPAWN_TILE);
  assert.equal(npc.getContentId?.(f.player) ?? npc.getId?.(), ORLANDO);
  return h.converse(f, () => h.talk(f, npc));
}

test("post-quest Orlando thanks the player for his help", async (t) => {
  const lines = await talk(t, h.quest().completionValue);
  assert.ok(lines.some((line) => line.includes("Thanks for all your help, mate. Hope you enjoy the museum!")), JSON.stringify(lines));
  assert.ok(!lines.some((line) => line.includes("come a gutser with these displays")), JSON.stringify(lines));
});

test("control: before the quest Orlando still gives the quiz-start talk", async (t) => {
  const lines = await talk(t, 0);
  assert.ok(lines.some((line) => line.includes("come a gutser with these displays")), JSON.stringify(lines));
});
