// Run after `yarn build`: node --test tests/bryophyta-growthling-tiles.test.cjs
//
// Bryophyta's growthlings on her lair's real map: they come up where a player can walk to them, never in the void
// behind the walls (seen at 3228,9928 on a running server: she cannot be hurt while one lives, so the fight could
// not be finished).
const assert = require("node:assert/strict");
const { test } = require("node:test");
const { scenario } = require("./helpers/scenario.cjs");

test("wherever she stands, a growthling comes up on a tile the player can walk to", async (t) => {
  const { core, player } = await scenario(t, { at: [3218, 9936], seed: 1 });
  const { Location, PathFinder } = core;
  const { tilesNear } = require("../plugins/bosses/giantlairs/Bryophyta.GiantLairs");
  const reached = (x, y) => {
    const queue = player.getMovementQueue();
    PathFinder.calculateWalkRoute(player, x, y);
    return queue.hasRoute() && !queue.usedAlternativeRoute();
  };
  assert.equal(reached(3228, 9928), false, "the tile seen is out of reach");
  for (const [x, y] of [[3220, 9933], [3223, 9931], [3222, 9933], [3217, 9937]]) {
    const tiles = tilesNear({ getLocation: () => new Location(x, y, 0) }, { area: null });
    assert.ok(tiles.length > 40, `${tiles.length} tiles around ${x},${y}`);
    for (const tile of tiles) assert.ok(reached(tile.getX(), tile.getY()), `${tile.getX()},${tile.getY()} from ${x},${y}`);
  }
});
