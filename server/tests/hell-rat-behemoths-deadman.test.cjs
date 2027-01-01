// Run after `yarn build`: node --test tests/hell-rat-behemoths-deadman.test.cjs
//
// The hell-rat behemoths on a Deadman world (Wiki, 26 January 2017: "no longer accessible while skulled in Deadman Mode"):
// the skulled are refused at the curtain and at the menu's answer, everyone else gets in.
const assert = require("node:assert/strict");
const { test } = require("node:test");
require("./helpers/deadman-on.cjs");
const { visitor, CAT } = require("./helpers/hell-rat-behemoths.cjs");

const SKULLED = "You can't do that while you're skulled.";

async function character(t, options) {
  const v = await visitor(t, options);
  v.player.setProfile("deadman");
  v.player.setAttribute("deadman:protection-end-online", 0);
  /** Skulled, with the line that comes with it out of the way. */
  v.skull = () => { v.core.CombatFactory.skull(v.player, v.core.SkullType.WHITE_SKULL, 600); v.messages.length = 0; };
  v.mark();
  return v;
}

test("a skulled character is refused, whether they enter or use the cat, and keeps the cat", async (t) => {
  for (const packed of [false, true]) {
    const v = await character(t, { packed });
    v.skull();
    assert.equal(v.player.isSkulled(), true);
    await v.enter();
    await v.step(2);
    if (packed) { await v.use(CAT.item); await v.step(2); }
    assert.deepEqual([v.menu(), v.box(), v.messages], [null, null, packed ? [SKULLED, SKULLED] : [SKULLED]]);
    assert.deepEqual([v.inside(), v.has(CAT.item), v.follower() === null], [false, packed ? 1 : 0, packed]);
  }
});

test("one skulled while the menu is open is refused too, and one without a skull gets in", async (t) => {
  const v = await character(t);
  await v.enter();
  await v.step(2);
  assert.ok(v.menu());
  v.skull();
  await v.choose(1);
  await v.step(5);
  assert.deepEqual([v.inside(), v.messages, v.follower().getId()], [false, [SKULLED], CAT.follower]);

  const free = await character(t);
  await free.goIn();
  assert.deepEqual([free.inside(), free.messages], [true, []]);
});
