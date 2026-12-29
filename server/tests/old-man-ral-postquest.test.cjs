// Run after `yarn build`: node --test tests/old-man-ral-postquest.test.cjs
// Old Man Ral (3772 at (3602, 3209, 0)): after A Taste of Hope he plays his after-Taste
// talk instead of the trapdoor "I didn't say you could go down there!" line the generic
// fallback played at every later stage. Before the quest he still gives the trapdoor
// line (control). Real dispatch,
// cache and map; no client ran.
const assert = require("node:assert/strict");
const { after, before, test } = require("node:test");
const h = require("./quest-capture-harness.cjs");

const RAL_SPAWNS = [3772, 15774];
const NPC_TILE = [3602, 3209, 0], PLAYER_TILE = [3601, 3209, 0];
before(() => h.setup([[3601, 3209]], { definitions: true }));
after(() => h.teardown());

async function talk(t, key, stage, picks = []) {
  h.key = key;
  const f = h.actor(t, { at: PLAYER_TILE, stage });
  const npc = h.spawn(f, 3772, NPC_TILE);
  const form = npc.getContentId?.(f.player) ?? npc.getId?.();
  assert.ok(RAL_SPAWNS.includes(form), `resolved form ${form}`);
  return h.converse(f, () => h.talk(f, npc), picks);
}

test("after A Taste of Hope Ral gives the after-Taste talk", async (t) => {
  h.key = "taste_of_hope";
  const lines = await talk(t, "taste_of_hope", h.quest().completionValue, ["Do you know about the Myreque?"]);
  assert.ok(lines.some((line) => line.includes("Hello again!")), JSON.stringify(lines));
  assert.ok(lines.some((line) => line.includes("Stupid Myreque...")), JSON.stringify(lines));
  assert.ok(!lines.some((line) => line.includes("go down there")), JSON.stringify(lines));
});

test("control: before A Taste of Hope Ral guards the trapdoor", async (t) => {
  const lines = await talk(t, "taste_of_hope", 0);
  assert.ok(lines.some((line) => line.includes("I didn't say you could go down there!")), JSON.stringify(lines));
});
