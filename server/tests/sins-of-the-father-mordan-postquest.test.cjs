// Run after `yarn build`: node --test tests/sins-of-the-father-mordan-postquest.test.cjs
// Sins of the Father: once Sins and The Blood Moon Rises are both complete, Mordan Nikazsi
// (9589 at (3662, 3347, 0)) talks from his after-completion page (Transcript:Mordan Nikazsi,
// "after-completion-of-the-blood-moon-rises") instead of the when-not-disguised slave-pens
// line. With only Sins complete he still gives that line (control). Real dispatch, cache
// and map; no client ran.
const assert = require("node:assert/strict");
const { after, before, test } = require("node:test");
const h = require("./quest-capture-harness.cjs");
h.key = "sins_of_the_father";

const MORDAN = 9589;
const PRISON_TILE = [3662, 3347, 0], PLAYER_TILE = [3662, 3348, 0];
before(() => h.setup([[3662, 3348]], { definitions: true }));
after(() => h.teardown());

async function talk(t, attributes = {}) {
  const f = h.actor(t, { at: PLAYER_TILE, stage: h.quest().completionValue, attributes });
  const npc = h.spawn(f, MORDAN, PRISON_TILE);
  assert.equal(npc.getContentId?.(f.player) ?? npc.getId?.(), MORDAN);
  return h.converse(f, () => h.talk(f, npc));
}

test("after Blood Moon Rises Mordan offers a leg instead of the slave-pens line", async (t) => {
  const lines = await talk(t, { "quest.the_blood_moon_rises.stage": 110 });
  assert.ok(lines.some((line) => line.includes("Fancy a leg?")), JSON.stringify(lines));
  assert.ok(!lines.some((line) => line.includes("Get back to the slave pens")), JSON.stringify(lines));
});

test("control: with only Sins complete Mordan still gives the slave-pens line", async (t) => {
  const lines = await talk(t);
  assert.ok(lines.some((line) => line.includes("Get back to the slave pens before I call the guards!")), JSON.stringify(lines));
});
