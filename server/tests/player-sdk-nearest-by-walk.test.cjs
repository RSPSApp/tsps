// Run: node --test tests/player-sdk-nearest-by-walk.test.cjs
//
// A named loc target ("Tree") resolves to the one the player reaches by the shortest walk, not the nearest in a straight
// line: a tree just over a wall is near on the map but a long way round (seen with gather in Lumbridge castle's garden).
// Run against a stand-in SDK whose world has a wall: the tree 3 tiles east is behind it (a 40-tile walk), the one 5 tiles
// north is in the open.
const assert = require("node:assert/strict");
const { clientOf } = require("./helpers/client-fake.cjs");
const { test } = require("node:test");
require("../dist/Server").Server.installProductionPathResolver();
const { PlayerActions } = require("../plugins/player-sdk/runtime/PlayerActions.PlayerSdk");

const ME = { x: 100, y: 100, z: 0 };
const BEHIND_WALL = { id: 1278, name: "Tree", x: 103, y: 100, z: 0, options: ["Chop down"], distance: 3 };
const IN_THE_OPEN = { id: 1278, name: "Tree", x: 100, y: 105, z: 0, options: ["Chop down"], distance: 5 };
const OAK = { id: 10820, name: "Oak tree", x: 101, y: 101, z: 0, options: ["Chop down"], distance: 1 };
const STUMP = { id: 1342, name: "Tree stump", x: 99, y: 100, z: 0, options: [], distance: 1 };

function sdk(locs, walks) {
  let tick = 0;
  const clicks = [];
  const read = {
    tick: () => tick,
    getPlayer: () => ({ ...ME, busy: [], open: null }),
    getInventory: () => [],
    getSkills: () => [{ experience: 0 }],
    getNearbyLocs: () => locs,
    findNearbyLoc: (pattern, { option } = {}) => locs
      .filter((loc) => loc.name.toLowerCase().includes(String(pattern).toLowerCase()))
      .filter((loc) => !option || loc.options.includes(option))
      .sort((a, b) => a.name.length - b.name.length || a.distance - b.distance)[0] ?? null,
  };
  const queries = {
    findPath: (x, y) => {
      const tiles = walks.get(`${x},${y}`);
      return tiles === undefined ? { result: "no-route", waypoints: [] } : { result: "planned", tiles, waypoints: [{ x, y, z: 0 }] };
    },
  };
  const write = { interactLoc: (x, y, id, option) => clicks.push(`${option} ${id} at ${x},${y}`) };
  const actions = { waitForTicks: async () => { tick += 1; } };
  return clientOf({ core: {}, read, queries, write, actions, clicks });
}

/** What gather clicks for "Tree", through PlayerActions' real target resolution. */
async function chops(locs, walks) {
  const s = sdk(locs, walks);
  await new PlayerActions(s).gather("Tree", "Chop down", { timeoutTicks: 3 });
  return s.clicks;
}

test("a named loc is the one with the shortest walk, not the nearest over a wall", async () => {
  assert.deepEqual(await chops([BEHIND_WALL, IN_THE_OPEN, OAK, STUMP], new Map([["103,100", 40], ["100,105", 4], ["101,101", 0], ["99,100", 0]])),
    ["Chop down 1278 at 100,105"]);
});

test("the straight-line nearest is kept when it is also the shortest walk, and an unreachable one is passed over", async () => {
  assert.deepEqual(await chops([BEHIND_WALL, IN_THE_OPEN], new Map([["103,100", 2], ["100,105", 4]])), ["Chop down 1278 at 103,100"]);
  assert.deepEqual(await chops([BEHIND_WALL, IN_THE_OPEN], new Map([["100,105", 4]])), ["Chop down 1278 at 100,105"]);
});

test("a name matches as before: the exact name wins over a longer one, a stump without the option is never picked", async () => {
  assert.deepEqual(await chops([OAK, STUMP, IN_THE_OPEN], new Map([["101,101", 0], ["99,100", 0], ["100,105", 4]])), ["Chop down 1278 at 100,105"]);
  assert.deepEqual(await chops([STUMP], new Map([["99,100", 0]])), []);
});
