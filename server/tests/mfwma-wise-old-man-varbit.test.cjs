// Making Friends with My Arm takes Swan Song's varbit 2098 from 200 to 205 as the Wise Old Man is put in his coffin and to 210 as he
// leaves Weiss (RSProx 20261226T164607-dc3eca5, revision 243, t15402 and t18015). The cache hides him in Draynor (2109) from 205 to 209.
// Run after `yarn build`: node --test tests/mfwma-wise-old-man-varbit.test.cjs
const assert = require("node:assert/strict");
const { after, before, test } = require("node:test");
const h = require("./quest-capture-harness.cjs");

const SWANSONG = 2098, DRAYNOR_WISE_OLD_MAN = 2109;
const DRAYNOR = [3088, 3255, 0], WEISS = [2875, 3945, 0];
before(() => {
  h.key = "making_friends_with_my_arm";
  return h.setup([WEISS, DRAYNOR], { definitions: true });
});
after(() => h.teardown());

const swanSong = () => require("../plugins/quests/QuestRuntime").questNamed("Swan Song");
const sent = (f) => f.player.getPacketSender().getVarbit(SWANSONG);
const atHome = (value) => (h.core.CacheDefinitions.getNpc(DRAYNOR_WISE_OLD_MAN).transforms[value] ?? -1) !== -1;
function relog(f) {
  f.player.getPacketSender().sendVarbit(SWANSONG, 0);
  h.PM.emitPlayerLogin({ player: f.player, username: f.player.getUsername() });
  return sent(f);
}

test("the Wise Old Man leaves Draynor in his coffin and is home again once he has left Weiss", (t) => {
  const f = h.actor(t, { stage: 132, at: DRAYNOR, done: [] });
  swanSong().setStage(f.player, swanSong().completionValue);
  assert.equal(sent(f), 200);
  assert.equal(atHome(sent(f)), true);
  for (const [stage, value, home] of [[135, 205, false], [178, 205, false], [180, 205, false], [185, 210, true], [200, 210, true]]) {
    h.quest().setStage(f.player, stage);
    assert.equal(sent(f), value, `stage ${stage}`);
    assert.equal(atHome(value), home, `stage ${stage}`);
    assert.equal(relog(f), value, `stage ${stage}, after a login`);
  }
});

test("without Swan Song finished its own steps are sent", (t) => {
  const f = h.actor(t, { stage: 135, at: DRAYNOR, done: [] });
  swanSong().setStage(f.player, 80);
  assert.equal(sent(f), 80);
  h.quest().setStage(f.player, 140);
  assert.equal(sent(f), 80);
});
