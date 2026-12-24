// Run after `yarn build`: node --test tests/tourist-trap-native-stages.test.cjs
//
// desertrescue (varp 197) as five live playthroughs send it (rsprox 923978 ticks 4245-7081; 970705, 970707, 923641, 970021).
const assert = require("node:assert/strict");
const { before, after, test } = require("node:test");
const h = require("./quest-capture-harness.cjs");

const VARP = 197;
const ANA_IN_A_BARREL = 1842;

before(async () => {
  require("../plugins/skills/shootingstars/Noticeboard.ShootingStars").resetForTests(); // keeps the shared save file out of it
  h.key = "the_tourist_trap";
  await h.setup([[3274, 3028]]);
});
after(() => h.teardown());

test("each saved stage sends live's value", (t) => {
  const f = h.actor(t, { at: [3274, 3026, 0], done: [] });
  const sent = () => f.calls.findLast((c) => c.name === "sendConfig" && c.args[0] === VARP)?.args[1];
  const at = (stage) => { h.quest().setStage(f.player, stage); return sent(); };
  const own = [1, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15, 16, 17, 18];
  assert.deepEqual(own.map(at), own);
  assert.deepEqual([19, 20, 21, 22, 23, 24, 25, 26, 27].map((stage) => [stage, at(stage)]), [
    [19, 18], [20, 18], [21, 19], [22, 20], [23, 20], [24, 23], [25, 25], [26, 26], [27, 27],
  ]);
  f.player.getInventory().adds(ANA_IN_A_BARREL, 1);
  assert.equal(at(23), 21, "Ana found among the barrels again");
  assert.equal(at(24), 24, "Ana picked up beside the winch");
  assert.equal(at(30), 30);
});
