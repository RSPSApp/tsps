// Run after `yarn build`: node --test tests/while-guthix-sleeps-launderer-postquest.test.cjs
// While Guthix Sleeps: after completing the quest, the Khazard Launderer (13516 at
// (2564, 3172, 0)) plays his own page's after-quest talk ("Hello again. Do you need
// anything?") instead of the standard washing-service talk. Before starting he still
// gives the standard talk (control). Real dispatch, cache and map; no client ran.
const assert = require("node:assert/strict");
const { after, before, test } = require("node:test");
const h = require("./quest-capture-harness.cjs");
h.key = "while_guthix_sleeps";

const LAUNDERER = 13516;
const NPC_TILE = [2564, 3172, 0], PLAYER_TILE = [2564, 3173, 0];
before(() => h.setup([[2564, 3173]], { definitions: true }));
after(() => h.teardown());

test("after While Guthix Sleeps the Launderer greets the player again", async (t) => {
  const f = h.actor(t, { at: PLAYER_TILE, stage: h.quest().completionValue });
  const npc = h.spawn(f, LAUNDERER, NPC_TILE);
  assert.equal(npc.getContentId?.(f.player) ?? npc.getId?.(), LAUNDERER);
  const lines = await h.converse(f, () => h.talk(f, npc));
  assert.ok(lines.some((line) => line.includes("Hello again. Do you need anything?")), JSON.stringify(lines));
  assert.ok(lines.some((line) => line.includes("Well in that case, all the best.")), JSON.stringify(lines));
  assert.ok(!lines.some((line) => line.includes("What can I do for you?")), JSON.stringify(lines));
});

test("control: before While Guthix Sleeps he gives the standard talk", async (t) => {
  const f = h.actor(t, { at: PLAYER_TILE, stage: 0 });
  const npc = h.spawn(f, LAUNDERER, NPC_TILE);
  const lines = await h.converse(f, () => h.talk(f, npc));
  assert.ok(lines.some((line) => line.includes("Hello there. What can I do for you?")), JSON.stringify(lines));
  assert.ok(!lines.some((line) => line.includes("Do you need anything?")), JSON.stringify(lines));
});
