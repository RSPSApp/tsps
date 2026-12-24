// Run after `yarn build`: node --test tests/creature-of-fenkenstrain-mould.test.cjs
//
// The Wiki on the conductor mould: "After the quest [...] the mould can no longer be acquired if lost."
const { before, after, test } = require("node:test");
const { h, assert, STAGE, setup, enter, useOnLoc, amount, said, locId } = require("./creature-of-fenkenstrain-harness.cjs");

const CHIMNEY = [3544, 3555], CLEAN = "You give the chimney a jolly good clean out.";

before(setup);
after(h.teardown);

for (const [stage, moulds] of [[STAGE.CONDUCTOR, 1], [STAGE.CONVINCED, 1], [STAGE.COMPLETE, 0]]) {
  test(`the west chimney upstairs at stage ${stage}: ${moulds ? "the mould falls" : "clean, and no mould"}`, async (t) => {
    const f = enter(t, { place: "chimney", stage, items: ["EXTENDED_BRUSH_3"] });
    await useOnLoc(f, "EXTENDED_BRUSH_3", locId("fenk_fireplace"), CHIMNEY);
    h.ticks(f, 8);
    assert.ok(said(f).includes(CLEAN));
    assert.equal(amount(f, "CONDUCTOR_MOULD"), moulds);
    assert.equal(h.shown(f) !== null, moulds === 1);
  });
}
