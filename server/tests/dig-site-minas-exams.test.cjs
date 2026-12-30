// Run after `yarn build`: node --test tests/dig-site-minas-exams.test.cjs
// Historian Minas (1902 at 3264,3455,1, Varrock Museum), under "Tell me about
// other sections" -> "Dig Site find cleaning area", replies by the player's
// Dig Site exams (Transcript:Historian Minas): before the quest he sends the
// player to the Exam Centre, during it he says they are working towards the
// exams, and with level 3 passed he invites them downstairs. Before this all
// three conditions were unanswered and he always gave the first reply.
// Wiki evidence only; no recording checked.
const assert = require("node:assert/strict");
const { after, before, test } = require("node:test");
const h = require("./quest-capture-harness.cjs");
h.key = "the_dig_site";

const MINAS = 1902, TILE = [3264, 3455, 1], SPOT = [3264, 3454, 1];
const PICKS = ["Tell me about other sections of the Museum.", "Dig Site find cleaning area"];
before(() => h.setup([[3264, 3455]], { definitions: true }));
after(() => h.teardown());

async function cleaningArea(f) {
  const npc = h.spawn(f, MINAS, TILE);
  return h.converse(f, () => h.talk(f, npc), PICKS);
}

test("before the quest Minas sends the player to the Exam Centre", async (t) => {
  const f = h.actor(t, { at: SPOT, stage: 0, done: [] });
  const lines = await cleaningArea(f);
  assert.ok(lines.some((line) => line.includes("Oh, I don't have those.")), JSON.stringify(lines));
});

test("during the quest Minas says the player is working towards the exams", async (t) => {
  const f = h.actor(t, { at: SPOT, stage: 2, done: [] });
  const lines = await cleaningArea(f);
  assert.ok(lines.some((line) => line.includes("Oh, I'm already working towards those!")), JSON.stringify(lines));
  assert.ok(!lines.some((line) => line.includes("Oh, I don't have those.")), JSON.stringify(lines));
});

test("with level 3 passed Minas invites the player downstairs", async (t) => {
  const f = h.actor(t, { at: SPOT, stage: 4, done: [] });
  const lines = await cleaningArea(f);
  assert.ok(lines.some((line) => line.includes("Oh, I already have those!")), JSON.stringify(lines));
  assert.ok(lines.some((line) => line.includes("pop downstairs and clean up some finds")), JSON.stringify(lines));
});
