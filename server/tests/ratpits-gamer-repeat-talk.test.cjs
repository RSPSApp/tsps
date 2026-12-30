// Run after `yarn build`: node --test tests/ratpits-gamer-repeat-talk.test.cjs
// Rat Pits gamers (here 1017 in the Varrock pit at (2905, 5094, 0)): the first
// Talk-to plays their appearance-specific tale, and every later one asks how
// the pits work, with the branch for the pit you stand in
// (Transcript:Gamer). Real dispatch, cache and map via quest-capture-harness;
// no client ran.
const assert = require("node:assert/strict");
const { after, before, test } = require("node:test");
const h = require("./quest-capture-harness.cjs");
h.key = "one_small_favour";

const GAMER = 1017;
const TILE = [2905, 5094, 0], PLAYER = [2905, 5093, 0];
before(() => h.setup([[2905, 5094]], { definitions: true }));
after(() => h.teardown());

test("second talk to a gamer asks how the pits work, in the Varrock branch", async (t) => {
  const f = h.actor(t, { at: PLAYER, stage: 0 });
  const npc = h.spawn(f, GAMER, TILE);
  const first = await h.converse(f, () => h.talk(f, npc));
  assert.ok(first.some((line) => line.includes("What's so good about it?")), JSON.stringify(first));
  const second = await h.converse(f, () => h.talk(f, npc));
  assert.ok(second.some((line) => line.includes("So how do these rat pits work?")), JSON.stringify(second));
  assert.ok(second.some((line) => line.includes("whichever kills 7 rats first wins")), JSON.stringify(second));
  assert.ok(!second.some((line) => line.includes("What's so good about it?")), JSON.stringify(second));
});
