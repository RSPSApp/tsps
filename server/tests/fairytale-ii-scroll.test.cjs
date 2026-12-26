// Run after `yarn build`: node --test tests/fairytale-ii-scroll.test.cjs
//
// Fairytale II's completion against the public recordings named in fairytale-ii-harness.cjs.
const assert = require("node:assert/strict");
const { before, after, test } = require("node:test");
const { h, ATTR, setup, watchHooks, enter, npc, until, id, at } = require("./fairytale-ii-harness.cjs");

before(setup);
watchHooks(before, after);

test("completion: jingle 154 and the four-dose potion at its size and place as the lamp's box closes (babf t28215, bd5a t9183)", async (t) => {
  const f = enter(t, { place: "queen", stage: 80, attributes: { [ATTR.woke]: 1 } });
  await h.talk(f, npc(f, "FAIRY_QUEEN_2", "queen"));
  await until(f, "The Fairy Queen gives you an XP lamp.");
  assert.deepEqual(f.sent.filter(([, kind]) => kind === "sendJingle"), []);
  await h.continueLine(f);
  h.tick(f);
  assert.deepEqual(f.sent.filter(([, kind]) => kind === "sendJingle").map(([, , jingle, length]) => [jingle, length]), [[154, 5869]]);
  assert.deepEqual(f.calls.filter(({ name, args }) => name === "sendItemOnInterfaces" && args[1] === id("MAGIC_ESSENCE_4_")).map(({ args }) => args[2]), [400]);
  assert.deepEqual(f.sent.filter(([, kind]) => kind === "sendInterfacePosition").map(([, , , x, y]) => [x, y]), [[78, 128]]);
  assert.equal(f.player.getInterfaceId(), 153, "the scroll is up");
});
