// Run after `yarn build`: node --test tests/vardorvis-axe-reach.test.cjs
// The cut's tile runs behind the drawn axe (main game capture): 1 tile out from the tendril's spot
// on the throw tick, then 2, 4, 6, 8, 9. So a tendril's spot and the edge in front of it are cut.
const assert = require("node:assert/strict");
const { test } = require("node:test");
const Common = require("../plugins/bosses/vardorvis/Common.Vardorvis");
const Axes = require("../plugins/bosses/vardorvis/Axes.Vardorvis");

let cutTicks = [];
let tick = 0;

/** One west-middle axe thrown at a player standing at (x, 3418); the ticks on which it cuts. */
function cuts(x) {
  Common.init({ core: { Animation: class {} }, removeNpc() {}, emitCustomEvent() {} });
  cutTicks = [];
  const { sourceChunkX, sourceChunkY } = Common.data.instance;
  const fight = {
    player: {
      getHitpoints: () => 99,
      getLocation: () => ({ getX: () => x, getY: () => 3418 }),
      getPacketSender: () => ({ sendSoundEffect() {} }),
    },
    session: {
      area: { getBaseX: () => sourceChunkX * 8, getBaseY: () => sourceChunkY * 8 },
      tile: ([tx, ty]) => ({ tx, ty }),
    },
    axes: [{
      anchor: [1123, 3417], at: [1125, 3417], dx: 1, dy: 0, tick: 0, step: 0, held: true, struck: new Set(),
      npc: { isRegistered: () => true, exactMove() {}, performAnimation() {}, getLocation: () => ({}) },
    }],
  };
  for (tick = 0; tick < 8; tick++) Axes.process(fight);
  return cutTicks;
}

test("each tile across the floor is cut on the captured tick", (t) => {
  t.mock.method(Common, "strike", () => cutTicks.push(tick));
  const first = { 1124: 0, 1125: 0, 1126: 0, 1127: 1, 1128: 2, 1129: 2, 1130: 3, 1131: 3, 1132: 4, 1133: 4, 1134: 5 };
  for (const [x, due] of Object.entries(first)) assert.deepEqual(cuts(Number(x)), [due], `x ${x}`);
});

test("awakened, the rise cut reaches one tile further in than the tendril's spot", (t) => {
  Common.init({ core: { Animation: class {} }, removeNpc() {}, emitCustomEvent() {} });
  t.mock.method(Common, "shuffle", list => list);
  let cutCount = 0;
  t.mock.method(Common, "strike", () => cutCount++);
  const { sourceChunkX, sourceChunkY } = Common.data.instance;
  // (1124, 3415) with the south-west tendril at (1123, 3412): live cuts it as they rise.
  const fight = {
    awakened: true,
    boss: { getHitpoints: () => 1400 },
    player: {
      getHitpoints: () => 99,
      getLocation: () => ({ getX: () => 1124, getY: () => 3415 }),
      getPacketSender: () => ({ sendSoundEffect() {} }),
    },
    session: {
      area: { getBaseX: () => sourceChunkX * 8, getBaseY: () => sourceChunkY * 8 },
      tile: ([tx, ty]) => ({ tx, ty }),
      spawn: () => ({ isRegistered: () => true, performAnimation() {} }),
    },
    at() {},
  };
  const anchors = Common.data.axes.anchors;
  Common.data.axes.anchors = [[1123, 3412]];
  try {
    Axes.throwSet(fight);
  } finally {
    Common.data.axes.anchors = anchors;
  }
  assert.equal(cutCount, 1);
});
