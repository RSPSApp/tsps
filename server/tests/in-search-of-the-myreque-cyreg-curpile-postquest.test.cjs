// Run after `yarn build`: node --test tests/in-search-of-the-myreque-cyreg-curpile-postquest.test.cjs
// In Search of the Myreque: after the quest, Cyreg Paddlehorn (5046 at (3522, 3284, 0)) and
// Curpile Fyod (parent spawn 8295 at (3508, 3440, 0), resolving to his visible form 9619)
// talk from their own pages' after-completion variants
// instead of the quest-page convincing/sale talks. Mid-quest they still use those talks
// (controls). Real dispatch, cache and map; no client ran.
const assert = require("node:assert/strict");
const { after, before, test } = require("node:test");
const h = require("./quest-capture-harness.cjs");
h.key = "in_search_of_the_myreque";

const CYREG = 5046, CURPILE_SPAWN = 8295, CURPILE = 9619;
const CYREG_TILE = [3522, 3284, 0], CYREG_PLAYER = [3522, 3285, 0];
const CURPILE_TILE = [3508, 3440, 0], CURPILE_PLAYER = [3508, 3441, 0];
before(() => h.setup([[3522, 3285], [3508, 3441]], { definitions: true }));
after(() => h.teardown());

async function talk(t, id, npcTile, playerTile, stage, resolved = id, attributes = {}) {
  const f = h.actor(t, { at: playerTile, stage, attributes });
  const npc = h.spawn(f, id, npcTile);
  assert.equal(npc.getContentId?.(f.player) ?? npc.getId?.(), resolved);
  return h.converse(f, () => h.talk(f, npc));
}

test("post-quest Cyreg talks from his after-completion variant", async (t) => {
  const lines = await talk(t, CYREG, CYREG_TILE, CYREG_PLAYER, h.quest().completionValue);
  assert.ok(lines.some((line) => line.includes("led Vanstrom straight to their hideout")), JSON.stringify(lines));
  assert.ok(!lines.some((line) => line.includes("Can I ask you some more questions?")), JSON.stringify(lines));
});

test("after Sins of the Father Cyreg gives the Sins after-completion variant", async (t) => {
  const lines = await talk(t, CYREG, CYREG_TILE, CYREG_PLAYER, h.quest().completionValue, CYREG, { "quest.sins_of_the_father.stage": 999 });
  assert.ok(lines.some((line) => line.includes("But what does it matter now? The Drakans killed the whole lot of them.")), JSON.stringify(lines));
});

test("after The Blood Moon Rises Cyreg gives the Blood Moon after-completion variant", async (t) => {
  const lines = await talk(t, CYREG, CYREG_TILE, CYREG_PLAYER, h.quest().completionValue, CYREG, { "quest.sins_of_the_father.stage": 999, "quest.the_blood_moon_rises.stage": 999 });
  assert.ok(lines.some((line) => line.includes("Oh, it's you. I was actually thinking about you recently.")), JSON.stringify(lines));
});

test("post-quest Curpile gives his after-completion line", async (t) => {
  const lines = await talk(t, CURPILE_SPAWN, CURPILE_TILE, CURPILE_PLAYER, h.quest().completionValue, CURPILE);
  assert.ok(lines.some((line) => line.includes("Leave me be. I'm guardin' this place.")), JSON.stringify(lines));
  assert.ok(!lines.some((line) => line.includes("Wat ya still doing out here?")), JSON.stringify(lines));
});

test("controls: mid-quest Cyreg and Curpile still use their quest talks", async (t) => {
  const mid = h.quest().completionValue - 1;
  const cyreg = await talk(t, CYREG, CYREG_TILE, CYREG_PLAYER, mid);
  assert.ok(cyreg.some((line) => line.includes("Can I ask you some more questions?")), JSON.stringify(cyreg));
  const curpile = await talk(t, CURPILE_SPAWN, CURPILE_TILE, CURPILE_PLAYER, mid, CURPILE);
  assert.ok(curpile.some((line) => line.includes("Wat ya still doing out here?")), JSON.stringify(curpile));
});
