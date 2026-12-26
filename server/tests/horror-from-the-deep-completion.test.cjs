// Horror from the Deep: its end as rsprox.com 5d4fad13f5f447e281cab63cdba12507 tick 15096 has it (revision 243; the same in
// 1a591ab3cbb643cba9f693cd25873639 tick 1763, 062f9a696a544b7aaf2d622c1e1929ff tick 4360 and bddf481588aa420ea6249abd7f2f843b
// tick 2552).
const assert = require("node:assert/strict");
const { before, after, test } = require("node:test");
const H = require("./horror-from-the-deep-harness.cjs");
const { h, enter, FLAG, REPAIRED } = H;

before(H.setup);
after(() => h.teardown());

test("the scroll and the jingle are the recorded ones", async (t) => {
  const f = enter(t, { stage: 5, flags: REPAIRED | FLAG.WALL, at: H.JOSSIK });
  f.calls.length = f.sent.length = 0;
  h.quest().complete(f.player);
  // 5d4fad13 tick 15096: midi_jingle 152, if_setobject 153:5 3849 zoom 400, if_setposition 78,128 and these lines.
  assert.deepEqual(f.sent.filter(({ name }) => name === "sendJingle").map(({ args }) => args), [[152, 6325]]);
  const SCROLL = 153;
  assert.deepEqual(f.calls.find(({ name, args }) => name === "sendItemOnInterfaces" && args[0] === ((SCROLL << 16) | 5)).args.slice(1), [H.idOf("RUSTY_CASKET"), 400]);
  assert.deepEqual(f.sent.find(({ name }) => name === "sendInterfacePosition").args, [(SCROLL << 16) | 5, 78, 128]);
  const text = (child) => f.calls.findLast(({ name, args }) => name === "sendString" && args[1] === ((SCROLL << 16) | child))?.args[0];
  assert.equal(text(4), "You have survived the Horror from the Deep!");
  assert.deepEqual([9, 10, 11, 12, 13].map(text), ["2 Quest Points", "4,662 Strength XP", "4,662 Ranged XP", "4,662 Magic XP", "A Damaged Book"]);
});
