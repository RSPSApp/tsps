// Run after `yarn build`: node --test tests/final-dawn-emissary-postquest.test.cjs
// The Final Dawn: after the quest, the Emissaries in Civitas illa Fortis
// (13732 at (1658, 3220, 0)) play their after-completing-the-final-dawn
// talks about the Augur instead of the standard dialogue. Control: at the
// safehouse stage they do not use the after lines. Wiki evidence
// (Transcript:Emissary Acolyte); no recording checked. Real dispatch, cache
// and map; no client ran.
const assert = require("node:assert/strict");
const { after, before, test } = require("node:test");
const h = require("./quest-capture-harness.cjs");
h.key = "the_final_dawn";

const EMISSARY = 13732, STAGE_SAFEHOUSE = 11, STAGE_COMPLETE = 68;
const TILE = [1658, 3220, 0], PLAYER = [1658, 3219, 0];
const AFTER_LINES = ["Augur may be gone", "Ennius and Furia weren't actually", "can't believe the Augur is gon", "Another group left earlier"];
before(() => h.setup([[1658, 3220]], { definitions: true }));
after(() => h.teardown());

async function talk(f) {
  const npc = h.spawn(f, EMISSARY, TILE);
  return h.converse(f, () => h.talk(f, npc));
}

test("after The Final Dawn an Emissary Acolyte speaks of the Augur", async (t) => {
  const f = h.actor(t, { at: PLAYER, stage: STAGE_COMPLETE });
  const lines = await talk(f);
  assert.ok(lines.some((line) => AFTER_LINES.some((fragment) => line.includes(fragment))), JSON.stringify(lines));
});

test("control: at the safehouse stage he does not use the after lines", async (t) => {
  const f = h.actor(t, { at: PLAYER, stage: STAGE_SAFEHOUSE });
  const lines = await talk(f);
  assert.ok(!lines.some((line) => AFTER_LINES.some((fragment) => line.includes(fragment))), JSON.stringify(lines));
});
