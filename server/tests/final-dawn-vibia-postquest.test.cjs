// Run after `yarn build`: node --test tests/final-dawn-vibia-postquest.test.cjs
// The Final Dawn: after the quest, Captain Vibia plays her
// "after-the-final-dawn" talk about the remaining Emissaries instead of
// falling through her talk handler to the standard dialogue. Control: at
// the safehouse stage she does not use the after line. Wiki evidence
// (Transcript:Captain Vibia); no recording checked. Real dispatch, cache
// and map; no client ran.
const assert = require("node:assert/strict");
const { after, before, test } = require("node:test");
const h = require("./quest-capture-harness.cjs");
h.key = "the_final_dawn";

const VIBIA = 14301, STAGE_SAFEHOUSE = 11, STAGE_COMPLETE = 68;
const TILE = [1652, 3146, 2], PLAYER = [1652, 3145, 2];
const AFTER_LINE = "keeping an eye on the remaining Emissaries";
before(() => h.setup([[1652, 3146]], { definitions: true }));
after(() => h.teardown());

async function talk(f) {
  const npc = h.spawn(f, VIBIA, TILE);
  return h.converse(f, () => h.talk(f, npc));
}

test("after The Final Dawn Vibia talks about the remaining Emissaries", async (t) => {
  const f = h.actor(t, { at: PLAYER, stage: STAGE_COMPLETE });
  const lines = await talk(f);
  assert.ok(lines.some((line) => line.includes(AFTER_LINE)), JSON.stringify(lines));
});

test("control: at the safehouse stage she does not use the after line", async (t) => {
  const f = h.actor(t, { at: PLAYER, stage: STAGE_SAFEHOUSE });
  const lines = await talk(f);
  assert.ok(!lines.some((line) => line.includes(AFTER_LINE)), JSON.stringify(lines));
});
