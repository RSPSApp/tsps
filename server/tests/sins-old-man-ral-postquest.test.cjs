// Run after `yarn build`: node --test tests/sins-old-man-ral-postquest.test.cjs
// Sins of the Father: after completing the quest, Old Man Ral (3772 at (3602, 3209, 0),
// multinpc form 15774) plays his own page's after-Sins talk instead of the trapdoor
// "I didn't say you could go down there!" line the generic fallback played at every
// post-Darkness stage. Before the quest he still gives the trapdoor line (control).
// Real dispatch, cache and map; no client ran.
const assert = require("node:assert/strict");
const { after, before, test } = require("node:test");
const h = require("./quest-capture-harness.cjs");
h.key = "sins_of_the_father";

const RAL_SPAWNS = [3772, 15774];
const NPC_TILE = [3602, 3209, 0], PLAYER_TILE = [3601, 3209, 0];
before(() => h.setup([[3601, 3209]], { definitions: true }));
after(() => h.teardown());

async function talk(t, stage, picks = []) {
  const f = h.actor(t, { at: PLAYER_TILE, stage });
  const npc = h.spawn(f, 3772, NPC_TILE);
  const form = npc.getContentId?.(f.player) ?? npc.getId?.();
  assert.ok(RAL_SPAWNS.includes(form), `resolved form ${form}`);
  return h.converse(f, () => h.talk(f, npc), picks);
}

test("after Sins of the Father Ral gives the after-Sins talk", async (t) => {
  const lines = await talk(t, h.quest().completionValue, ["Do you know about the Myreque?"]);
  assert.ok(lines.some((line) => line.includes("Hello again!")), JSON.stringify(lines));
  assert.ok(lines.some((line) => line.includes("Dead! That's what I know about the Myreque.")), JSON.stringify(lines));
  assert.ok(!lines.some((line) => line.includes("go down there")), JSON.stringify(lines));
});

test("control: before Sins of the Father Ral guards the trapdoor", async (t) => {
  const lines = await talk(t, 0);
  assert.ok(lines.some((line) => line.includes("I didn't say you could go down there!")), JSON.stringify(lines));
});
