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

test("Assistant Le Smith at the Grand Tree balloon is replaced by Assistant Lori once Monkey Madness II starts (Wiki: Assistant Le Smith)", (t) => {
  const stations = require("../plugins/world/data/balloon-transport.json").stations;
  const gnomeRoute = 1 << stations.findIndex((station) => station.key === "gnome");
  const varbits = (player) => [2870, 5032].map((id) => player.getPacketSender().getVarbit(id) ?? 0);

  const before = h.actor(t, { at: [3222, 3218, 0], stage: 0, attributes: { "balloon-transport:routes": gnomeRoute }, done: [] });
  h.PM.emitPlayerLogin({ player: before.player, username: before.player.getUsername(), isNewAccount: false });
  assert.deepEqual(varbits(before.player), [1, 1], "route open before the quest: the Grand Tree basket and Le Smith");

  const started = h.actor(t, { at: [3222, 3218, 0], stage: 5, attributes: { "balloon-transport:routes": gnomeRoute }, done: [] });
  h.PM.emitPlayerLogin({ player: started.player, username: started.player.getUsername(), isNewAccount: false });
  assert.deepEqual(varbits(started.player), [1, 0], "started: the route stays open and Le Smith's placeholder is hidden; Lori's 7179 follows mm2_progress 5");

  h.quest("monkey_madness_ii").setStage(before.player, 5);
  assert.deepEqual(varbits(before.player), [1, 0], "starting the quest clears Le Smith at once");
});
