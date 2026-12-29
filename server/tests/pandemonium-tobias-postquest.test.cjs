// Run after `yarn build`: node --test tests/pandemonium-tobias-postquest.test.cjs
// Pandemonium: after the quest, Captain Tobias plays his post-quest ferry talk
// (Transcript:Captain Tobias, "standard-dialogue-after-completing-pandemonium") instead of
// the pre-quest trip offer. Before completion he still makes the pre-quest offer (control).
// The real spawn is captain_tobias (3644) at (3028, 3216, 0) on the Port Sarim dock,
// resolving to a Tobias form (14978/14979); the test spawns that id at that tile and
// checks the resolved form. Real dispatch, cache and map; no client ran.
const assert = require("node:assert/strict");
const { after, before, test } = require("node:test");
const h = require("./quest-capture-harness.cjs");
h.key = "pandemonium";

const SPAWN = 3644, TOBIAS_FORMS = [14978, 14979], STAGE_COMPLETE = 50;
const DOCK_TILE = [3028, 3216, 0], PLAYER_TILE = [3028, 3217, 0];
before(() => h.setup([[3028, 3217]], { definitions: true }));
after(() => h.teardown());

async function talk(t, stage) {
  const f = h.actor(t, { at: PLAYER_TILE, stage });
  const npc = h.spawn(f, SPAWN, DOCK_TILE);
  const form = npc.getContentId?.(f.player) ?? npc.getId?.();
  assert.ok(TOBIAS_FORMS.includes(form), `resolved form ${form}`);
  const acts = h.core.NpcDefinition?.forId?.(form)?.getActions?.();
  const click = (acts?.indexOf("Talk-to") ?? 0) + 1;
  return h.converse(f, () => h.talk(f, npc, click));
}

test("post-quest Tobias gives the post-quest ferry talk", async (t) => {
  const lines = await talk(t, STAGE_COMPLETE);
  assert.ok(lines.some((line) => line.includes("Do you want to travel somewhere?")), JSON.stringify(lines));
  assert.ok(!lines.some((line) => line.includes("go on a trip to Karamja? We can take you to Musa Point for only 30 coins")), JSON.stringify(lines));
});

test("post-quest Tobias quotes the gloves price to a player wearing Karamja gloves", async (t) => {
  const f = h.actor(t, { at: PLAYER_TILE, stage: STAGE_COMPLETE });
  f.player.getEquipment().setItem(h.core.Equipment.HANDS_SLOT, new h.core.Item(13103, 1)); // Karamja gloves 4
  const npc = h.spawn(f, SPAWN, DOCK_TILE);
  const acts = h.core.NpcDefinition?.forId?.(npc.getContentId?.(f.player) ?? SPAWN)?.getActions?.();
  const click = (acts?.indexOf("Talk-to") ?? 0) + 1;
  const lines = await h.converse(f, () => h.talk(f, npc, click));
  assert.ok(lines.some((line) => line.includes("for 15 coins")), JSON.stringify(lines));
});

async function bookWithGloves(t, destination) {
  const f = h.actor(t, { at: PLAYER_TILE, stage: STAGE_COMPLETE });
  f.player.getEquipment().setItem(h.core.Equipment.HANDS_SLOT, new h.core.Item(13103, 1)); // Karamja gloves 4
  f.player.getInventory().add(new h.core.Item(995, 100)); // 100 coins
  const npc = h.spawn(f, SPAWN, DOCK_TILE);
  const acts = h.core.NpcDefinition?.forId?.(npc.getContentId?.(f.player) ?? SPAWN)?.getActions?.();
  const click = (acts?.indexOf("Talk-to") ?? 0) + 1;
  await h.converse(f, () => h.talk(f, npc, click), ["Yes please.", destination]);
  return f.player.getInventory().getAmount(995);
}

test("booking to the Pandemonium in gloves charges the quoted 30, not the Musa 15", async (t) => {
  assert.equal(await bookWithGloves(t, "I'd like to go to the Pandemonium."), 70);
});

test("booking to Musa Point in gloves charges the quoted 15", async (t) => {
  assert.equal(await bookWithGloves(t, "I'd like to go to Musa Point."), 85);
});

test("control: before the quest Tobias still makes the pre-quest trip offer", async (t) => {
  const lines = await talk(t, 0);
  assert.ok(lines.some((line) => line.includes("go on a trip to Karamja?")), JSON.stringify(lines));
});
