// Run after `yarn build`: node --test tests/monkey-madness-i-carado-postquest.test.cjs
// Monkey Madness I: after the quest, Carado (gs form 7165 at (2388, 3514, 1), the Grand Tree
// jail; his spawns are the mm_carado parents 7187/7188, whose Grand Tree form this is)
// says his cell is larger than his room and that he is undercover now (Monkey Madness I
// page, "post-quest-carado"). Control: at stage 0 he does not use that line. Wiki evidence;
// no recording checked. Real dispatch, cache and map; no client ran.
const assert = require("node:assert/strict");
const { after, before, test } = require("node:test");
const h = require("./quest-capture-harness.cjs");
h.key = "monkey_madness_i";

const CARADO = 7165, STAGE_COMPLETE = 9;
const TILE = [2388, 3514, 1], PLAYER = [2388, 3515, 1];
before(() => h.setup([[2388, 3515]], { definitions: true }));
after(() => h.teardown());

async function talk(f) {
  const npc = h.spawn(f, CARADO, TILE);
  assert.equal(npc.getContentId?.(f.player) ?? npc.getId?.(), CARADO);
  return h.converse(f, () => h.talk(f, npc));
}

test("after the quest Carado says his jail cell is larger than his room", async (t) => {
  const f = h.actor(t, { at: PLAYER, stage: STAGE_COMPLETE });
  const lines = await talk(f);
  assert.ok(lines.some((line) => line.includes("this jail cell is larger than my room")), JSON.stringify(lines));
});

test("control: before the quest he does not use the after-quest line", async (t) => {
  const f = h.actor(t, { at: PLAYER, stage: 0 });
  const lines = await talk(f);
  assert.ok(!lines.some((line) => line.includes("this jail cell is larger than my room")), JSON.stringify(lines));
});
