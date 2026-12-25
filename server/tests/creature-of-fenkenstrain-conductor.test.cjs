// Run after `yarn build`: node --test tests/creature-of-fenkenstrain-conductor.test.cjs
//
// The lightning conductor on the roof is repaired for four ticks, whatever becomes of its box: rsprox.com
// f7b90a4870f943268c4ce094d791a998 ticks 1820-1827 (revision 243, a normal world), box still up at the end of them.
const { before, after, test } = require("node:test");
const { encodeLocAddChange } = require("../dist/net/protocol/ClientProtocol");
const { h, assert, STAGE, setup, enter, sentAt, clickLoc, amount, locId } = require("./creature-of-fenkenstrain-harness.cjs");

const STAND = [3548, 3536, 2], SHAPE = 10, FACE = 2, MELT_TICKS = 4;

before(setup);
after(h.teardown);

const stand = (name) => encodeLocAddChange(locId(name), ...STAND, SHAPE, FACE);

async function repair(t) {
  const f = enter(t, { place: "roof", stage: STAGE.CONDUCTOR, items: ["CONDUCTOR"] });
  await clickLoc(f, locId("fenk_conductor_broken"), STAND);
  for (let i = 0; i < 5 && !h.shown(f); i++) h.tick(f);
  assert.match(h.shown(f).text, /^You repair the lightning conductor/);
  assert.equal(amount(f, "CONDUCTOR"), 0);
  assert.equal(h.stage(f), STAGE.REPAIRED);
  return f;
}

test("broken again 4 ticks after the repair with its box still up", async (t) => {
  const f = await repair(t);
  h.ticks(f, 8);
  const [repaired] = sentAt(f, stand("fenk_conductor_repaired"));
  assert.deepEqual(sentAt(f, stand("fenk_conductor_broken")).filter((tick) => tick >= repaired), [repaired + MELT_TICKS]);
  assert.match(h.shown(f).text, /^You repair the lightning conductor/, "the box is still there");
});

test("no sooner for a box continued at once", async (t) => {
  const f = await repair(t);
  await h.continueLine(f);
  h.ticks(f, 8);
  const [repaired] = sentAt(f, stand("fenk_conductor_repaired"));
  assert.deepEqual(sentAt(f, stand("fenk_conductor_broken")).filter((tick) => tick >= repaired), [repaired + MELT_TICKS]);
});

for (const [name, away] of [["teleports away", [3222, 3218, 0]], ["is downstairs", [3548, 3540, 1]]]) {
  test(`a player who ${name} before it melts is sent nothing there, and finds it broken on the roof again`, async (t) => {
    const f = await repair(t);
    const from = f.tick;
    f.player.moveTo(new h.core.Location(...away));
    h.ticks(f, 8);
    assert.deepEqual(sentAt(f, stand("fenk_conductor_broken")).filter((tick) => tick >= from), []);
    f.player.moveTo(new h.core.Location(3548, 3538, 2));
    h.ticks(f, 3);
    assert.equal(sentAt(f, stand("fenk_conductor_broken")).filter((tick) => tick >= from).length, 1);
    h.ticks(f, 3);
    f.player.moveTo(new h.core.Location(3548, 3537, 2));
    h.ticks(f, 3);
    assert.equal(sentAt(f, stand("fenk_conductor_broken")).filter((tick) => tick >= from).length, 1, "once");
  });
}
