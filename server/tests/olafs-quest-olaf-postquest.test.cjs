// Run after `yarn build`: node --test tests/olafs-quest-olaf-postquest.test.cjs
// Olaf's Quest: after completing the quest, Olaf Hradson (4488 at (2724, 3729, 0)) plays
// his own page's after-quest talk (the totem-pole graveyard thanks) instead of the
// after-getting-the-map mid-quest lines. Before starting, with The Fremennik Trials
// complete, he still gives the identify-yourself start (control). Real dispatch, cache
// and map; no client ran.
const assert = require("node:assert/strict");
const { after, before, test } = require("node:test");
const h = require("./quest-capture-harness.cjs");
h.key = "olafs_quest";

const OLAF = 4488;
const NPC_TILE = [2724, 3729, 0], PLAYER_TILE = [2724, 3730, 0];
before(() => h.setup([[2724, 3730]], { definitions: true }));
after(() => h.teardown());

test("after Olaf's Quest Olaf thanks the player from his own page", async (t) => {
  const f = h.actor(t, { at: PLAYER_TILE, stage: h.quest().completionValue });
  const npc = h.spawn(f, OLAF, NPC_TILE);
  assert.equal(npc.getContentId?.(f.player) ?? npc.getId?.(), OLAF);
  const lines = await h.converse(f, () => h.talk(f, npc));
  assert.ok(lines.some((line) => line.includes("Thank you for everything you've done to help me and my family.")), JSON.stringify(lines));
  assert.ok(lines.some((line) => line.includes("Honesty is the best policy.")), JSON.stringify(lines));
  assert.ok(!lines.some((line) => line.includes("I'm trying to carve and you're standing in my light")), JSON.stringify(lines));
});

test("control: before Olaf's Quest he still demands identification", async (t) => {
  const f = h.actor(t, { at: PLAYER_TILE, stage: 0, done: ["fremennik_trials"] });
  const npc = h.spawn(f, OLAF, NPC_TILE);
  const lines = await h.converse(f, () => h.talk(f, npc));
  assert.ok(lines.some((line) => line.includes("Who is that? Identify yourself!")), JSON.stringify(lines));
  assert.ok(!lines.some((line) => line.includes("Thank you for everything you've done")), JSON.stringify(lines));
});
