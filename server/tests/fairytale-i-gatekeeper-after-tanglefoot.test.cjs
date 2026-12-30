// Run after `yarn build`: node --test tests/fairytale-i-gatekeeper-after-tanglefoot.test.cjs
// Fairytale I: after Tanglefoot is defeated but before the quest completes
// (stage 80), the grove Gatekeeper (5855 at (2401, 4378, 0)) warns about the
// baby Tanglefootii instead of his after-the-quest market talk. Control: at
// completion he uses the after-fairytale-i line. Wiki evidence
// (Transcript:Gatekeeper); no recording checked. Real dispatch, cache and
// map; no client ran.
const assert = require("node:assert/strict");
const { after, before, test } = require("node:test");
const h = require("./quest-capture-harness.cjs");
h.key = "fairytale_i_growing_pains";

const GATEKEEPER = 5855, STAGE_TANGLEFOOT_DEFEATED = 80, STAGE_COMPLETE = 90;
const TILE = [2401, 4378, 0], PLAYER = [2401, 4377, 0];
const AFTER_LINE = "baby Tanglefootii";
const COMPLETE_LINE = "did you just come from the market gates?";
before(() => h.setup([[2401, 4378]], { definitions: true }));
after(() => h.teardown());

async function talk(f) {
  const npc = h.spawn(f, GATEKEEPER, TILE);
  return h.converse(f, () => h.talk(f, npc));
}

test("after Tanglefoot is defeated the Gatekeeper warns of baby Tanglefootii", async (t) => {
  const f = h.actor(t, { at: PLAYER, stage: STAGE_TANGLEFOOT_DEFEATED });
  const lines = await talk(f);
  assert.ok(lines.some((line) => line.includes(AFTER_LINE)), JSON.stringify(lines));
});

test("control: at completion he uses the after-fairytale-i line instead", async (t) => {
  const f = h.actor(t, { at: PLAYER, stage: STAGE_COMPLETE });
  const lines = await talk(f);
  assert.ok(lines.some((line) => line.includes(COMPLETE_LINE)), JSON.stringify(lines));
  assert.ok(!lines.some((line) => line.includes(AFTER_LINE)), JSON.stringify(lines));
});
