// Run after `yarn build`: node --test tests/tourist-trap-left-talks.test.cjs
//
// The Tourist Trap: a line, menu or box continued by a player who was moved away does nothing. Ours, as no recording shows
// one. Each step of the ride out, the mine cart, the plans and the forging; real packets, every plugin loaded.
const assert = require("node:assert/strict");
const { before, after, test } = require("node:test");
const { h, setup, enter, where, has, walk, roll, letGo, train, clickLoc, useOnLoc } = require("./tourist-trap-harness.cjs");
before(setup);
after(h.teardown);

const LUMBRIDGE = [3222, 3218, 0], WAGON = [3286, 3022, 0], DRIVER_AGREED = { "the-tourist-trap:driver-agreed": true };
const MATERIALS = ["TECHNICAL_PLANS", "HAMMER", "BRONZE_BAR"];
const forge = async (f) => {
  train(f, "SMITHING", 99);
  f.player.getInventory().adds(h.core.ItemIdentifiers.FEATHER, 50);
  await useOnLoc(f, "BRONZE_BAR", 2672, [3171, 3048]);
};
const intoCart = (f) => clickLoc(f, 2684, [3303, 9417], 2);
/** [scene, player, how it is begun, the answer to its menus]. */
const STALE = [
  ["the ride out", { at: WAGON, stage: 25, attributes: DRIVER_AGREED, robes: true }, (f) => clickLoc(f, 2682, [3287, 3023], 2), "Yes, I'll get on."],
  ["the mine cart's ride", { at: [3302, 9417, 0], stage: 17, robes: true, luck: 0.9 }, intoCart, "Yes, of course."],
  ["the fall off the mine cart", { at: [3302, 9417, 0], stage: 17, robes: true, luck: 0 }, intoCart, "Yes, of course."],
  ["the plans", { at: [3292, 3032, 1], stage: 11, robes: true, items: ["BEDABIN_KEY"], attributes: { "the-tourist-trap:searched-bookcase": true, "the-tourist-trap:distracted-siad": true } },
    (f) => clickLoc(f, 2677, [3292, 3033])],
  ["the forging", { at: [3171, 3047, 0], stage: 13, items: MATERIALS, luck: 0 }, forge, "Yes. I'd like to try."],
];
const state = (f) => [h.stage(f), ...["TECHNICAL_PLANS", "BRONZE_BAR", "PROTOTYPE_DART_TIP", "ANA_IN_A_BARREL"].map((item) => has(f, item))];
/** Animations played; 65535 only stops one, as a scene lets go. */
const moved = (f) => f.animations.filter(({ id }) => id !== 65535).length;
for (const [name, { luck = 0.9, ...options }, begin, pick] of STALE) {
  test(`${name}: any line of it continued after being moved away does nothing`, async (t) => {
    roll(t, luck);
    let steps = 0;
    for (let n = 0; n < 40; n++) {
      const f = enter(t, { login: true, ...options });
      await begin(f);
      // On to the n-th thing it waits on, scenes included.
      let waited = 0;
      for (let i = 0; i < 60; i++) {
        const line = h.shown(f);
        if (line && (line.who === "menu" || line.text) && waited++ === n) break;
        if (!line || (line.who !== "menu" && !line.text)) h.tick(f);
        else if (line.who === "menu") await h.choose(f, pick);
        else await h.continueLine(f);
      }
      const line = h.shown(f);
      if (waited <= n) break;
      steps++;
      const had = state(f);
      f.player.moveTo(new h.core.Location(...LUMBRIDGE));
      const moves = moved(f);
      if (line.who === "menu") await h.choose(f, pick); else await h.continueLine(f);
      h.ticks(f, 30);
      assert.deepEqual([where(f), moved(f), h.shown(f)], [LUMBRIDGE, moves, null], `after "${line.text}"`);
      assert.deepEqual(state(f), had, `after "${line.text}"`);
      letGo(f, line.text);
      await walk(f, [3223, 3218]);
      h.ticks(f, 3);
      assert.deepEqual(where(f), [3223, 3218, 0], "free to walk");
    }
    assert.ok(steps > 0, "it has lines");
  });
}
