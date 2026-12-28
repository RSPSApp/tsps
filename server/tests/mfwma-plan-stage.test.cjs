// Making Friends with My Arm, varbit 6528 once Mother has heard the offers: Quest Helper has 85 to 105 for My Arm outside her hall and 110 and
// 115 for the Wise Old Man. The plan told, the quest stayed at 85, so its guide sent the player back to My Arm, who only asks again.
// Run after `yarn build`: node --test tests/mfwma-plan-stage.test.cjs
const assert = require("node:assert/strict");
const { after, before, test } = require("node:test");
const h = require("./quest-capture-harness.cjs");

h.key = "making_friends_with_my_arm";
const WEISS = [2875, 3945, 0], DRAYNOR = [3088, 3255, 0], MY_ARM = 742;
before(() => h.setup([WEISS, DRAYNOR], { definitions: true }));
after(() => h.teardown());

const beside = ([x, y, z]) => [x + 1, y, z];

for (const [who, id] of [["My Arm", MY_ARM], ["Snowflake", 8432]]) {
  test(`talking the plan over with ${who} sends the player on to the Wise Old Man`, async (t) => {
    const f = h.actor(t, { stage: 85, at: WEISS, done: [] });
    const said = await h.converse(f, () => h.talk(f, h.spawn(f, id, beside(WEISS))));
    assert.match(said.join("\n"), /Odd Mushroom, why are you here with us\?/);
    assert.equal(h.stage(f), 110);
  });
}

test("asking the Wise Old Man is the stage after the plan", async (t) => {
  const f = h.actor(t, { stage: 110, at: DRAYNOR, done: [] });
  await h.talk(f, h.spawn(f, h.core.NpcIdentifiers.WISE_OLD_MAN, beside(DRAYNOR)));
  assert.equal(h.stage(f), 115);
});

test("a player who had heard the plan before this is sent on by hearing it once more", async (t) => {
  const f = h.actor(t, { stage: 85, at: WEISS, done: [], attributes: { "making-friends-with-my-arm:plan-seen": true } });
  const said = await h.converse(f, () => h.talk(f, h.spawn(f, MY_ARM, beside(WEISS))));
  assert.match(said.join("\n"), /Have you asked the Wise Old Man to help us\?/);
  assert.equal(h.stage(f), 110);
});
