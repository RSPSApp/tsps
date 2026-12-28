// Run after `yarn build`: node --test tests/vardorvis-dash-cracks.test.cjs
// Vardorvis' darting spikes crack a fixed trail (Wiki: "The layout of the cracks are always
// consistent"), not random tiles. Each case below is a captured dart: his south-west tile before and
// after it and the warning spotanims (2510) it sent, from the player's tile, as
// `node scripts/rsprox-vardorvis.mjs <transcript> --check` prints them; `--check` scores
// Dash.Vardorvis.crackTrail against every dart of a transcript.
const assert = require("node:assert/strict");
const { test } = require("node:test");
const Common = require("../plugins/bosses/vardorvis/Common.Vardorvis");
const Dash = require("../plugins/bosses/vardorvis/Dash.Vardorvis");

const sorted = (tiles) => tiles.map((t) => t.join(",")).sort();

const CAPTURED = [
  // Straight across, north.
  { at: "rsprox 1156 [26507]", start: [0, -2], land: [-1, 1],
    cracks: [[1, -2, 3], [-1, -1, 3], [0, 0, 6], [1, 1, 9], [-1, 2, 12]] },
  // Straight across, west.
  { at: "rsprox 1156 [27705]", start: [1, -1], land: [-2, 0],
    cracks: [[2, 1, 3], [1, -1, 3], [0, 0, 6], [-1, 1, 9], [-2, -1, 12]] },
  // Round a corner, from the east to the south (also 26929, 27019, 27361).
  { at: "rsprox 1156 [26657]", start: [1, 0], land: [-1, -2],
    cracks: [[3, 1, 3], [0, 0, 6], [0, -1, 6], [0, -2, 9]] },
  // Round a corner, from the east to the north (also 1156 [28213]).
  { at: "rsprox 3285 [18993]", start: [1, -1], land: [-1, 1],
    cracks: [[3, -1, 3], [0, 0, 6], [0, 1, 6], [0, 2, 9]] },
  // Round a corner, to the west: the column is the one nearer the player.
  { at: "live recording, north to west", start: [0, 1], land: [-2, -1],
    cracks: [[2, 2, 3], [-1, 1, 6], [-1, 0, 6], [-1, -1, 9]] },
  { at: "live recording, south to west", start: [0, -2], land: [-2, 0],
    cracks: [[2, -2, 3], [-1, -1, 6], [-1, 0, 6], [-1, 1, 9]] },
  // From the north to the east the trail slants (also from the north-east of him).
  { at: "rsprox 1156 [28239]", start: [-1, 1], land: [1, -1],
    cracks: [[-1, 1, 3], [0, 2, 3], [1, 0, 6], [3, -1, 12]] },
];

for (const { at, start, land, cracks } of CAPTURED) {
  test(`a dart's cracks are the captured trail (${at})`, () => {
    assert.deepEqual(sorted(Dash.crackTrail(start, land)), sorted(cracks));
  });
}

test("a later straight dart adds cracks in the middle rows, at that row's delay", () => {
  const trail = Dash.crackTrail([-1, 1], [0, -2]);
  for (let i = 0; i < 200; i++) {
    const extra = Dash.extraCracks([-1, 1], [0, -2], 3);
    assert.equal(extra.length, 3);
    for (const [x, y, delay] of extra) {
      assert.ok(Math.abs(y) <= 1 && Math.abs(x) <= 2, `${x},${y}`);
      assert.equal(delay, trail.find((tile) => tile[1] === y)[2]);
      assert.ok(!trail.some((tile) => tile[0] === x && tile[1] === y), "not a tile of the trail");
    }
  }
  assert.deepEqual(Dash.extraCracks([1, 0], [-1, -2], 1), []);
});

test("the dash without cracks lands him across the player from where he stood", () => {
  for (const [bossTile, landed] of [[[1129, 3421], (y) => y <= -2], [[1129, 3414], (y) => y >= 1]]) {
    const { fight: f, moves, sent, sounds } = fight(undefined, bossTile);
    assert.equal(Dash.catchUp(f), true);
    assert.ok(landed(moves[0][1]), `${moves[0]}`);
    assert.deepEqual(sent, []);
    assert.deepEqual(sounds, [], "the catch-up dash is silent");
  }
});

