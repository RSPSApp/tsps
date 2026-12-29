// Run after `yarn build`: node --test tests/underground-pass-klank-postquest.test.cjs
// Underground Pass: after the quest, Klank (4552 at (2323, 9804, 0)) greets the player from
// his own page's after-completing talk (Transcript:Klank,
// "standard-dialogue-after-completing-underground-pass") instead of the quest-page
// gauntlets-sale talk. Before the quest he still gives the pre-quest greeting (control).
// Real dispatch, cache and map; no client ran.
const assert = require("node:assert/strict");
const { after, before, test } = require("node:test");
const h = require("./quest-capture-harness.cjs");
h.key = "underground_pass";

const KLANK = 4552;
const LAIR_TILE = [2323, 9804, 0], PLAYER_TILE = [2323, 9805, 0];
before(() => h.setup([[2323, 9805]], { definitions: true }));
after(() => h.teardown());

async function talk(t, stage) {
  const f = h.actor(t, { at: PLAYER_TILE, stage });
  const npc = h.spawn(f, KLANK, LAIR_TILE);
  assert.equal(npc.getContentId?.(f.player) ?? npc.getId?.(), KLANK);
  return h.converse(f, () => h.talk(f, npc));
}

test("post-quest Klank greets the player from his own page", async (t) => {
  const lines = await talk(t, h.quest().completionValue);
  assert.ok(lines.some((line) => line.includes("Hello again adventurer, so you're still around?")), JSON.stringify(lines));
  assert.ok(!lines.some((line) => line.includes("Hello my good man.")), JSON.stringify(lines));
});

test("control: mid-quest Klank still gives the gauntlets-sale greeting", async (t) => {
  const lines = await talk(t, 6); // STAGE.LAIR, before completion
  assert.ok(lines.some((line) => line.includes("Hello my good man.")), JSON.stringify(lines));
});
