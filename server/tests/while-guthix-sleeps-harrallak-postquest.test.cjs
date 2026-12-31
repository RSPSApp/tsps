// Run after `yarn build`: node --test tests/while-guthix-sleeps-harrallak-postquest.test.cjs
// While Guthix Sleeps: after the quest, Harrallak Menarous (13648 at (2866, 3547, 0))
// welcomes the player to his Guild (Harrallak Menarous page,
// "after-completing-while-guthix-sleeps") instead of his standard greeting. Control: at
// stage 0 he does not use the after-quest welcome. Wiki evidence; no recording checked.
// Real dispatch, cache and map; no client ran.
const assert = require("node:assert/strict");
const { after, before, test } = require("node:test");
const h = require("./quest-capture-harness.cjs");
h.key = "while_guthix_sleeps";

const HARRALLAK = 13648, STAGE_COMPLETE = 900;
const TILE = [2866, 3547, 0], PLAYER = [2866, 3548, 0];
before(() => h.setup([[2866, 3548]], { definitions: true }));
after(() => h.teardown());

async function talk(f) {
  const npc = h.spawn(f, HARRALLAK, TILE);
  assert.equal(npc.getId(), HARRALLAK);
  return h.converse(f, () => h.talk(f, npc));
}

test("after the quest Harrallak welcomes the player to his Guild", async (t) => {
  const f = h.actor(t, { at: PLAYER, stage: STAGE_COMPLETE });
  const lines = await talk(f);
  assert.ok(lines.some((line) => line.includes("Welcome to my humble Guild")), JSON.stringify(lines));
});

test("control: before the quest he does not use the after-quest welcome", async (t) => {
  const f = h.actor(t, { at: PLAYER, stage: 0 });
  const lines = await talk(f);
  assert.ok(!lines.some((line) => line.includes("I've lost two of my dear friends")), JSON.stringify(lines));
});
