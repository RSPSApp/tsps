// Run after `yarn build`: node --test tests/giant-dwarf-blasidar-postquest.test.cjs
// The Giant Dwarf: after the quest, Blasidar the sculptor (2347 at (2906, 10205, 0)) asks
// about the new statue (Blasidar the sculptor page, "standard-dialogue-after-the-giant-dwarf")
// instead of falling through to no variant. Control: at stage 0 he still opens the quest (or
// declines), never the after-quest line. Wiki evidence; no recording checked.
// Real dispatch, cache and map; no client ran.
const assert = require("node:assert/strict");
const { after, before, test } = require("node:test");
const h = require("./quest-capture-harness.cjs");
h.key = "giant_dwarf";

const BLASIDAR = 2347, STAGE_COMPLETE = 50;
const TILE = [2906, 10205, 0], PLAYER = [2906, 10204, 0];
before(() => h.setup([[2906, 10204]], { definitions: true }));
after(() => h.teardown());

async function talk(f) {
  const npc = h.spawn(f, BLASIDAR, TILE);
  assert.equal(npc.getContentId?.(f.player) ?? npc.getId?.(), BLASIDAR);
  return h.converse(f, () => h.talk(f, npc));
}

test("after the quest Blasidar talks about the new statue", async (t) => {
  const f = h.actor(t, { at: PLAYER, stage: STAGE_COMPLETE });
  const lines = await talk(f);
  assert.ok(lines.some((line) => line.includes("The new statue looks beautiful")), JSON.stringify(lines));
});

test("control: before the quest he does not use the after-quest line", async (t) => {
  const f = h.actor(t, { at: PLAYER, stage: 0 });
  const lines = await talk(f);
  assert.ok(!lines.some((line) => line.includes("The new statue looks beautiful")), JSON.stringify(lines));
});
