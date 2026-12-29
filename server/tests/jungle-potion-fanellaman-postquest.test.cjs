// Run after `yarn build`: node --test tests/jungle-potion-fanellaman-postquest.test.cjs
// Jungle Potion: Fanellaman's real spawn is the multinpc parent 6558 at (2759, 3096, 0).
// It stays unresolved before completion (stages 0 and 11) and resolves to 6426 at stage 12,
// where his first post-quest talk thanks the player for helping Trufitus
// (Transcript:Fanellaman, "first-dialogue-after-completing-jungle-potion"); later visits use
// the standard menu. A due trading-sticks claim (Tai Bwo Wannai Cleanup) pre-empts the talk
// without consuming the greeting. The direct-form (6426) spawn is kept only as a selector
// control for the pre-quest standard menu. Real dispatch, cache and map; no client ran.
const assert = require("node:assert/strict");
const { after, before, test } = require("node:test");
const h = require("./quest-capture-harness.cjs");
h.key = "jungle_potion";

const SPAWN = 6558, FANELLAMAN = 6426, STAGE_COMPLETE = 12;
const ISLAND_TILE = [2759, 3096, 0], PLAYER_TILE = [2759, 3097, 0];
before(() => h.setup([[2759, 3097]], { definitions: true }));
after(() => h.teardown());

function actorWith(t, stage, attributes = {}) {
  const f = h.actor(t, { at: PLAYER_TILE, stage, attributes });
  const npc = h.spawn(f, SPAWN, ISLAND_TILE);
  const form = npc.getContentId?.(f.player) ?? npc.getId?.();
  const acts = h.core.NpcDefinition?.forId?.(form)?.getActions?.();
  const click = (acts?.indexOf("Talk-to") ?? 0) + 1;
  return { f, npc, form, click };
}

async function finishTalk(f) {
  for (let i = 0; i < 10 && h.shown(f); i++) {
    if (h.shown(f).who === "menu") await h.choose(f, "Ok, thanks.");
    else await h.continueLine(f);
  }
}

test("the parent spawn resolves to 6426 only at completion", async (t) => {
  assert.equal(actorWith(t, 0).form, SPAWN);
  assert.equal(actorWith(t, 11).form, SPAWN);
  assert.equal(actorWith(t, STAGE_COMPLETE).form, FANELLAMAN);
});

test("first post-quest talk thanks the player; the second uses the standard menu", async (t) => {
  const { f, npc, click } = actorWith(t, STAGE_COMPLETE);
  const first = await h.converse(f, () => h.talk(f, npc, click));
  assert.ok(first.some((line) => line.includes("thanks for helping out Trufitus commune with the gods")), JSON.stringify(first));
  await finishTalk(f);
  const second = await h.converse(f, () => h.talk(f, npc, click));
  assert.ok(second.some((line) => line.includes("What do you do here?")), JSON.stringify(second));
  assert.ok(!second.some((line) => line.includes("thanks for helping out Trufitus")), JSON.stringify(second));
});

test("a due trading-sticks claim pre-empts the greeting without consuming it", async (t) => {
  const { f, npc, click } = actorWith(t, STAGE_COMPLETE, { "tai-bwo-wannai-cleanup:points": 1000, "tai-bwo-wannai-cleanup:progress": 5 });
  await h.converse(f, () => h.talk(f, npc, click));
  for (let i = 0; i < 4; i++) h.tick(f);
  assert.ok(f.player.getInventory().getAmount(6306) > 0, `trading sticks: ${f.player.getInventory().getAmount(6306)}`);
  const after = await h.converse(f, () => h.talk(f, npc, click));
  assert.ok(after.some((line) => line.includes("thanks for helping out Trufitus commune with the gods")), JSON.stringify(after));
});

test("selector control: the resolved form at stage 0 opens with the standard menu", async (t) => {
  const f = h.actor(t, { at: PLAYER_TILE, stage: 0 });
  const npc = h.spawn(f, FANELLAMAN, ISLAND_TILE);
  const lines = await h.converse(f, () => h.talk(f, npc));
  assert.ok(lines.some((line) => line.includes("What do you do here?")), JSON.stringify(lines));
  assert.ok(!lines.some((line) => line.includes("thanks for helping out Trufitus")), JSON.stringify(lines));
});
