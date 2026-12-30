// Run after `yarn build`: node --test tests/plague-city-wall-mourner-postquest.test.cjs
// Plague City: after the quest, a mourner at the Ardougne wall (visible form 8970 of the
// 9232 spawn at (2559, 3304, 0))
// warns the player off sight-seeing (Mourner (Plague City) page,
// "standard-dialogue-at-the-ardougne-wall-after-completion-of-plague-city").
// Control: before completion he does not use that line. Wiki evidence; no recording
// checked. Real dispatch, cache and map; no client ran.
const assert = require("node:assert/strict");
const { after, before, test } = require("node:test");
const h = require("./quest-capture-harness.cjs");
h.key = "plague_city";

const MOURNER = 8970, STAGE_COMPLETE = 29;
const TILE = [2559, 3304, 0], PLAYER = [2559, 3305, 0];
before(() => h.setup([[2559, 3305]], { definitions: true }));
after(() => h.teardown());

async function talk(f) {
  const npc = h.spawn(f, MOURNER, TILE);
  assert.equal(npc.getId(), MOURNER);
  return h.converse(f, () => h.talk(f, npc));
}

test("after the quest the wall mourner warns off sight-seeing", async (t) => {
  const f = h.actor(t, { at: PLAYER, stage: STAGE_COMPLETE });
  const lines = await talk(f);
  assert.ok(lines.some((line) => line.includes("This is no place for sight-seeing.")), JSON.stringify(lines));
});

test("control: before the quest he does not use the after-quest line", async (t) => {
  const f = h.actor(t, { at: PLAYER, stage: 0 });
  const lines = await talk(f);
  assert.ok(!lines.some((line) => line.includes("This is no place for sight-seeing.")), JSON.stringify(lines));
});