test("a dart that changes sides plays 7154 at the player's tile; darts in place do not (rsprox 1703, 1156)", () => {
  const cross = fight(undefined, [1129, 3416]);
  Dash.start(cross.fight);
  assert.deepEqual(cross.sounds, [[7154, 1129, 3418, 0, 1, 0, 10]]);
  const place = fight(undefined, [1125, 3417], 100);
  place.fight.player.getLocation = () => ({ getX: () => 1124, getY: () => 3418, getZ: () => 0 });
  Dash.start(place.fight);
  assert.deepEqual(place.sounds, []);
});

test("a later dart does not crack a tile an earlier dart of the dash cracked", (t) => {
  const { fight: f, sent, events } = fight(t, [1129, 3416], 400);
  Dash.start(f);
  const first = sent.length;
  events.filter((event) => event.ticks === 1).forEach((event) => event.action());
  const tiles = sent.map(([x, y]) => `${x},${y}`);
  assert.ok(sent.length > first, "the second dart cracked something");
  assert.equal(new Set(tiles).size, tiles.length);
});

/** A fight beside the arena's middle, the map at its source chunk so site tiles are world tiles. */
function fight(t, bossTile, hitpoints = 600) {
  const sent = [];
  const moves = [];
  const sounds = [];
  const at = (x, y) => ({ getX: () => x, getY: () => y, getZ: () => 0 });
  Common.init({
    core: { Animation: class {}, Graphic: class {} },
    emitCustomEvent() {},
  });
  const { sourceChunkX, sourceChunkY } = Common.data.instance;
  const player = {
    getLocation: () => at(1129, 3418),
    getPacketSender: () => ({ sendGraphic: (gfx, tile) => sent.push([tile.x - 1129, tile.y - 3418, gfx.delay]), sendAreaSound: (...args) => sounds.push(args) }),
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
    sent, moves, sounds, events,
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
  assert.deepEqual(sorted(sent), sorted(Dash.crackTrail([0, -2], moves[0])));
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

test("below 130 hitpoints the third dart follows its trail past the cracked tiles, with extras (live recording)", (t) => {
  const { fight: f, moves, sent, events } = fight(t, [1129, 3416], 100);
  Dash.start(f);
  for (const { action } of events.filter((event) => event.ticks === 1 || event.ticks === 2)) action();
  assert.equal(moves.length, 3, "three darts below 130");
  assert.equal(new Set(sent.map(([x, y]) => `${x},${y}`)).size, sent.length, "no tile cracked twice");
});

// Arena tiles below: the ritual site's own; the fight()'s helpers count from 1129,3418.
// Captured (the main game): the player on an edge tile between two pillars, him in front.
for (const [edge, player, boss, crack] of [
  ["west", [1124, 3418], [1125, 3417], [1, 0]],
  ["east", [1134, 3418], [1132, 3417], [-1, 0]],
  ["north", [1129, 3423], [1128, 3421], [0, -1]],
  ["south", [1129, 3413], [1129, 3414], [0, 1]],
]) {
  test(`between the ${edge} pillars he stays on his side: one crack beside the player, then none`, () => {
    for (let i = 0; i < 20; i++) {
      const { fight: f, sent, events } = fight(undefined, boss, 100);
      f.player.getLocation = () => ({ getX: () => player[0], getY: () => player[1], getZ: () => 0 });
      Dash.start(f);
      for (const { action } of events.filter((event) => event.ticks < 3)) action();
      assert.deepEqual(sent, [[player[0] - 1129 + crack[0], player[1] - 3418 + crack[1], 0]]);
    }
  });
}

test("he never lands on, or cracks, one of the floor's eight pillars", () => {
  const pillars = Common.data.barrier.pillars;
  assert.equal(pillars.length, 8);
  // Every tile inside the edge ring, many dashes each: the landing's 2x2 and the cracks stay clear.
  for (let px = 1125; px <= 1133; px++) {
    for (let py = 3414; py <= 3422; py++) {
      for (let i = 0; i < 20; i++) {
        const { fight: f, moves, sent, events } = fight(undefined, [px, py + 1], 100);
        f.player.getLocation = () => ({ getX: () => px, getY: () => py, getZ: () => 0 });
        Dash.start(f);
        for (const { action } of events.filter((event) => event.ticks < 3)) action();
        for (const [dx, dy] of moves) {
          for (const [x, y] of pillars) {
            const [lx, ly] = [dx + 1129, dy + 3418];
            assert.ok(!(x >= lx && x <= lx + 1 && y >= ly && y <= ly + 1), `landed ${lx},${ly} on a pillar`);
          }
        }
        for (const [dx, dy] of sent) assert.ok(!pillars.some(([x, y]) => x === dx + 1129 && y === dy + 3418));
      }
    }
  }
});
