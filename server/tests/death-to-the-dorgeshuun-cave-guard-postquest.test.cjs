// Run after `yarn build`: node --test tests/death-to-the-dorgeshuun-cave-guard-postquest.test.cjs
// Death to the Dorgeshuun: after the quest, the cave goblin guards (5334 at (3318, 9602, 0))
// greet the player kindly (Transcript:Cave goblin guard,
// "after-completion-of-death-to-the-dorgeshuun-standard-dialogue") instead of ordering
// surface-dwellers out of the mines. Before completion they still order the player out
// (control). Real dispatch, cache and map; no client ran.
const assert = require("node:assert/strict");
const { after, before, test } = require("node:test");
const h = require("./quest-capture-harness.cjs");
h.key = "death_to_the_dorgeshuun";

const GUARD = 5334, STAGE_COMPLETE = 14;
const MINE_TILE = [3318, 9602, 0], PLAYER_TILE = [3318, 9603, 0];
before(() => h.setup([[3318, 9603]], { definitions: true }));
after(() => h.teardown());

async function talk(t, stage) {
  const f = h.actor(t, { at: PLAYER_TILE, stage });
  const npc = h.spawn(f, GUARD, MINE_TILE);
  assert.equal(npc.getContentId?.(f.player) ?? npc.getId?.(), GUARD);
  return h.converse(f, () => h.talk(f, npc));
}

test("post-quest cave goblin guard greets the player kindly", async (t) => {
  const lines = await talk(t, STAGE_COMPLETE);
  // The after-completion variant is a random of three greetings.
  const POST = ["Have a nice day!", "I'm keeping an eye on you, surface-dweller.", "You will never find your way into the city of Dorgesh-Kaan!"];
  assert.ok(lines.some((line) => POST.some((text) => line.includes(text))), JSON.stringify(lines));
  assert.ok(!lines.some((line) => line.includes("You should leave the mines now!")), JSON.stringify(lines));
});

test("control: before completion the guard still orders the surface-dweller out", async (t) => {
  const lines = await talk(t, 0);
  assert.ok(lines.some((line) => line.includes("You should leave the mines now!")), JSON.stringify(lines));
});
