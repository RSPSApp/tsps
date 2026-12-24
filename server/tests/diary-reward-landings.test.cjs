// Run after `yarn build`: node --test tests/diary-reward-landings.test.cjs
// Where the diary items' teleports land, against the tiles rsprox recordings have players land on. The whole
// world's own map decides which tiles are free. docs/diary-rewards.md, "Landing tiles seen".
const assert = require("node:assert/strict");
const { before, after, test } = require("node:test");
const World = require("./helpers/boss-world.cjs");
const Rewards = require("../plugins/items/diaryrewards/Common.DiaryRewards");

/** Rows of [y, x...], north to south. */
const RECORDED = {
  "kandarin-monastery": [
    [3223, 2605, 2606, 2607],
    [3222, 2606, 2607, 2608],
    [3221, 2604, 2605, 2606, 2607, 2608],
    [3220, 2604, 2606, 2608],
    [3219, 2604, 2605, 2606, 2607, 2608],
  ],
  "nardah-shrine": [[2929, 3424, 3425, 3428], [2928, 3424, 3425, 3427, 3428], [2926, 3426], [2925, 3426]],
  "mount-karuulm": [
    [3804, 1311], [3803, 1311], [3801, 1311], [3799, 1311], [3798, 1311, 1312],
    [3797, 1311, 1312], [3796, 1310, 1311, 1312], [3795, 1310, 1311, 1312],
  ],
  "burgh-de-rott": [[3232, 3480, 3481, 3482, 3483, 3484], [3231, 3482], [3230, 3480, 3481, 3484], [3229, 3481, 3482, 3483, 3484], [3228, 3481]],
  "rellekka": [[3674, 2644, 2645], [3673, 2643, 2645], [3672, 2643], [3670, 2647]],
  "slayer-master": [[2983, 2868, 2869, 2870], [2982, 2869], [2981, 2868]],
};
const AREA = { "kandarin-monastery": [2604, 3219, 2608, 3223], "nardah-shrine": [3424, 2925, 3428, 2929], "mount-karuulm": [1310, 3795, 1312, 3804] };

let core;
before(async () => { ({ core } = await World.start(Object.keys(RECORDED).map((key) => Rewards.DATA.destinations[key].tile))); });
after(() => World.stop());

/** Every tile the landing can pick: each pair of throws over a grid finer than any area. */
function landings(t, key) {
  const seen = new Set();
  const throws = [];
  t.mock.method(Math, "random", () => throws[random++ % 2]);
  let random = 0;
  for (let i = 0; i < 60; i++) {
    for (let j = 0; j < 60; j++) {
      [throws[0], throws[1], random] = [i / 60, j / 60, 0];
      const at = Rewards.landingTile(Rewards.DATA.destinations[key]);
      seen.add(`${at.getX()},${at.getY()}`);
    }
  }
  t.mock.restoreAll();
  return seen;
}

for (const [key, rows] of Object.entries(RECORDED)) {
  test(`${key}: every recorded landing can come up`, (t) => {
    const seen = landings(t, key);
    for (const [y, ...xs] of rows) for (const x of xs) assert.ok(seen.has(`${x},${y}`), `${x}, ${y}`);
  });
}

for (const [key, [west, south, east, north]] of Object.entries(AREA)) {
  test(`${key}: nothing outside the recorded area, and every tile walks to the others`, (t) => {
    const seen = landings(t, key);
    const { RegionManager: map } = core;
    const z = Rewards.DATA.destinations[key].tile[2];
    const from = Rewards.DATA.destinations[key].tile.slice(0, 2);
    const walked = new Set([from.join()]);
    for (const queue = [from]; queue.length;) {
      const [x, y] = queue.pop();
      for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
        const next = [x + dx, y + dy];
        if (walked.has(next.join()) || Math.abs(next[0] - from[0]) > 12 || Math.abs(next[1] - from[1]) > 12) continue;
        if (!map.canMove(new core.Location(x, y, z), new core.Location(...next, z), 1, 1, null)) continue;
        walked.add(next.join());
        queue.push(next);
      }
    }
    for (const at of seen) {
      const [x, y] = at.split(",").map(Number);
      assert.ok(x >= west && x <= east && y >= south && y <= north, `${at} is outside`);
      assert.ok(walked.has(at), `${at} is cut off`);
    }
  });
}
