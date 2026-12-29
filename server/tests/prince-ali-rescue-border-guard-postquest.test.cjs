// Run after `yarn build`: node --test tests/prince-ali-rescue-border-guard-postquest.test.cjs
// Prince Ali Rescue: from the rescue on, the Al Kharid Border Guard (4287 at his gate tile
// (3267, 3226, 0)) waves the player through for free on Talk-to as well as at the gate
// (Transcript:Border Guard, "after-completing-prince-ali-rescue-quest") instead of demanding
// the 10-coin toll. Before the rescue he still demands the toll (control).
// Real dispatch, cache and map; no client ran.
const assert = require("node:assert/strict");
const { after, before, test } = require("node:test");
const h = require("./quest-capture-harness.cjs");
h.key = "prince_ali_rescue";

const GUARD = 4287, STAGE_RESCUED = 100, STAGE_COMPLETE = 110;
const GATE_TILE = [3267, 3226, 0], PLAYER_TILE = [3267, 3227, 0];
before(() => h.setup([[3267, 3227]], { definitions: true }));
after(() => h.teardown());

async function talk(t, stage) {
  const f = h.actor(t, { at: PLAYER_TILE, stage });
  const npc = h.spawn(f, GUARD, GATE_TILE);
  assert.equal(npc.getContentId?.(f.player) ?? npc.getId?.(), GUARD);
  return h.converse(f, () => h.talk(f, npc));
}

test("after the rescue the Border Guard waves the player through for free", async (t) => {
  const f = h.actor(t, { at: PLAYER_TILE, stage: STAGE_COMPLETE });
  f.player.getInventory().add(new h.core.Item(995, 50));
  const npc = h.spawn(f, GUARD, GATE_TILE);
  assert.equal(npc.getContentId?.(f.player) ?? npc.getId?.(), GUARD);
  const lines = await h.converse(f, () => h.talk(f, npc));
  // Captured wording (rsprox 1318 rev 223, t1924), not the dump's: "You may pass for
  // free! You are a friend of Al Kharid."
  assert.ok(lines.some((line) => line.includes("You may pass for free! You are a friend of Al Kharid.")), JSON.stringify(lines));
  assert.ok(!lines.some((line) => line.includes("You must pay a toll of 10 gold coins")), JSON.stringify(lines));
  for (let i = 0; i < 6; i++) h.tick(f);
  assert.ok(f.player.getLocation().getX() > PLAYER_TILE[0], `far side of the gate: ${f.player.getLocation().getX()},${f.player.getLocation().getY()}`);
  assert.equal(f.player.getInventory().getAmount(995), 50, "no toll charged");
});

test("control: before the rescue the Border Guard still demands the toll", async (t) => {
  const lines = await talk(t, 0);
  assert.ok(lines.some((line) => line.includes("You must pay a toll of 10 gold coins to pass.")), JSON.stringify(lines));
});
