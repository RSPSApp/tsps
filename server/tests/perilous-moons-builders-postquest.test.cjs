// Run after `yarn build`: node --test tests/perilous-moons-builders-postquest.test.cjs
// After Perilous Moons the builders (Ney form 12877 at (1433, 9637, 1)) play
// their after-perilous-moons talk; the first talk after The Final Dawn is the
// one-time commotion variant, then the after talk again
// (Transcript:Builder (Perilous Moons)). Real dispatch, cache and map via
// quest-capture-harness; no client ran.
const assert = require("node:assert/strict");
const { after, before, test } = require("node:test");
const h = require("./quest-capture-harness.cjs");
h.key = "perilous_moons";

const BUILDER = 12877;
const TILE = [1433, 9637, 1], PLAYER = [1433, 9636, 1];
const AFTER_LINE = "Never better, mate. Never better. This here ruin was the find of the century!";
const ONE_TIME_LINE = "There was a little commotion in here earlier";
before(() => h.setup([[1433, 9637]], { definitions: true }));
after(() => h.teardown());

async function talk(f) {
  const npc = h.spawn(f, BUILDER, TILE);
  return h.converse(f, () => h.talk(f, npc));
}

test("after Perilous Moons (no Final Dawn) the builders play the after talk", async (t) => {
  const f = h.actor(t, { at: PLAYER, done: ["perilous_moons"], stage: h.quest().completionValue });
  const lines = await talk(f);
  assert.ok(lines.some((line) => line.includes(AFTER_LINE)), JSON.stringify(lines));
  assert.ok(!lines.some((line) => line.includes(ONE_TIME_LINE)), JSON.stringify(lines));
});

test("a saved commotion marker keeps the after talk after relogin", async (t) => {
  const f = h.actor(t, {
    at: PLAYER, done: ["perilous_moons", "the_final_dawn"], stage: h.quest().completionValue,
    attributes: { "perilous-moons:builders-final-dawn-talked": true },
  });
  const lines = await talk(f);
  assert.ok(lines.some((line) => line.includes(AFTER_LINE)), JSON.stringify(lines));
  assert.ok(!lines.some((line) => line.includes(ONE_TIME_LINE)), JSON.stringify(lines));
});

test("first talk after The Final Dawn is the one-time commotion talk, then the after talk", async (t) => {
  const f = h.actor(t, { at: PLAYER, done: ["perilous_moons", "the_final_dawn"], stage: h.quest().completionValue });
  const npc = h.spawn(f, BUILDER, TILE);
  const first = await h.converse(f, () => h.talk(f, npc));
  assert.ok(first.some((line) => line.includes(ONE_TIME_LINE)), JSON.stringify(first));
  const second = await h.converse(f, () => h.talk(f, npc));
  assert.ok(second.some((line) => line.includes(AFTER_LINE)), JSON.stringify(second));
});
