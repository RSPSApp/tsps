// Run after `yarn build`: node --test tests/red-reef-elder-katt-postquest.test.cjs
// The Red Reef: after completing the quest, Elder Katt (14846 at (3196, 2466, 0)) lets the
// player into the Sacred Grove from her own page's after-quest talk instead of the
// before-quest refusal. Before starting she still refuses entry (control). Real dispatch,
// cache and map; no client ran.
const assert = require("node:assert/strict");
const { after, before, test } = require("node:test");
const h = require("./quest-capture-harness.cjs");
h.key = "the_red_reef";

const ELDER_KATT = 14846;
const NPC_TILE = [3196, 2466, 0], PLAYER_TILE = [3195, 2466, 0];
before(() => h.setup([[3195, 2466]], { definitions: true }));
after(() => h.teardown());

test("after The Red Reef Elder Katt lets the player into the Sacred Grove", async (t) => {
  const f = h.actor(t, { at: PLAYER_TILE, stage: h.quest().completionValue });
  const npc = h.spawn(f, ELDER_KATT, NPC_TILE);
  assert.equal(npc.getContentId?.(f.player) ?? npc.getId?.(), ELDER_KATT);
  const lines = await h.converse(f, () => h.talk(f, npc));
  assert.ok(lines.some((line) => line.includes("You may enter the Sacred Grove and cut wood from the camphor trees any time you wish.")), JSON.stringify(lines));
  assert.ok(lines.some((line) => line.includes("Thank you.")), JSON.stringify(lines));
  assert.ok(!lines.some((line) => line.includes("can't allow you to enter")), JSON.stringify(lines));
});

test("control: before The Red Reef Elder Katt refuses entry", async (t) => {
  const f = h.actor(t, { at: PLAYER_TILE, stage: 0 });
  const npc = h.spawn(f, ELDER_KATT, NPC_TILE);
  const lines = await h.converse(f, () => h.talk(f, npc));
  assert.ok(lines.some((line) => line.includes("can't allow you to enter")), JSON.stringify(lines));
  assert.ok(!lines.some((line) => line.includes("cut wood from the camphor trees any time")), JSON.stringify(lines));
});
