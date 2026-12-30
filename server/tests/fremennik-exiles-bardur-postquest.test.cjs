// Run after `yarn build`: node --test tests/fremennik-exiles-bardur-postquest.test.cjs
// The Fremennik Exiles: after the quest, Bardur apologises for his exile behaviour
// (Transcript:Bardur, "after-completing-the-fremennik-exiles") instead of the generic
// hostile pre-Trials talk. Real packets, plugins, cache and map; no client ran.
const assert = require("node:assert/strict");
const { after, before, test } = require("node:test");
const h = require("./quest-capture-harness.cjs");
h.key = "the_fremennik_exiles";

const BARDUR = 2263;
before(() => h.setup([[1850, 4387]], { definitions: true }));
after(() => h.teardown());

test("post-quest Bardur apologises instead of the hostile outerlander talk", async (t) => {
  const f = h.actor(t, { at: [1850, 4387, 1], stage: 130 }); // STAGE_COMPLETE
  const npc = h.spawn(f, BARDUR, [1851, 4387, 1]);
  const lines = await h.converse(f, () => h.talk(f, npc));
  assert.ok(lines.some((line) => line.includes("I'm sorry about the way I acted while you were exiled")), JSON.stringify(lines));
  assert.ok(!lines.some((line) => line.includes("Do not interrupt me in my business")), JSON.stringify(lines));
});
