// Run after `yarn build`: node --test tests/sailing-island-landings.test.cjs
//
// Disembarking at Drumstick Isle and Ynysdail, played by a real player in a headless world: Disembark
// put them in the sea and inside a rock. No recording covers either landing (docs/sailing-osrs-reference.md, "The landing").
const assert = require("node:assert/strict");
const { test } = require("node:test");
const { scenario } = require("./helpers/scenario.cjs");
const { Sailing } = require("../dist/game/content/sailing/Sailing");

const ISLANDS = [
  // `inland`: a tile further in, reached on foot from the landing.
  { id: "drumstick_isle", sailing: 79, loc: 59891, mooring: [2150, 3529], landing: [2149, 3531], inland: [2151, 3540] },
  { id: "ynysdail", sailing: 73, loc: 59889, mooring: [2222, 3464], landing: [2223, 3467], inland: [2223, 3470] },
];

// Crystal-flecked waters surround both: a lesser keel breaks up (Wiki).
const ADAMANT_KEEL = 4;

const tile = (player) => [player.getLocation().getX(), player.getLocation().getY()];

for (const { id, sailing, loc, mooring, landing, inland } of ISLANDS) {
  test(`${id}: Board, Disembark onto the island, walk inland and Board again`, async (t) => {
    const s = await scenario(t, { at: landing, skills: { sailing } });
    const boat = Sailing.giveBoat(s.player, "skiff", id);
    boat.parts.keel = ADAMANT_KEEL;
    t.after(() => {
      if (Sailing.instanceAboard(s.player)) Sailing.disembark(s.player, id);
    });
    const click = async (option, ticks) => {
      const run = await s.run(async (sdk) => {
        sdk.client.write.interactLoc(mooring[0], mooring[1], loc, option);
        await sdk.client.actions.waitForTicks(ticks);
      });
      assert.equal(run.reached, true, run.why);
    };
    await click("Board", 5);
    assert.ok(Sailing.instanceAboard(s.player), "aboard from the landing");
    await click("Disembark", 4);
    assert.ok(!Sailing.instanceAboard(s.player), "ashore");
    assert.deepEqual(tile(s.player), landing);

    const walk = await s.run(async (sdk) => {
      sdk.client.write.walk(inland[0], inland[1]);
      await sdk.client.actions.waitForTicks(14);
    });
    assert.equal(walk.reached, true, walk.why);
    assert.deepEqual(tile(s.player), inland, "walked inland");

    await click("Board", 20);
    assert.ok(Sailing.instanceAboard(s.player), "aboard again from inland");
  });
}
