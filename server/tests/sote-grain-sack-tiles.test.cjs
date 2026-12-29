// Run after `yarn build`: node --test tests/sote-grain-sack-tiles.test.cjs
//
// Every grain-sack tile of the West Ardougne general store and central civic office has to
// answer a Tinderbox, not fall through to "Nothing interesting happens."
const assert = require("node:assert/strict");
const { after, before, test } = require("node:test");
const h = require("./quest-capture-harness.cjs");

const TINDERBOX = 590;

before(async () => {
  h.key = "song_of_the_elves";
  await h.setup([[2470, 3288], [2518, 3314]], { definitions: true });
});
after(() => h.teardown());

// Anchors from the cache map: general store 37332/37335 at 2467,3287-3289 and 2469,3287;
// civic office 37330/37333 at 2517,3312-3316, 2520,3312/3316 and 2521,3316.
const TILES = [
  [2467, 3288, 37332],
  [2467, 3289, 37335],
  [2469, 3287, 37332],
  [2517, 3312, 37330],
  [2520, 3312, 37333],
  [2521, 3316, 37330],
];

test("all general store and civic office grain-sack tiles answer a Tinderbox", (t) => {
  const f = h.actor(t, { stage: 50, at: [2468, 3288, 0], items: [TINDERBOX], done: [] });
  for (const [x, y, objectId] of TILES) {
    f.messages.length = 0;
    const object = {
      getId: () => objectId,
      getLocation: () => new h.core.Location(x, y, 0),
      getDefinition: () => ({ getName: () => "Grain sacks", getActions: () => ["Search"] }),
    };
    const handled = h.PM.emitItemOnObject({
      player: f.player,
      object,
      objectId,
      item: f.player.getInventory().getItems()[0],
      itemId: TINDERBOX,
      itemSlot: 0,
      interfaceType: 149,
      location: { x, y, z: 0 },
      handled: false,
    });
    assert.equal(handled, true, `${x},${y} object ${objectId} is handled`);
    assert.equal(f.messages.at(-1)?.text,
      "You should wear your mourner disguise before setting the sacks on fire.", `${x},${y}`);
  }
});
