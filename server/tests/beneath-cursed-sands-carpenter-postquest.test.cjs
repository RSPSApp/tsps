// Run after `yarn build`: node --test tests/beneath-cursed-sands-carpenter-postquest.test.cjs
// Beneath Cursed Sands: after the quest, the Carpenter is relieved the spots are gone
// (Transcript:Carpenter, "standard-dialogue-after-finishing-beneath-cursed-sands"; rsprox
// capture 331 rev 230, bcs_questcomplete_type varbit 13851 = 2, dialogue ticks 6943-6944).
// Before completion he does not play that talk (control).
// Real packets, plugins, cache and map; no client ran.
const assert = require("node:assert/strict");
const { after, before, test } = require("node:test");
const h = require("./quest-capture-harness.cjs");
h.key = "beneath_cursed_sands";

const CARPENTER = 4203, STAGE_COMPLETE = 108, HOME_TILE = [3311, 2771, 0];
before(() => h.setup([[3310, 2771]], { definitions: true }));
after(() => h.teardown());

async function talk(t, stage) {
  const f = h.actor(t, { at: [3310, 2771, 0], stage });
  const npc = h.spawn(f, CARPENTER, HOME_TILE);
  assert.equal(npc.getContentId?.(f.player) ?? npc.getId?.(), CARPENTER);
  return h.converse(f, () => h.talk(f, npc));
}

test("post-quest Carpenter is relieved the spots are gone", async (t) => {
  const lines = await talk(t, STAGE_COMPLETE);
  assert.ok(lines.some((line) => line.includes("Much better now that we've finally got rid of those spots.")), JSON.stringify(lines));
});

test("control: before completion the Carpenter does not play the relieved talk", async (t) => {
  const lines = await talk(t, 0);
  assert.ok(!lines.some((line) => line.includes("finally got rid of those spots")), JSON.stringify(lines));
});
