// Run after `yarn build`: node --test tests/recipe-for-disaster-aris-postquest.test.cjs
// Recipe for Disaster: after the quest, Aris in Varrock (4848 at
// (3211, 3225, 0)) plays her "after-recipe-for-disater" talk about the
// culinaromancer instead of her standard dialogue. Control: before the
// quest she does not use the after line. Wiki evidence (Transcript:Aris);
// no recording checked. Real dispatch, cache and map; no client ran.
const assert = require("node:assert/strict");
const { after, before, test } = require("node:test");
const h = require("./quest-capture-harness.cjs");
h.key = "recipe_for_disaster";

const ARIS = 11868, STAGE_COMPLETE = 5; // NpcIdentifiers.ARIS, the revealed form of the 4848 spawn
const TILE = [3211, 3225, 0], PLAYER = [3211, 3224, 0];
const AFTER_LINE = "time travel culinaromancer thing";
before(() => h.setup([[3211, 3225]], { definitions: true }));
after(() => h.teardown());

async function talk(f) {
  const npc = h.spawn(f, ARIS, TILE);
  return h.converse(f, () => h.talk(f, npc));
}

test("after Recipe for Disaster Aris talks about the culinaromancer", async (t) => {
  const f = h.actor(t, { at: PLAYER, stage: STAGE_COMPLETE, done: ["lost_city", "nature_spirit", "demon_slayer"], attributes: { "demon-slayer:lamps-used": 2 } });
  const lines = await talk(f);
  assert.ok(lines.some((line) => line.includes(AFTER_LINE)), JSON.stringify(lines));
});

test("with Demon Slayer lamps outstanding she gives the lamp dialogue instead", async (t) => {
  const f = h.actor(t, { at: PLAYER, stage: STAGE_COMPLETE, done: ["lost_city", "nature_spirit", "demon_slayer"] });
  const lines = await talk(f);
  assert.ok(!lines.some((line) => line.includes(AFTER_LINE)), JSON.stringify(lines));
});

test("control: before the quest she does not use the after line", async (t) => {
  const f = h.actor(t, { at: PLAYER, stage: 0 });
  const lines = await talk(f);
  assert.ok(!lines.some((line) => line.includes(AFTER_LINE)), JSON.stringify(lines));
});
