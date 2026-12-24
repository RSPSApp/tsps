// Run after `yarn build`: node --test tests/mourner-hq-without-report.test.cjs
// Mourning's End Part I: with the top cleaned and the trousers mended, the full disguise opens the Mourner HQ trapdoor. Going back to Arianwyn first is optional (Wiki; Quest Helper goes straight from the outfit to the HQ).
const assert = require("node:assert/strict");
const { after, before, test } = require("node:test");
const h = require("./quest-capture-harness.cjs");

h.key = "mournings_end_part_i";
const TROUSERS = 4, REPORTED = 5;
const TRAPDOOR = 8783, AT = [2542, 3327], LADDER = 8785;
const GAS_MASK = 1506, CLOAK = 6070, TOP = 6065, LEGS = 6067, GLOVES = 6068, BOOTS = 6069, LETTER = 6071;
before(() => h.setup([AT, [2044, 4649]], { definitions: true }));
after(() => h.teardown());

function visitor(t, worn) {
  const { Equipment, Item } = h.core;
  const f = h.actor(t, { stage: TROUSERS, at: [2543, 3327, 0], items: [LETTER] });
  const slots = { [GAS_MASK]: Equipment.HEAD_SLOT, [CLOAK]: Equipment.CAPE_SLOT, [TOP]: Equipment.BODY_SLOT, [LEGS]: Equipment.LEG_SLOT, [GLOVES]: Equipment.HANDS_SLOT, [BOOTS]: Equipment.FEET_SLOT };
  for (const id of worn) f.player.getEquipment().setItem(slots[id], new Item(id, 1));
  return f;
}

test("the full disguise opens the trapdoor", async (t) => {
  const f = visitor(t, [GAS_MASK, CLOAK, TOP, LEGS, GLOVES, BOOTS]);
  await h.clickObject(f, TRAPDOOR, AT);
  h.ticks(f, 3);
  assert.ok(f.player.getLocation().getY() > 4000, `still at ${f.player.getLocation()}`);
  assert.equal(h.stage(f), REPORTED);
});

test("without the whole disguise the trapdoor says what it wants", async (t) => {
  const f = visitor(t, [GAS_MASK, CLOAK, TOP, LEGS, GLOVES]);
  await h.clickObject(f, TRAPDOOR, AT);
  h.ticks(f, 3);
  assert.ok(f.player.getLocation().getY() < 4000);
  assert.equal(h.stage(f), TROUSERS);
  assert.ok(f.messages.some(({ text }) => /full mourner disguise/.test(text)), JSON.stringify(f.messages));
});

test("the ladder leads back up inside the building, beside the trapdoor", async (t) => {
  const f = visitor(t, [GAS_MASK, CLOAK, TOP, LEGS, GLOVES, BOOTS]);
  await h.clickObject(f, TRAPDOOR, AT);
  h.ticks(f, 3);
  await h.clickObject(f, LADDER, [2044, 4650]);
  h.ticks(f, 3);
  assert.deepEqual([f.player.getLocation().getX(), f.player.getLocation().getY()], [2543, 3327]);
  // From behind the wall the trapdoor could not be reached.
  await h.clickObject(f, TRAPDOOR, AT);
  h.ticks(f, 3);
  assert.ok(f.player.getLocation().getY() > 4000, `still at ${f.player.getLocation()}`);
});
