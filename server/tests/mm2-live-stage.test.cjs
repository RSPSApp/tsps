// Run after `yarn build`: node --test tests/mm2-live-stage.test.cjs
//
// Monkey Madness II's saved stages against the varbit 5027 values the cache keys its people and objects on (Kruk's remains
// 28811 at 45, the crash site's Zooknock 1458 at 180/185/190) and Quest Helper its steps. Real Player, session and plugins.
const assert = require("node:assert/strict");
const { before, after, test } = require("node:test");
const h = require("./quest-capture-harness.cjs");

before(async () => {
  h.key = "monkey_madness_ii";
  await h.setup([[3222, 3218], [2478, 3456]], { definitions: true });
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

// Wiki (Assistant Le Smith): "replaced by Assistant Lori after starting Monkey Madness II". Both stand at the basket as
// multi-NPCs (4730 and 7179); who the player sees there is each one's transform.
test("one assistant stands at the Grand Tree's balloon: Le Smith until the quest starts, Lori from then on", async (t) => {
  const { stations } = require("../plugins/world/data/balloon-transport.json");
  const { ROUTES_ATTRIBUTE } = require("../plugins/world/balloontransport/Common.BalloonTransport");
  const route = 1 << stations.findIndex((station) => station.key === "gnome");
  const quest = h.quest(h.key);
  const actor = (stage, routes = route) => {
    const f = h.actor(t, { at: [2478, 3456, 0], stage, attributes: { [ROUTES_ATTRIBUTE]: routes }, done: ["enlightened_journey"] });
    f.placeholders = [4730, 7179].map((id, i) => h.spawn(f, id, [2479 + i, 3455, 0]));
    f.seen = () => f.placeholders.map((npc) => npc.getCurrentDefinition(f.player)?.getName?.()).filter((name) => /^Assistant/.test(name ?? ""));
    f.login = () => h.PM.emitPlayerLogin({ player: f.player, username: f.player.getUsername(), isNewAccount: false });
    f.login();
    return f;
  };
  const LE_SMITH = ["Assistant Le Smith"], LORI = ["Assistant Lori"];

  const f = actor(0);
  assert.deepEqual(f.seen(), LE_SMITH);
  quest.setStage(f.player, 5);
  assert.deepEqual(f.seen(), LORI, "as the quest starts");
  f.login();
  assert.deepEqual(f.seen(), LORI, "after a login during the quest");
  quest.setStage(f.player, 0);
  assert.deepEqual(f.seen(), LE_SMITH, "the quest reset");
  quest.complete(f.player, { scroll: false });
  assert.equal(quest.isComplete(f.player), true);
  assert.deepEqual(f.seen(), LORI, "completed at a stroke");
  f.login();
  assert.deepEqual(f.seen(), LORI, "after a login with the quest done");

  for (const stage of [100, 195]) assert.deepEqual(actor(stage).seen(), LORI, `a login at stage ${stage}`);
  const { openRoute } = require("../plugins/world/balloontransport/Common.BalloonTransport");
  const late = actor(195, 0);
  openRoute(late.player, { bit: route });
  assert.deepEqual(late.seen(), LORI, "the route opened after the quest");
});
