// Run after `yarn build`: node --test tests/jungle-potion-fanellaman-postquest.test.cjs
// Jungle Potion: after the quest, Fanellaman (real spawn tbwcu_fanellaman_multinpc 6558 at
// (2759, 3096, 0), resolving to 6426) thanks the player with his after-completing first talk
// (Transcript:Fanellaman, "first-dialogue-after-completing-jungle-potion") instead of the
// standard menu talk. Before completion he still opens with the standard menu (control).
// Real dispatch, cache and map; no client ran.
const assert = require("node:assert/strict");
const { after, before, test } = require("node:test");
const h = require("./quest-capture-harness.cjs");
h.key = "jungle_potion";

const SPAWN = 6558, FANELLAMAN = 6426, STAGE_COMPLETE = 12;
const ISLAND_TILE = [2759, 3096, 0], PLAYER_TILE = [2759, 3097, 0];
before(() => h.setup([[2759, 3097]], { definitions: true }));
after(() => h.teardown());

async function talk(t, stage, { resolved } = {}) {
  const f = h.actor(t, { at: PLAYER_TILE, stage });
  // Pre-quest the multinpc parent does not resolve in the harness, so the control
  // spawns the resolved form directly; post-quest the real spawn resolves to it.
  const npc = h.spawn(f, resolved ? SPAWN : FANELLAMAN, ISLAND_TILE);
  const form = npc.getContentId?.(f.player) ?? npc.getId?.();
  if (resolved) assert.equal(form, FANELLAMAN);
  const acts = h.core.NpcDefinition?.forId?.(form)?.getActions?.();
  const click = (acts?.indexOf("Talk-to") ?? 0) + 1;
  return h.converse(f, () => h.talk(f, npc, click));
}

test("post-quest Fanellaman thanks the player for helping Trufitus", async (t) => {
  const lines = await talk(t, STAGE_COMPLETE, { resolved: true });
  assert.ok(lines.some((line) => line.includes("thanks for helping out Trufitus commune with the gods")), JSON.stringify(lines));
});

test("control: before completion Fanellaman opens with the standard menu", async (t) => {
  const lines = await talk(t, 0);
  assert.ok(lines.some((line) => line.includes("What do you do here?")), JSON.stringify(lines));
  assert.ok(!lines.some((line) => line.includes("thanks for helping out Trufitus")), JSON.stringify(lines));
});
