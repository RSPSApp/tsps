// Run after `yarn build`: node --test tests/another-slice-of-ham-alvijar-postquest.test.cjs
// Another Slice of H.A.M.: after the quest, Ambassador Alvijar (5177, spawned
// 6282 at (2730, 5366, 1)) plays his "after-another-slice-of-h-a-m" random
// talks instead of falling through to the goblin-scribe variant. Control: at
// the artefacts stage he plays the during-quest talk, never the after lines.
// Wiki evidence (Transcript:Ambassador Alvijar); no recording checked.
// Real dispatch, cache and map; no client ran.
const assert = require("node:assert/strict");
const { after, before, test } = require("node:test");
const h = require("./quest-capture-harness.cjs");
h.key = "another_slice_of_ham";

const ALVIJAR = 5177, STAGE_ARTEFACTS = 3, STAGE_COMPLETE = 11;
const TILE = [2730, 5366, 1], PLAYER = [2730, 5365, 1];
const AFTER_LINES = ["ventured onto the surface", "can't stand these goblins", "Trade with the goblins is going well", "complete the train link", "I miss Keldagrim"];
before(() => h.setup([[2730, 5366]], { definitions: true }));
after(() => h.teardown());

async function talk(f) {
  const npc = h.spawn(f, ALVIJAR, TILE);
  assert.equal(npc.getContentId?.(f.player) ?? npc.getId?.(), ALVIJAR);
  return h.converse(f, () => h.talk(f, npc));
}

test("after the quest Alvijar plays his post-quest talks", async (t) => {
  const f = h.actor(t, { at: PLAYER, stage: STAGE_COMPLETE });
  const lines = await talk(f);
  assert.ok(lines.some((line) => AFTER_LINES.some((fragment) => line.includes(fragment))), JSON.stringify(lines));
});

test("control: during the artefacts stage he does not use the after-quest lines", async (t) => {
  const f = h.actor(t, { at: PLAYER, stage: STAGE_ARTEFACTS });
  const lines = await talk(f);
  assert.ok(!lines.some((line) => AFTER_LINES.some((fragment) => line.includes(fragment))), JSON.stringify(lines));
});
