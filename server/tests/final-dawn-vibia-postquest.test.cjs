// Run after `yarn build`: node --test tests/final-dawn-vibia-postquest.test.cjs
// The Final Dawn: after the quest, Captain Vibia (14301 at (1652, 3146, 2)) says things
// are well and Prince Itzla tasked her with watching the remains (Captain Vibia page,
// "after-the-final-dawn"). Control: at stage 0 she does not use that line. Wiki evidence;
// no recording checked. Real dispatch, cache and map; no client ran.
const assert = require("node:assert/strict");
const { after, before, test } = require("node:test");
const h = require("./quest-capture-harness.cjs");
h.key = "the_final_dawn";

const VIBIA = 14301, STAGE_COMPLETE = 68;
const TILE = [1652, 3146, 2], PLAYER = [1652, 3147, 2];
before(() => h.setup([[1652, 3147]], { definitions: true }));
after(() => h.teardown());

async function talk(f) {
  const npc = h.spawn(f, VIBIA, TILE);
  assert.equal(npc.getId(), VIBIA);
  return h.converse(f, () => h.talk(f, npc));
}

test("after the quest Vibia says things are well", async (t) => {
  const f = h.actor(t, { at: PLAYER, stage: STAGE_COMPLETE });
  const lines = await talk(f);
  assert.ok(lines.some((line) => line.includes("Things are very well thank you.")), JSON.stringify(lines));
});

test("control: before the quest she does not use the after-quest line", async (t) => {
  const f = h.actor(t, { at: PLAYER, stage: 0 });
  const lines = await talk(f);
  assert.ok(!lines.some((line) => line.includes("Things are very well thank you.")), JSON.stringify(lines));
});
