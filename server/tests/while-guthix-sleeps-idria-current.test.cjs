// Run after `yarn build`: node --test tests/while-guthix-sleeps-idria-current.test.cjs
// While Guthix Sleeps: after planting the enriched seed (stage 210), Idria at McGrubor's
// Wood (13542 at (2657, 3504, 0)) has a new task for the player
// ("forming-a-fellowship-first-recruitment-talking-to-idria-after-planting-the-seed").
// Wiki evidence; no recording checked. Real dispatch, cache and map; no client ran.
const assert = require("node:assert/strict");
const { after, before, test } = require("node:test");
const h = require("./quest-capture-harness.cjs");
h.key = "while_guthix_sleeps";

const WOOD_IDRIA = 13542, STAGE_PLANTED = 210;
const TILE = [2657, 3504, 0], PLAYER = [2657, 3505, 0];
before(() => h.setup([[2657, 3505]], { definitions: true }));
after(() => h.teardown());

test("at stage 210 Idria has a new task after the seed is planted", async (t) => {
  const f = h.actor(t, { at: PLAYER, stage: STAGE_PLANTED });
  const npc = h.spawn(f, WOOD_IDRIA, TILE);
  assert.equal(npc.getId(), WOOD_IDRIA);
  const lines = await h.converse(f, () => h.talk(f, npc));
  assert.ok(lines.some((line) => line.includes("I have a new task for you.")), JSON.stringify(lines));
});
