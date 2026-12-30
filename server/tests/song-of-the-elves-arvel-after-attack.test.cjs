// Run after `yarn build`: node --test tests/song-of-the-elves-arvel-after-attack.test.cjs
// Song of the Elves: after the attack on Lletya (chapter 16, before
// completion), Arvel in Lletya (5299 at (2335, 3177, 0)) plays his
// during-song-of-the-elves-after-the-attack-on-lletya talk. Control: before
// the quest he does not use that line. Wiki evidence
// (Transcript:Arvel); no recording checked. Real dispatch, cache and map;
// no client ran.
const assert = require("node:assert/strict");
const { after, before, test } = require("node:test");
const h = require("./quest-capture-harness.cjs");
h.key = "song_of_the_elves";

const ARVEL = 5299;
const TILE = [2335, 3177, 0], PLAYER = [2335, 3176, 0];
const AFTER_LINE = "Well we're still alive";
before(() => h.setup([[2335, 3177]], { definitions: true }));
after(() => h.teardown());

async function talk(f) {
  const npc = h.spawn(f, ARVEL, TILE);
  return h.converse(f, () => h.talk(f, npc));
}

test("after the attack on Lletya Arvel speaks of still being alive", async (t) => {
  const f = h.actor(t, { at: PLAYER, stage: 175 }); // chapter 16, after-the-attack
  const lines = await talk(f);
  assert.ok(lines.some((line) => line.includes(AFTER_LINE)), JSON.stringify(lines));
});

test("control: before the quest he does not use the after-attack line", async (t) => {
  const f = h.actor(t, { at: PLAYER, stage: 0 });
  const lines = await talk(f);
  assert.ok(!lines.some((line) => line.includes(AFTER_LINE)), JSON.stringify(lines));
});
