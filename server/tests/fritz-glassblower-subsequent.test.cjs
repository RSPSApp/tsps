// Run after `yarn build`: node --test tests/fritz-glassblower-subsequent.test.cjs
// Fritz the Glassblower (2053 at (2831, 3350, 0)): after discussing
// glassmaking with him once, his next Talk-to plays the subsequent dialogue
// ("have you come to sell me some molten glass?") instead of repeating the
// introduction. Wiki evidence (Transcript:Fritz the Glassblower); no
// recording checked. Real dispatch, cache and map; no client ran.
const assert = require("node:assert/strict");
const { after, before, test } = require("node:test");
const h = require("./quest-capture-harness.cjs");
h.key = "one_small_favour";

const FRITZ = 2053;
const TILE = [2831, 3350, 0], PLAYER = [2831, 3349, 0];
const AFTER_LINE = "have you come to sell me some molten glass?";
before(() => h.setup([[2831, 3350]], { definitions: true }));
after(() => h.teardown());

test("a second talk to Fritz uses the subsequent dialogue", async (t) => {
  const f = h.actor(t, { at: PLAYER, stage: 0 });
  const npc = h.spawn(f, FRITZ, TILE);
  await h.converse(f, () => h.talk(f, npc), ["Yes please. I'd be fascinated to hear what you do."]);
  const lines = await h.converse(f, () => h.talk(f, npc));
  assert.ok(lines.some((line) => line.includes(AFTER_LINE)), JSON.stringify(lines));
});
