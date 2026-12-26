// node --test tests/akd-lookout-basement.test.cjs   (after yarn build)
// A Kingdom Divided, Xeric's Lookout while the House leaders meet there, against rsprox 243/9405d6837b8244138374f753124a1f84
// (ticks 10202-10343): Lord Hosidius waits in the basement, and its trapdoor and ladder lead there and back.
const assert = require("node:assert/strict");
const { after, before, test } = require("node:test");
const h = require("./quest-capture-harness.cjs");

h.key = "a_kingdom_divided";
const TRAPDOOR = [42464, [1590, 3526]], LADDER = [41917, [1564, 9949]], BASEMENT = [1564, 9950, 0], LOOKOUT = [1590, 3527, 0];
const tile = (f) => { const at = f.player.getLocation(); return [at.getX(), at.getY(), at.getZ()]; };

before(() => h.setup([[1590, 3526], [1564, 9950]], { definitions: true }));
after(h.teardown);

for (const stage of [120, 122, 134, 138, 146, 150]) test(`the trapdoor leads down to the basement at stage ${stage}`, async (t) => {
  const f = h.actor(t, { stage, at: LOOKOUT });
  await h.clickObject(f, ...TRAPDOOR);
  h.ticks(f, 4);
  assert.deepEqual(tile(f), BASEMENT);
});

// The cache's trapdoor is the closed one while the quest's varbit (12296) is below 119. It reads 120 once all five leaders are asked.
const asked = (houses) => ({ "quest.a_kingdom_divided.recruited": houses });
for (const [when, stage, attributes, opens] of [
  ["before the quest", 0, {}, false], ["at stage 80", 80, {}, false], ["at stage 118", 118, {}, false],
  ["with four leaders asked", 110, asked(0b01111), false], ["with all five leaders asked", 110, asked(0b11111), true],
]) test(`the trapdoor is ${opens ? "open" : "closed"} ${when}`, async (t) => {
  const f = h.actor(t, { stage, at: LOOKOUT, attributes });
  await h.clickObject(f, ...TRAPDOOR);
  h.ticks(f, 4);
  assert.deepEqual(tile(f), opens ? BASEMENT : LOOKOUT);
});

test("the basement's ladder leads back up to the trapdoor", async (t) => {
  const f = h.actor(t, { stage: 122, at: BASEMENT });
  await h.clickObject(f, ...LADDER);
  h.ticks(f, 4);
  assert.deepEqual(tile(f), LOOKOUT);
});
