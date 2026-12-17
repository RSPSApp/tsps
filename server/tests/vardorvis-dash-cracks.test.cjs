// Run after `yarn build`: node --test tests/vardorvis-dash-cracks.test.cjs
// Vardorvis' darting spikes crack a fixed trail (Wiki: "The layout of the cracks are always
// consistent"), not random tiles. Each case below is a captured dart: his south-west tile before and
// after it and the warning spotanims (2510) it sent, from the player's tile, as
// `node scripts/rsprox-vardorvis.mjs <transcript> --check` prints them; `--check` scores
// Dash.Vardorvis.crackTrail against every dart of rsprox 1156 and 3285.
const assert = require("node:assert/strict");
const { test } = require("node:test");
const Common = require("../plugins/bosses/vardorvis/Common.Vardorvis");
const Dash = require("../plugins/bosses/vardorvis/Dash.Vardorvis");

const sorted = (tiles) => tiles.map((t) => t.join(",")).sort();

const CAPTURED = [
  // Straight across, north, first dart of the dash: the player's own tile at 6.
  { at: "rsprox 1156 [26507]", start: [0, -2], land: [-1, 1], first: true,
    cracks: [[1, -2, 3], [-1, -1, 3], [0, 0, 6], [1, 1, 9], [-1, 2, 12]] },
  // The next dart, back south: the same sideways steps from his new start side, no middle tile.
  { at: "rsprox 1156 [26508]", start: [-1, 1], land: [0, -2], first: false,
    cracks: [[1, 2, 3], [-1, 1, 3], [1, -1, 9], [-1, -2, 12]] },
  // Straight across, west.
  { at: "rsprox 1156 [27705]", start: [1, -1], land: [-2, 0], first: true,
    cracks: [[2, 1, 3], [1, -1, 3], [0, 0, 6], [-1, 1, 9], [-2, -1, 12]] },
  // Round a corner, from the east to the south (also 26929, 27019, 27361).
  { at: "rsprox 1156 [26657]", start: [1, 0], land: [-1, -2], first: true,
    cracks: [[3, 1, 3], [0, 0, 6], [0, -1, 6], [0, -2, 9]] },
  // Round a corner, from the east to the north (also 1156 [28213]).
  { at: "rsprox 3285 [18993]", start: [1, -1], land: [-1, 1], first: true,
    cracks: [[3, -1, 3], [0, 0, 6], [0, 1, 6], [0, 2, 9]] },
];

for (const { at, start, land, first, cracks } of CAPTURED) {
  test(`a dart's cracks are the captured trail (${at})`, () => {
    assert.deepEqual(sorted(Dash.crackTrail(start, land, first)), sorted(cracks));
  });
}

/** A fight beside the arena's middle, the map at its source chunk so site tiles are world tiles. */
function fight(t, bossTile, hitpoints = 600) {
  const sent = [];
  const moves = [];
  const at = (x, y) => ({ getX: () => x, getY: () => y, getZ: () => 0 });
  Common.init({
    core: { Animation: class {}, Graphic: class {} },
    emitCustomEvent() {},
  });
  const { sourceChunkX, sourceChunkY } = Common.data.instance;
  const player = {
    getLocation: () => at(1129, 3418),
    getPacketSender: () => ({ sendGraphic: (gfx, tile) => sent.push([tile.x - 1129, tile.y - 3418, gfx.delay]), sendAreaSound() {} }),
  };
  let bossAt = at(...bossTile);
  const boss = {
    getLocation: () => bossAt,
    getMovementQueue: () => ({ reset() {} }),
    exactMove: (to) => { moves.push([to.x - 1129, to.y - 3418]); bossAt = at(to.x, to.y); },
    performAnimation() {}, setPositionToFace() {},
    getHitpoints: () => hitpoints,
  };
  const events = [];
  return {
    sent, moves, events,
    fight: {
      player, boss, awakened: false, tick: 0, alive: () => true,
      session: {
        area: { getBaseX: () => sourceChunkX * 8, getBaseY: () => sourceChunkY * 8 },
        tile: ([x, y]) => ({ x, y, z: 0 }),
      },
      at: (ticks, action) => events.push({ ticks, action }),
    },
  };
}

test("the dash's first dart lands across from him: north when he stands south of the player (rsprox 1156, 3285)", (t) => {
  const { fight: f, moves, sent } = fight(t, [1129, 3416]);
  Dash.start(f);
  assert.ok(moves[0][1] >= 1, `landed north of the player: ${moves[0]}`);
  assert.deepEqual(sorted(sent), sorted(Dash.crackTrail([0, -2], moves[0], true)));
});

test("the dash's first dart lands south when he stands north of the player", (t) => {
  const { fight: f, moves } = fight(t, [1129, 3419]);
  Dash.start(f);
  assert.ok(moves[0][1] <= -2, `landed south of the player: ${moves[0]}`);
});

test("from the east or west the first dart lands north or south", (t) => {
  for (const r of [0.1, 0.9]) {
    t.mock.method(Math, "random", () => r);
    const { fight: f, moves } = fight(t, [1130, 3418]);
    Dash.start(f);
    assert.ok(moves[0][1] >= 1 || moves[0][1] <= -2, `landed north or south: ${moves[0]}`);
    t.mock.restoreAll();
  }
});

test("below 130 hitpoints the third dart cracks random spots of the 5x5 at 6, not the first dart's trail (Wiki; rsprox 3285 [18805])", (t) => {
  for (let run = 0; run < 20; run++) {
    const { fight: f, moves, sent, events } = fight(t, [1129, 3416], 100);
    Dash.start(f);
    const first = sent.length;
    // The later darts, in order: the dash queues them 1 and 2 ticks on.
    const [secondDart, thirdDart] = events.filter((e) => e.ticks === 1 || e.ticks === 2);
    secondDart.action();
    const second = sent.length;
    thirdDart.action();
    assert.equal(moves.length, 3, "three darts below 130");
    assert.deepEqual(sorted(sent.slice(first, second)), sorted(Dash.crackTrail(moves[0], moves[1], false)), "the second dart keeps the trail");
    const third = sent.slice(second);
    assert.ok(third.length >= 2 && third.length <= 3, `2 or 3 cracks: ${third.length}`);
    for (const [dx, dy, delay] of third) {
      assert.ok(Math.abs(dx) <= 2 && Math.abs(dy) <= 2, `in the 5x5 round the player: ${dx},${dy}`);
      assert.ok(dx || dy, "never the player's own tile (Wiki: only the first dart cracks under them)");
      assert.equal(delay, 6);
    }
  }
});
