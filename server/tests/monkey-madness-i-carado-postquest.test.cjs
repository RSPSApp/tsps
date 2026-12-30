// Run after `yarn build`: node --test tests/monkey-madness-i-carado-postquest.test.cjs
// Monkey Madness I: after the quest, Carado in the Ape Atoll jail (parent spawn 7187 at
// (2775, 2801, 0), resolving to his aa form 7164) says his cell is larger than his room
// and that he is undercover now (Monkey Madness I page, "post-quest-carado"). The Grand
// Tree parent 7188 gives no talk with only Monkey Madness I complete. Controls: at
// stage 0 he does not use that line, and once Monkey Madness II has started it no
// longer plays either. Wiki evidence; no recording checked.
// Real dispatch, cache and map; no client ran.
const assert = require("node:assert/strict");
const { after, before, test } = require("node:test");
const h = require("./quest-capture-harness.cjs");
h.key = "monkey_madness_i";

const CARADO_PARENT = 7187, STAGE_COMPLETE = 9;
const TILE = [2775, 2801, 0], PLAYER = [2775, 2802, 0];
before(() => h.setup([[2775, 2802]], { definitions: true }));
after(() => h.teardown());

async function talk(f) {
  const npc = h.spawn(f, CARADO_PARENT, TILE);
  assert.equal(npc.getId(), CARADO_PARENT);
  return h.converse(f, () => h.talk(f, npc));
}

test("after the quest Carado in the Ape Atoll jail says his cell is larger than his room", async (t) => {
  const f = h.actor(t, { at: PLAYER, stage: STAGE_COMPLETE });
  const lines = await talk(f);
  assert.ok(lines.some((line) => line.includes("this jail cell is larger than my room")), JSON.stringify(lines));
});

test("control: before the quest he does not use the after-quest line", async (t) => {
  const f = h.actor(t, { at: PLAYER, stage: 0 });
  const lines = await talk(f);
  assert.ok(!lines.some((line) => line.includes("this jail cell is larger than my room")), JSON.stringify(lines));
});

test("control: once Monkey Madness II has started the Monkey Madness I talk no longer plays", async (t) => {
  const f = h.actor(t, { at: PLAYER, stage: STAGE_COMPLETE });
  h.quest("monkey_madness_ii").setStage(f.player, 1);
  const lines = await talk(f);
  assert.ok(!lines.some((line) => line.includes("this jail cell is larger than my room")), JSON.stringify(lines));
});
