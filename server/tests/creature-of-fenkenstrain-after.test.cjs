// Run after `yarn build`: node --test tests/creature-of-fenkenstrain-after.test.cjs
//
// After the quest, which clears the star's and the shed's varbits (192, 200): the star's memorial still opens, rsprox.net
// 370 ticks 2130-2135, and so does the shed without a key, rsprox.net 369 ticks 2619-2625 (revision 231, normal worlds).
const { before, after, test } = require("node:test");
const { h, assert, STAGE, VARP_STATE, setup, enter, beside, clickLoc, amount, said, locId } = require("./creature-of-fenkenstrain-harness.cjs");

const MEMORIAL = [3578, 3527], SHED = [3548, 3565], STAR_IN_LID = 1 << 8, UNLOCKED_SHED = 1 << 22, PICKPOCKET = 3;
const CAVE = [3577, 9927, 0], OUTSIDE = [3548, 3564, 0], LOCKED = "The door is locked.", BUDGE = "The coffin is incredibly heavy, and does not budge. ";

before(setup);
after(h.teardown);

const tile = (f) => { const at = f.player.getLocation(); return [at.getX(), at.getY(), at.getZ()]; };

/** The quest completed as players do it, with the star in its lid and the shed open. */
async function completed(t) {
  const f = enter(t, { stage: STAGE.CONVINCED, bits: STAR_IN_LID | UNLOCKED_SHED });
  await f.connection.dispatch([{ type: "npc_option", index: beside(f, "fenk_fenkenstrain").getIndex(), clickType: PICKPOCKET }]);
  h.ticks(f, 4);
  assert.equal(h.stage(f), STAGE.COMPLETE);
  assert.equal(f.player.getPacketSender().getVarp(VARP_STATE), 0, "varp 400 cleared");
  f.player.getPacketSender().sendInterfaceRemoval();
  h.tick(f);
  return f;
}

test("the star's memorial opens into the cave", async (t) => {
  const f = await completed(t);
  f.player.moveTo(new h.core.Location(3578, 3526, 0));
  h.ticks(f, 2);
  await clickLoc(f, locId("fenk_coffin"), MEMORIAL);
  h.ticks(f, 6);
  assert.deepEqual(tile(f), CAVE);
});

test("the shed opens both ways without a key", async (t) => {
  const f = await completed(t);
  f.player.moveTo(new h.core.Location(...OUTSIDE));
  h.ticks(f, 2);
  assert.equal(amount(f, "SHED_KEY"), 0);
  await clickLoc(f, locId("fenk_shed_door"), SHED);
  h.ticks(f, 8);
  assert.equal(tile(f)[0], SHED[0] - 1, "inside");
  await clickLoc(f, locId("fenk_shed_door"), SHED);
  h.ticks(f, 8);
  assert.equal(tile(f)[0], SHED[0], "and out");
  assert.equal(said(f).includes(LOCKED), false);
});

test("before the quest is done both still need their star and key", async (t) => {
  const f = enter(t, { place: "memorial", stage: STAGE.CONVINCED });
  await clickLoc(f, locId("fenk_coffin"), MEMORIAL);
  h.ticks(f, 6);
  assert.ok(said(f).includes(BUDGE));
  f.player.moveTo(new h.core.Location(...OUTSIDE));
  h.ticks(f, 2);
  await clickLoc(f, locId("fenk_shed_door"), SHED);
  h.ticks(f, 8);
  assert.ok(said(f).includes(LOCKED));
});
