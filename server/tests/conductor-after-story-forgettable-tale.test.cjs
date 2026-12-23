// Run after `yarn build`: node --test tests/conductor-after-story-forgettable-tale.test.cjs
//
// The dwarf's story (forget_quest 70) sends the player to the cart conductor (80) and from there to a company director,
// with no word to Commander Veldaban in between (rsprox 921059 ticks 14886-15100; 911712 the same).
const assert = require("node:assert/strict");
const { before, after, test } = require("node:test");
const h = require("./quest-capture-harness.cjs");

const CONDUCTOR = 2392;
const STAGE = 822;
const STORY_HEARD = 10;
const EAVESDROPPED = 14;

before(async () => {
  h.key = "forgettable_tale";
  await h.setup([[2924, 10165]]);
});
after(() => h.teardown());

test("the conductor hears about the closed tunnel straight after the dwarf's story", async (t) => {
  const f = h.actor(t, { at: [2923, 10165, 0], stage: STORY_HEARD, done: [] });
  const conductor = h.spawn(f, CONDUCTOR, [2924, 10165, 0]);
  const said = await h.converse(f, () => h.talk(f, conductor), ["Ask about closed off tunnel."]);
  assert.ok(said.some((line) => /Perhaps you have an influential friend/.test(line)), JSON.stringify(said));
  assert.equal(f.calls.findLast((c) => c.name === "sendVarbit" && c.args[0] === STAGE)?.args[1], 80);
});

test("the stage after the meeting is overheard is live's", () => {
  assert.equal(h.quest().varbitValue(EAVESDROPPED, { getAttribute: () => undefined }), 110);
});