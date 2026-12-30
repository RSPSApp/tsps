// Run after `yarn build`: node --test tests/plague-city-wall-mourner-postquest.test.cjs
// Plague City: after the quest, the wall mourner (parent spawn 5310 at (2560, 3288, 0),
// resolving to 8972) warns the player off sight-seeing (Mourner (Plague City) page,
// "standard-dialogue-at-the-ardougne-wall-after-completion-of-plague-city").
// Control: before completion he gives the outfit/fancy-dress talk instead.
// Wiki evidence (Transcript:Mourner (Plague City)); no recording checked.
// Real dispatch, cache and map; no client ran.
const assert = require("node:assert/strict");
const { after, before, test } = require("node:test");
const h = require("./quest-capture-harness.cjs");
h.key = "plague_city";

const MOURNER_PARENT = 5310, STAGE_COMPLETE = 29;
const TILE = [2560, 3288, 0], PLAYER = [2560, 3289, 0];
before(() => h.setup([[2560, 3289]], { definitions: true }));
after(() => h.teardown());

async function talk(f) {
  const npc = h.spawn(f, MOURNER_PARENT, TILE);
  assert.equal(npc.getId(), MOURNER_PARENT);
  return h.converse(f, () => h.talk(f, npc));
}

test("after the quest the wall mourner warns off sight-seeing", async (t) => {
  const f = h.actor(t, { at: PLAYER, stage: STAGE_COMPLETE });
  const lines = await talk(f);
  assert.ok(lines.some((line) => line.includes("This is no place for sight-seeing.")), JSON.stringify(lines));
});

test("control: before the quest he gives the outfit talk, not the sight-seeing warning", async (t) => {
  const f = h.actor(t, { at: PLAYER, stage: 0 });
  const lines = await talk(f);
  assert.ok(lines.some((line) => line.includes("Is it fancy dress?")), JSON.stringify(lines));
  assert.ok(!lines.some((line) => line.includes("This is no place for sight-seeing.")), JSON.stringify(lines));
});
