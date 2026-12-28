// Run after `yarn build`: node --test tests/taste-of-hope-rubble.test.cjs
// A Taste of Hope: being turned back at the rubble by the bank is what sends the player to Harpert.
// Quest Helper has "climb the rubble" at the quest's value 20 and "talk to Harpert" at 30.
const assert = require("node:assert/strict");
const { after, before, test } = require("node:test");
const h = require("./quest-capture-harness.cjs");

h.key = "taste_of_hope";
const RUBBLE = 32650, HARPERT = 8212;

before(() => h.setup([[3642, 3207], [3600, 9614]], { definitions: true }));
after(() => h.teardown());

test("after the guard turns the player back at the rubble, Harpert offers his help", async (t) => {
  const f = h.actor(t, { stage: 5, at: [3643, 3207, 0], items: [[995, 1000]], done: ["darkness_of_hallowvale"] });
  await h.converse(f, async () => {
    await h.clickObject(f, RUBBLE, [3642, 3207]);
    h.ticks(f, 3);
  });
  assert.ok(f.said.some((line) => /distract them somehow/.test(line.text ?? line)), "the guard's lines");
  const harpert = h.spawn(f, HARPERT, [3644, 3207, 0]);
  const lines = await h.converse(f, () => h.talk(f, harpert));
  assert.match(lines.join(), /money|coins/, "Harpert names his price");
});

test("the climb behind the distracted guard ends on the ledge that leads to the theatre roof", async (t) => {
  const f = h.actor(t, { stage: 20, at: [3643, 3207, 0], done: ["darkness_of_hallowvale"] });
  await h.converse(f, () => h.clickObject(f, RUBBLE, [3642, 3207]));
  h.ticks(f, 5);
  const at = () => { const tile = f.player.getLocation(); return [tile.getX(), tile.getY(), tile.getZ()]; };
  assert.equal(at()[2], 1, `up on the wall (${at()})`);
  assert.equal(h.core.RegionManager.blocked(f.player.getLocation(), null), false, `on a walkable tile (${at()})`);
  // Off that tile either way: the first vent is reached from wherever the player steps to.
  f.player.getMovementQueue().requestWalk(new h.core.Location(3643, 3207, 1));
  h.ticks(f, 6);
  while (h.core.World.getProcessCycle() % 14 !== 5) h.tick(f); // the vent is not blowing steam
  await h.clickObject(f, 32551, [3644, 3214]);
  h.ticks(f, 20);
  assert.deepEqual(at(), [3644, 3214, 2], "through the first vent");
});

test("once Safalaan has explained the new base the guide goes on to Vertida", async (t) => {
  // Quest Helper has "talk to Safalaan" at myq4 110 and 115 and "talk to Vertida" at 120: at 115 he had nothing more to say.
  const f = h.actor(t, { stage: 110, at: [3599, 9614, 0], done: ["darkness_of_hallowvale"] });
  const safalaan = h.spawn(f, 8216, [3600, 9615, 0]);
  await h.converse(f, () => h.talk(f, safalaan));
  assert.equal(f.player.getPacketSender().getVarbit(6396), 120);
});
