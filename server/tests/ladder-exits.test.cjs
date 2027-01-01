// Ways up that end beside the hole they come out of, as recorded: rsprox 1625 and 3275 (Varrock Sewers), 2951 and 1858
// (Crandor), 1757 and two of rsprox.com, ba7ba008e2e84947a5ee401cb30b2ea4 and d251ec96c8b642439e72bbc663bae3c8 (Kalphite
// Lair). Real clicks from every open tile beside each, where the way down lands among them, with every plugin loaded.
const { before, after, test } = require("node:test");
const assert = require("node:assert/strict");
const world = require("./helpers/boss-world.cjs");
const { ObjectActionPacketListener } = require("../dist/net/packet/impl/ObjectActionPacketListener");

let core;
before(async () => { ({ core } = await world.start()); });
after(world.stop);

for (const [name, id, [objectX, objectY, level], sides, exit] of [
  ["the ladder of the Varrock Sewers", 11806, [3237, 9858, 0], [[3237, 9858], [3237, 9859], [3236, 9858], [3237, 9857]], [3236, 3458, 0]],
  ["the climbing rope to Crandor", 25213, [2833, 9657, 0], [[2833, 9658], [2834, 9657], [2833, 9656], [2832, 9657]], [2834, 3258, 0]],
  ["the rope out of the Kalphite Lair", 3829, [3483, 9510, 2], [[3483, 9510], [3484, 9510], [3483, 9509]], [3226, 3108, 0]],
]) {
  test(`${name} comes out beside the hole, on open ground`, (t) => {
    core.RegionManager.loadMapFiles(objectX, objectY, true);
    core.RegionManager.loadMapFiles(exit[0], exit[1], true);
    assert.equal(core.RegionManager.blocked(new core.Location(...exit), null), false);
    for (const [x, y] of sides) {
      assert.equal(core.RegionManager.blocked(new core.Location(x, y, level), null), false, `${x},${y} is open`);
      const player = world.player(t, [x, y, level]);
      world.tick(2);
      new ObjectActionPacketListener().executeAction(player, id, objectX, objectY, 1);
      const at = () => [player.getLocation().getX(), player.getLocation().getY(), player.getLocation().getZ()];
      assert.ok(world.until(() => Math.abs(at()[1] - y) > 1000, 10), `up from ${x},${y}`);
      assert.deepEqual(at(), exit, `from ${x},${y}`);
    }
  });
}
