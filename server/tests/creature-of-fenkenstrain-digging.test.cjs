// Run after `yarn build`: node --test tests/creature-of-fenkenstrain-digging.test.cjs
//
// What a dig leaves behind, against rsprox.com f7b90a4870f943268c4ce094d791a998 (f7b9) and 90c11a149529499885bd2ed3740537b8
// (90c1), revision 243, normal worlds: varbit 197 goes to 0 as an empty grave is dug, and "... and you unearth ..." comes
// in the chat only when its box is continued.
const { before, after, test } = require("node:test");
const { h, assert, STAGE, VARBIT, setup, enter, varbitsSent, spadeDig, amount, said, itemId } = require("./creature-of-fenkenstrain-harness.cjs");

const TORSO = "... and you unearth a torso.", DIG = "You start digging...", EMPTY = "... but the grave is empty.";

before(setup);
after(h.teardown);

test("the box continued: the same words in the chat (f7b9 1303-1313)", async (t) => {
  const f = enter(t, { place: "torso", stage: STAGE.PARTS, items: ["SPADE"] });
  await spadeDig(f);
  h.ticks(f, 6);
  assert.equal(h.shown(f).text, TORSO);
  assert.equal(said(f).includes(TORSO), false, "not before the box is continued");
  await h.continueLine(f);
  h.ticks(f, 2);
  assert.equal(said(f).filter((text) => text === TORSO).length, 1);
});

test("dug again with the box up: no words in the chat, varbit 197 back to 0, the grave empty 6 ticks later (f7b9 1283-1296)", async (t) => {
  const f = enter(t, { place: "torso", stage: STAGE.PARTS, items: ["SPADE"] });
  await spadeDig(f);
  assert.deepEqual(varbitsSent(f, VARBIT.DIG_RESULT).map(([, value]) => value), [2]);
  h.ticks(f, 6);
  assert.equal(h.shown(f).text, TORSO);
  const from = f.tick;
  await spadeDig(f);
  const again = f.messages.find(({ tick, text }) => tick >= from && text === DIG);
  assert.ok(again, "the second dig starts");
  assert.deepEqual(varbitsSent(f, VARBIT.DIG_RESULT, from).map(([, value]) => value), [0]);
  h.ticks(f, 8);
  const empty = f.messages.find(({ text }) => text === EMPTY);
  assert.equal(empty?.tick - again.tick, 6);
  assert.equal(said(f).includes(TORSO), false, "the closed box leaves nothing in the chat");
  assert.equal(amount(f, "TORSO"), 1);
});

test("the head's box closed by something else: no words in the chat (90c1 898)", async (t) => {
  const f = enter(t, { place: "head", stage: STAGE.PARTS, items: ["SPADE"] });
  await spadeDig(f);
  h.ticks(f, 6);
  assert.equal(h.shown(f).text, "... and you unearth a decapitated head.");
  f.player.getPacketSender().sendInterfaceRemoval();
  h.ticks(f, 3);
  assert.deepEqual(said(f).filter((text) => text.includes("unearth")), []);
  assert.equal(amount(f, itemId("DECAPITATED_HEAD")), 1);
});
