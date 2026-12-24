// Run after `yarn build`: node --test tests/the-feud.test.cjs
// The Feud's data and saves: the journal's pages as recording 243/930113 (revision 243) read them, the varbits each stage
// implies, and saves from the plugin's old stage numbering.
const assert = require("node:assert/strict");
const { test } = require("node:test");
const { buildJournal, pageOf, RECORDED } = require("../plugins/quests/thefeud/Journal.TheFeud");
const { createState, derived, STAGE, VARBIT, FIELDS, LEGACY, SAVE_VERSION_ATTRIBUTE } = require("../plugins/quests/thefeud/State.TheFeud");

test("every journal page the recording opened, line for line", () => {
  assert.ok(RECORDED.length >= 20);
  for (const { stage, facts, lines } of RECORDED) assert.deepEqual(pageOf(stage, facts ?? {}), lines, `stage ${stage}`);
});

test("the journal reads at every stage, and ends with QUEST COMPLETE!", () => {
  for (let stage = 0; stage <= STAGE.COMPLETE; stage++) {
    const lines = buildJournal(stage, {});
    assert.ok(lines.length > 0, `stage ${stage}`);
    assert.ok(lines.every((line) => typeof line === "string" && !line.includes("@qj_")), `stage ${stage}`);
  }
  assert.match(buildJournal(STAGE.COMPLETE).at(-1), /QUEST COMPLETE!/);
});

test("the leaders and the mayor show by stage", () => {
  const at = (stage, villager = 0) => new Map(derived(stage, villager));
  assert.equal(at(22).get(VARBIT.BOSS_VIS), 0);
  assert.deepEqual([23, 24, 25].map((stage) => at(stage).get(VARBIT.BOSS_VIS)), [1, 1, 0]); // t4488, t4658
  assert.equal(at(25, 0).get(VARBIT.BANDIT_BOSS_VIS), 0);
  assert.equal(at(25, 1).get(VARBIT.BANDIT_BOSS_VIS), 1); // t4827
  assert.equal(at(27, 2).get(VARBIT.BANDIT_BOSS_VIS), 0); // t5398
  assert.deepEqual([6, 7, 8, 9].map((stage) => at(stage).get(VARBIT.NPC_MULTI)), [0, 1, 1, 2]); // t1897, t1979
  assert.equal(at(28, 2).get(VARBIT.MAYOR_MULTIVAR), 1); // t5925
});

function save(stage, legacy = {}) {
  const attributes = new Map(Object.entries({ "quest.the_feud.stage": stage, ...legacy }));
  const player = { getAttribute: (key) => attributes.get(key), setAttribute: (key, value) => attributes.set(key, value),
    getPacketSender: () => ({ sendVarbit() {} }) };
  const quest = { key: "the_feud", getStage: () => attributes.get("quest.the_feud.stage") ?? 0 };
  const state = createState({}, () => quest);
  state.migrate(player);
  return { state, player, stage: () => quest.getStage(), field: (name) => state.get(player, name), attributes };
}

test("an old save moves to live's stages once", () => {
  // Old stage -> live's, with the flags that said a fight was won.
  const moves = [[0, 0], [1, 1], [7, 7], [8, 9], [10, 11], [13, 14], [17, 16], [18, 17], [20, 22], [22, 23], [23, 24], [24, 24], [25, 25], [26, 26], [27, 27], [28, 28]];
  for (const [old, live] of moves) {
    const moved = save(old);
    assert.equal(moved.stage(), live, `old ${old}`);
    moved.state.migrate(moved.player);
    assert.equal(moved.stage(), live, `old ${old}, twice`);
  }
  const halfway = save(2, { [LEGACY.GANGS]: 1 });
  assert.equal(halfway.field("talkGangs"), 2, "the two gangs' bits are the other way round on live");
  const done = save(28);
  assert.equal(done.field("aliMoney"), 1, "paid already: the 500 coins are not given again");
  for (const key of Object.values(LEGACY)) assert.equal(done.attributes.get(key), undefined);
  assert.equal(done.attributes.get(SAVE_VERSION_ATTRIBUTE), 2);
  assert.ok(Object.values(FIELDS).every(({ attribute }) => attribute.startsWith("the-feud:")));
});
