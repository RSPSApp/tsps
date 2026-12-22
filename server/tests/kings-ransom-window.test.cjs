// King's Ransom uses the study window after Murder Mystery. Dispatch the parent
// object through the cache and movement queue, including the final approach.
const assert = require("node:assert/strict");
const { after, before, test } = require("node:test");
const h = require("./quest-capture-harness.cjs");

const OUTSIDE = [2748, 3577, 0];
const INSIDE = [2747, 3577, 0];

before(async () => {
  h.key = "kings_ransom";
  await h.setup([[2748, 3577]]);
});
after(() => h.teardown());

async function clickWindow(t, at, stage = 10, clickType = 3) {
  const f = h.actor(t, { at, stage, done: ["murder_mystery"] });
  await h.clickObject(f, 26123, OUTSIDE, clickType);
  assert.equal(h.stage(f), stage);
  return f;
}

function paper(f) {
  return h.core.ItemOnGroundManager.getGroundItem(f.player.getUsername(), 11681, new h.core.Location(2746, 3580, 0), null);
}

function tile(f) {
  const pos = f.player.getLocation();
  return [pos.getX(), pos.getY(), pos.getZ()];
}

for (const [approach, start, end] of [
  ["south along the wall", [2748, 3576, 0], INSIDE],
  ["the courtyard", [2751, 3576, 0], INSIDE],
  ["directly east", OUTSIDE, INSIDE],
  ["inside the study", INSIDE, OUTSIDE],
]) {
  test("Break from " + approach + " crosses the east wall on the window row", async t => {
    const f = await clickWindow(t, start);
    assert.deepEqual(tile(f), end);
    assert.ok(paper(f), "the dining room scrap paper is available");
    assert.equal(h.core.RegionManager.blocked(f.player.getLocation(), null), false);
  });
}

test("Break without permission keeps the player outside and explains why", async t => {
  const f = await clickWindow(t, OUTSIDE, 5);
  assert.deepEqual(tile(f), OUTSIDE);
  assert.ok(f.messages.some(m => m.text === "You need the guards' permission to do that."));
  assert.equal(paper(f), null);
});

test("Investigate does not cross the window", async t => {
  const f = await clickWindow(t, OUTSIDE, 10, 2);
  assert.deepEqual(tile(f), OUTSIDE);
  assert.ok(f.messages.some(m => m.text === "A slightly broken window. Could be easily shattered."));
});
