// Run after `yarn build`: node --test tests/limbo-junior-jim.test.cjs
// Limbo: Junior Jim's own talk there and his trip to The Pandemonium by real clicks, and the island's animals where
// recordings have them (docs/npc-spawns.md, Limbo).
const assert = require("node:assert/strict");
const { test, before, after } = require("node:test");
const h = require("./quest-capture-harness.cjs");
const spawns = require("../data/definitions/npc-spawns.json");

const LIMBO_JIM = 15238, DOCK_JIM = 14975;
const LIMBO = [2018, 2667, 0], DOCK = [3069, 2987, 0];
const SENT_TO_JIM = 24, CUP_GIVEN = 28;

before(() => { h.key = "pandemonium"; return h.setup([[2018, 2666], [3069, 2987]], { definitions: true }); });
after(() => h.teardown());

const place = (f) => { const l = f.player.getLocation(); return [l.getX(), l.getY(), l.getZ()]; };
async function meet(t, stage, npcId = LIMBO_JIM, at = LIMBO) {
  const f = h.actor(t, { stage, at: [at[0] - 1, at[1], 0], done: [] });
  const npc = h.spawn(f, npcId, at);
  await h.talk(f, npc);
  return f;
}
async function choose(f, option) {
  for (let i = 0; i < 6 && h.shown(f)?.who !== "menu"; i++) await h.continueLine(f);
  assert.ok(h.shown(f).text.split("|").includes(option), h.shown(f).text);
  await h.choose(f, option);
  for (let i = 0; i < 12 && h.shown(f); i++) await h.continueLine(f);
}

test("he stands on Limbo", () => {
  const rows = spawns.filter(({ id }) => id === LIMBO_JIM);
  assert.deepEqual(rows.map(({ x, y, level }) => [x, y, level]), [LIMBO]);
  const { RegionManager, Location } = h.core;
  assert.equal(RegionManager.blocked(new Location(...LIMBO), null), false);
});

test("the duck and the three crabs reach every tile they were seen on, and the duck stays put", () => {
  const near = (id) => spawns.filter((row) => row.id === id && row.x >= 2010 && row.x <= 2040 && row.y >= 2655 && row.y <= 2680);
  const { RegionManager, Location } = h.core;
  for (const row of [...near(1553), ...near(7473)]) assert.equal(RegionManager.blocked(new Location(row.x, row.y, 0), null), false, `${row.x},${row.y}`);
  assert.deepEqual(near(7473).map(({ x, y, direction, wanderRadius }) => [x, y, direction, wanderRadius]), [[2023, 2667, 1, 0]]);
  assert.deepEqual(near(1839), []);
  // [west, south, east, north] of each crab, rsprox 229/00699, 231/911270, 235/00944 and 235/03863.
  const seen = [[2015, 2662, 2020, 2671], [2021, 2664, 2031, 2673], [2024, 2662, 2033, 2670]];
  assert.deepEqual(near(1553).map(({ x, y, wanderRadius: r }, i) => {
    const [x0, y0, x1, y1] = seen[i];
    return x - r <= x0 && y - r <= y0 && x + r >= x1 && y + r >= y1;
  }), [true, true, true]);
});

test("he takes the player to The Pandemonium, whatever their quest stage", async (t) => {
  for (const stage of [h.quest().completionValue, SENT_TO_JIM, CUP_GIVEN]) {
    const f = await meet(t, stage);
    assert.equal(h.shown(f).text, "Junior Jim! How's it going?");
    await choose(f, "I want to get back to land.");
    h.ticks(f, 10);
    assert.deepEqual(place(f), DOCK, "stage " + stage);
    assert.equal(f.player.getMovementQueue().isMovementBlocked(), false);
    assert.equal(h.quest().getStage(f.player), stage);
  }
});

test("he offers no boat to go back to, and the rest of his talk leaves the player there", async (t) => {
  const f = await meet(t, h.quest().completionValue);
  for (let i = 0; i < 6 && h.shown(f)?.who !== "menu"; i++) await h.continueLine(f);
  assert.deepEqual(h.shown(f).text.split("|"), ["What is this place?", "I want to get back to land.", "What are you doing here?"]);
  await choose(f, "What is this place?");
  h.ticks(f, 10);
  assert.deepEqual(place(f), [LIMBO[0] - 1, LIMBO[1], 0]);
});

test("on the docks he is the shipwright, as before", async (t) => {
  const f = await meet(t, h.quest().completionValue, DOCK_JIM, [3058, 2979, 0]);
  assert.equal(h.shown(f).text, "Alright, mate. What do you need?");
});
