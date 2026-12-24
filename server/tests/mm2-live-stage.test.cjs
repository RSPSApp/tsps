// Run after `yarn build`: node --test tests/mm2-live-stage.test.cjs
//
// Monkey Madness II's saved stages against the varbit 5027 values the cache keys its people and objects on (Kruk's remains
// 28811 at 45, the crash site's Zooknock 1458 at 180/185/190) and Quest Helper its steps. Real Player, session and plugins.
const assert = require("node:assert/strict");
const { before, after, test } = require("node:test");
const h = require("./quest-capture-harness.cjs");

before(async () => {
  h.key = "monkey_madness_ii";
  await h.setup([[3222, 3218]]);
});
after(() => h.teardown());

test("each saved stage is sent as live's value for that point, with who has been beaten", (t) => {
  const table = [
    // saved, live, Kob beaten, Keef beaten
    [5, 5, 0, 0], [10, 5, 0, 0], [25, 6, 0, 0], [32, 7, 0, 0], [40, 9, 0, 0], [50, 10, 0, 0], [66, 45, 0, 0], [72, 60, 0, 0],
    [74, 62, 1, 0], [76, 65, 1, 1], [83, 80, 1, 1], [95, 100, 1, 1], [120, 130, 1, 1], [165, 180, 1, 1], [195, 195, 1, 1],
  ];
  for (const [stage, ...sent] of table) {
    const f = h.actor(t, { at: [3222, 3218, 0], stage, attributes: {}, done: [] });
    h.PM.emitPlayerLogin({ player: f.player, username: f.player.getUsername(), isNewAccount: false });
    assert.deepEqual([5027, 5035, 5034].map((id) => f.player.getPacketSender().getVarbit(id) ?? 0), sent, `saved ${stage}`);
    assert.equal(h.stage(f), stage);
  }
});
