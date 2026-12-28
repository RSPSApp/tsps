// Run after `yarn build`: node --test tests/boss-minion-tiles.test.cjs
//
// Minions on their lair's real map come up where a player can walk to them, never in the void behind the walls or a
// niche in them. Both were seen on a running fight: Bryophyta cannot be hurt while a growthling lives (one stood at
// 3228,9928), and a spawn of Sarachnis at 1850,9911 could not be reached with a melee weapon.
const assert = require("node:assert/strict");
const { test } = require("node:test");
const { scenario } = require("./helpers/scenario.cjs");

const walker = (PathFinder, player) => (x, y) => {
  const queue = player.getMovementQueue();
  PathFinder.calculateWalkRoute(player, x, y);
  return queue.hasRoute() && !queue.usedAlternativeRoute();
};

test("wherever Bryophyta stands, a growthling comes up on a tile the player can walk to", async (t) => {
  const { core, player } = await scenario(t, { at: [3218, 9936], seed: 1 });
  const { Location, PathFinder } = core;
  const { tilesNear } = require("../plugins/bosses/giantlairs/Bryophyta.GiantLairs");
  const reached = walker(PathFinder, player);
  assert.equal(reached(3228, 9928), false, "the tile seen is out of reach");
  for (const [x, y] of [[3220, 9933], [3223, 9931], [3222, 9933], [3217, 9937]]) {
    const tiles = tilesNear({ getLocation: () => new Location(x, y, 0) }, { area: null });
    assert.ok(tiles.length > 40, `${tiles.length} tiles around ${x},${y}`);
    for (const tile of tiles) assert.ok(reached(tile.getX(), tile.getY()), `${tile.getX()},${tile.getY()} from ${x},${y}`);
  }
});

test("a spawn of Sarachnis comes up on a tile the player can walk to", async (t) => {
  const { core, player } = await scenario(t, { at: [1842, 9905], seed: 1 });
  const { spawnTiles } = require("../plugins/bosses/sarachnis/Fight.Sarachnis");
  const reached = walker(core.PathFinder, player);
  const tiles = spawnTiles().filter((tile) => tile.getX() !== 1842 || tile.getY() !== 9905);
  for (const niche of [1850, 1844, 1833]) assert.equal(reached(niche, 9911), false, `${niche},9911 is out of reach`);
  assert.ok(tiles.length > 250, `${tiles.length} tiles`);
  for (const tile of tiles) assert.ok(reached(tile.getX(), tile.getY()), `${tile.getX()},${tile.getY()}`);
});
