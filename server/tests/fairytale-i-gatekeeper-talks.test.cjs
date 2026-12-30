// Run after `yarn build`: node --test tests/fairytale-i-gatekeeper-talks.test.cjs
// Fairytale I Gatekeeper, both interactions on the parent spawn (6534, which
// resolves to the grove guard 5855): Talk-to plays the after-Tanglefoot market
// greeting from stage 80 through completion (recording 232/00424 ticks
// 18450-18452), while the baby-Tanglefootii warning plays on entering the
// grove through the gap (ticks 18512-18514). Real dispatch, cache and map via
// fairytale-i-harness; no client ran.
const assert = require("node:assert/strict");
const { after, before, test } = require("node:test");
const { h, OUTSIDE_GROVE, GROVE_WALL, GROVE_WALL_LOC, setup, enter } = require("./fairytale-i-harness.cjs");

const PARENT_SPAWN = 6534, STAGE_TANGLEFOOT_DEFEATED = 80, STAGE_COMPLETE = 90;
const TILE = [2401, 4378, 0];
const MARKET_LINE = "did you just come from the market gates?";
const WARNING_LINE = "Be careful in there, there are still some of those baby Tanglefootii around.";
before(setup);
after(() => h.teardown());

for (const stage of [STAGE_TANGLEFOOT_DEFEATED, STAGE_COMPLETE]) {
  test(`Talk-to at stage ${stage} plays the market greeting, not the entry warning`, async (t) => {
    const f = enter(t, { place: "grove", stage });
    const npc = h.spawn(f, PARENT_SPAWN, TILE);
    const lines = await h.converse(f, () => h.talk(f, npc));
    assert.ok(lines.some((line) => line.includes(MARKET_LINE)), JSON.stringify(lines));
    assert.ok(!lines.some((line) => line.includes(WARNING_LINE)), JSON.stringify(lines));
  });
}

test("entering the grove at stage 80 plays the baby-Tanglefootii warning", async (t) => {
  const f = enter(t, { place: "grove", stage: STAGE_TANGLEFOOT_DEFEATED, at: OUTSIDE_GROVE, items: ["MAGIC_SECATEURS"] });
  await h.clickObject(f, GROVE_WALL_LOC, GROVE_WALL);
  assert.equal(h.shown(f)?.text, WARNING_LINE);
});
