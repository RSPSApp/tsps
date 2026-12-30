// Run after `yarn build`: node --test tests/while-guthix-sleeps-idria-current.test.cjs
// While Guthix Sleeps: finishing the wood Idria conversation after the mercenary
// fight (stage 210, departure step M-1iYQ) advances the quest to 220. The new-task
// talk ("I have a new task for you.") is castle Idria's at stage 280, after the
// enriched seed is planted. Wiki/transcript evidence; no recording checked here.
// Real dispatch, cache and map; no client ran.
const assert = require("node:assert/strict");
const { after, before, test } = require("node:test");
const h = require("./quest-capture-harness.cjs");
h.key = "while_guthix_sleeps";

const WOOD_IDRIA = 13542, CASTLE_IDRIA = 13540;
before(() => h.setup([[2657, 3505], [2989, 3344]], { definitions: true }));
after(() => h.teardown());

test("finishing the wood conversation at 210 advances to 220", async (t) => {
  const f = h.actor(t, { at: [2657, 3505, 0], stage: 210 });
  const npc = h.spawn(f, WOOD_IDRIA, [2657, 3504, 0]);
  assert.equal(npc.getId(), WOOD_IDRIA);
  const lines = await h.converse(f, () => h.talk(f, npc));
  assert.ok(lines.some((line) => line.includes("It's a good job you showed up")), JSON.stringify(lines));
  assert.equal(h.stage(f), 220);
});

test("castle Idria at 280 offers the new task after planting the seed", async (t) => {
  const f = h.actor(t, { at: [2989, 3344, 0], stage: 280 });
  const npc = h.spawn(f, CASTLE_IDRIA, [2989, 3343, 0]);
  assert.equal(npc.getId(), CASTLE_IDRIA);
  const lines = await h.converse(f, () => h.talk(f, npc));
  assert.ok(lines.some((line) => line.includes("I have a new task for you.")), JSON.stringify(lines));
});
