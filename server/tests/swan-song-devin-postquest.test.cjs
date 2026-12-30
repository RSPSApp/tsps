// Run after `yarn build`: node --test tests/swan-song-devin-postquest.test.cjs
// Swan Song: after the quest, Devin Mendelberg (4294 at (2313, 3686, 0))
// plays his after-swan-song talk about the Colony now the trolls have gone
// instead of his standard dialogue. Control: at the queen-dead stage he
// does not use the after line. Wiki evidence (Transcript:Devin Mendelberg);
// no recording checked. Real dispatch, cache and map; no client ran.
const assert = require("node:assert/strict");
const { after, before, test } = require("node:test");
const h = require("./quest-capture-harness.cjs");
h.key = "swan_song";

const DEVIN = 4294, STAGE_QUEEN_DEAD = 150, STAGE_COMPLETE = 190;
const TILE = [2313, 3686, 0], PLAYER = [2313, 3685, 0];
const AFTER_LINE = "now the trolls have all gone away";
before(() => h.setup([[2313, 3686]], { definitions: true }));
after(() => h.teardown());

async function talk(f) {
  const npc = h.spawn(f, DEVIN, TILE);
  return h.converse(f, () => h.talk(f, npc), ["How are things going for the Colony?"]);
}

test("after Swan Song Devin talks of the Colony without trolls", async (t) => {
  const f = h.actor(t, { at: PLAYER, stage: STAGE_COMPLETE });
  const lines = await talk(f);
  assert.ok(lines.some((line) => line.includes(AFTER_LINE)), JSON.stringify(lines));
});

test("control: at the queen-dead stage he does not use the after line", async (t) => {
  const f = h.actor(t, { at: PLAYER, stage: STAGE_QUEEN_DEAD });
  const lines = await talk(f);
  assert.ok(!lines.some((line) => line.includes(AFTER_LINE)), JSON.stringify(lines));
});
