// Two monsters fight one player at the same time where live's multiway_indicator was on, on the real map and with
// every plugin loaded. The zones themselves: multi-combat-zones.test.cjs.
const { before, after, test } = require("node:test");
const assert = require("node:assert/strict");
const world = require("./helpers/boss-world.cjs");

const DAGANNOTH = 2259; // Waterbirth Island, level 88

let core, api;
before(async () => { ({ core, api } = await world.start()); });
after(world.stop);

/** How many of two dagannoths beside a player on this tile come to fight them. */
function attackers(t, x, y, z) {
  core.RegionManager.loadMapFiles(x, y, true);
  const player = world.player(t, [x, y, z]);
  player.setHitpoints(99);
  const npcs = [];
  for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1], [2, 0], [-2, 0], [0, 2], [0, -2]]) {
    if (npcs.length === 2 || core.RegionManager.blocked(new core.Location(x + dx, y + dy, z), null)) continue;
    const npc = api.spawnNpc({ id: DAGANNOTH, x: x + dx, y: y + dy, z, wanderRadius: 0 });
    npc.__skipDefaultRespawn = true;
    npcs.push(npc);
  }
  t.after(() => npcs.forEach((npc) => core.World.getRemoveNPCQueue().push(npc)));
  assert.equal(npcs.length, 2);
  world.tick();
  for (const npc of npcs) npc.getCombat().attack(player);
  world.tick(8, () => { player.setHitpoints(99); });
  return npcs.filter((npc) => npc.getCombat().getTarget() === player).length;
}

// A recorded tile with room round it, single before, in each place that multi-combat-zones.test.cjs samples from the
// same recordings. Pyramid Plunder is only sampled there: the pyramid sends out a player who isn't in a game.
const PLACES = [
  ["Waterbirth Island Dungeon, the ladder room", 2545, 10146, 0],
  ["Waterbirth Island Dungeon, lower floors", 1808, 4365, 2],
  ["Ourania Cave", 3015, 5583, 0],
  ["Enchanted Valley", 3024, 4513, 0],
  ["Ghorrock Dungeon", 2910, 10317, 0],
  ["Ghorrock Prison", 3026, 6425, 0],
  ["the Scar", 2014, 6435, 0],
  ["the ruins before the Doom of Mokhaiotl's entrance", 1283, 9508, 1],
  ["Viyeldi caves", 2411, 4713, 0],
  ["Barbarian Village, the tower's first floor", 3096, 3432, 1],
  ["Genie's cave, Nardah", 3370, 9320, 0],
  ["Ice Troll Caves, the Ice Troll King's lair", 2385, 10258, 1],
  ["Forthos Dungeon, the temple", 1829, 9972, 0],
  ["the Abyssal Nexus, south-west chamber", 3006, 4786, 0],
  ["the Abyssal Nexus, south-east chamber", 3075, 4759, 0],
];
for (const [place, x, y, z] of PLACES) {
  test(`two monsters fight one player at once: ${place}`, (t) => assert.equal(attackers(t, x, y, z), 2));
}

test("and only one does where the indicator was off", (t) => assert.equal(attackers(t, 3070, 4765, 0), 1));
