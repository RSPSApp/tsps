// Run after `yarn build`: node --test tests/tail-of-two-cats-start.test.cjs
// A Tail of Two Cats starts near the end of Unferth's talk: rsprox.com dee90af81a064f0c9aef3eb9bf6127e5 t16701, revision 243.
const assert = require("node:assert/strict");
const { test, before, after } = require("node:test");
const { h, NPC, REGIONS, actor, talkTo, varbit } = require("./tail-of-two-cats-harness.cjs");
before(() => h.setup(REGIONS));
after(() => h.teardown());
const STARTED = /^You've started a new quest: .*A Tail of Two Cats/;
const told = (f) => f.messages.filter(({ text }) => STARTED.test(text)).length;

test("the quest starts as the player says they'll speak to Hild, not at the menu's Yes", async (t) => {
  const f = actor(t, 0);
  await talkTo(f, NPC.UNFERTH, "Where was I? Oh yes...", ["Yes."]);
  assert.deepEqual([h.stage(f), varbit(f, 1028), told(f)], [0, 0, 0]);
  await h.continueLine(f);
  assert.equal(h.shown(f)?.text, "Ok. I'll go speak to her!");
  assert.deepEqual([h.stage(f), varbit(f, 1028), told(f)], [1, 5, 1]);
  await h.continueLine(f);
  assert.equal(h.shown(f)?.text, "Please hurry!");
  await h.continueLine(f);
  assert.deepEqual([h.shown(f), told(f)], [null, 1]);
});

test("a talk left before that line starts nothing, and can be had again", async (t) => {
  const f = actor(t, 0);
  await talkTo(f, NPC.UNFERTH, "I guess so.", ["Yes."]);
  f.player.getPacketSender().sendInterfaceRemoval();
  h.ticks(f, 3);
  assert.deepEqual([h.stage(f), told(f)], [0, 0]);
  await talkTo(f, NPC.UNFERTH, "Please hurry!", ["Yes."]);
  assert.deepEqual([h.stage(f), told(f)], [1, 1]);
});
