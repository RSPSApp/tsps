// Run after `yarn build`: node --test tests/boss-fighter-forgotten-four.test.cjs
//
// What the boss_fighter goes by against Desert Treasure II's bosses. The whole fights and the trips to them are in
// boss-fighter-bosses.test.cjs.
const assert = require("node:assert/strict");
const { test } = require("node:test");
const { DataServer } = require("../plugins/player-sdk/data/DataServer.PlayerSdk");
const Cues = require("../plugins/bots/bot-scripts/boss-fighter/Cues.BotScripts");
const Fight = require("../plugins/bots/bot-scripts/boss-fighter/Fight.BotScripts");

const SHARP = { reactionTicks: [0, 0], mistakePercent: 0 };
const never = () => 0.999;
const seen = (tick) => ({ tick, myIndex: 1, projectiles: [], graphics: [], me: { x: 1129, y: 3414, z: 0 } });

test("Vardorvis: each axe's lane is where the axe goes, on the ticks it is there", () => {
  const boss = { ...DataServer.bossFight("Vardorvis"), size: 2 };
  const { axes } = require("../plugins/bosses/data/vardorvis.json");
  const [tendril] = Object.keys(boss.sweeps).map(Number);
  for (const [x, y] of axes.anchors) {
    const memory = Cues.newMemory();
    Cues.remember(memory, boss, { ...seen(100), sweepers: [{ index: 7, id: tendril, x, y }] }, SHARP, never);
    const [dx, dy] = [Math.sign(axes.centre[0] - (x + 1)), Math.sign(axes.centre[1] - (y + 1))];
    const at = [x + dx * axes.inset, y + dy * axes.inset];
    [0, ...axes.steps].forEach((step, after) => {
      at[0] += dx * step;
      at[1] += dy * step;
      const lands = Cues.landsOnIn(memory, { x: at[0] + 1, y: at[1] + 1 }, 100);
      assert.ok(lands !== null && lands <= axes.throwTicks + after, `${x},${y}: under the axe ${after} ticks after the throw`);
    });
    const over = 100 + axes.throwTicks + axes.steps.length + 2;
    Cues.remember(memory, boss, seen(over), SHARP, never);
    assert.equal(Cues.landsOnIn(memory, { x: at[0] + 1, y: at[1] + 1 }, over), null, "gone once it is through");
  }
  // One straight up the middle leaves both sides of its lane open.
  const memory = Cues.newMemory();
  Cues.remember(memory, boss, { ...seen(100), sweepers: [{ index: 7, id: tendril, x: 1128, y: 3412 }] }, SHARP, never);
  assert.equal(Cues.landsOnIn(memory, { x: 1127, y: 3416 }, 100), null);
  assert.equal(Cues.landsOnIn(memory, { x: 1131, y: 3416 }, 100), null);
});

test("Vardorvis: held in his tendrils it clicks away the spores that still stand, two a tick", () => {
  const boss = DataServer.bossFight("Vardorvis");
  const { interface: group, components } = boss.struggle;
  const clicks = [];
  let standing = 0;
  const sdk = { client: {
    read: { isInterfaceOpen: (id) => id === group && standing > 0, getVarp: () => standing },
    write: { clickComponent: (id) => clicks.push(id & 0xffff) },
  } };
  const visit = {};
  const skill = { reactionTicks: [1, 1] };
  assert.equal(Fight.struggle(sdk, boss, visit, 99, skill, never), false, "free: it fights on");
  standing = 0b1111;
  assert.equal(Fight.struggle(sdk, boss, visit, 100, skill, never), true);
  assert.deepEqual(clicks, [], "it takes a moment to notice");
  Fight.struggle(sdk, boss, visit, 101, skill, never);
  standing = 0b1100;
  Fight.struggle(sdk, boss, visit, 102, skill, never);
  assert.deepEqual(clicks, components.slice(0, 4));
});

test("a teleport item's menu: picks the lair's place", () => {
  const { teleport } = DataServer.bossFight("Vardorvis");
  const picked = [];
  const sdk = (options) => ({ client: { read: { getDialog: () => options && { options } }, write: { clickDialog: (index) => picked.push(index) } } });
  assert.equal(Fight.pickTeleport(sdk(null), { teleport }), false);
  assert.equal(Fight.pickTeleport(sdk(["The Scar", "The Stranglewood"]), { teleport }), true);
  assert.equal(Fight.pickTeleport(sdk(["The Stranglewood"]), { teleport: { item: "Barrows teleport" } }), false, "one that goes to one place asks nothing");
  assert.deepEqual(picked, [1]);
});
