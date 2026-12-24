// Run after `yarn build`: node --test tests/kings-ransom-grail-boxes.test.cjs
// King's Ransom: the keep's nine boxes (group 390, kr_jewellery_boxes), clicked through the real interface dispatch.
// Which box holds what is recording local 1003265's, ticks 3166-3301.
const assert = require("node:assert/strict");
const { after, before, test } = require("node:test");
const { h, converse, actor, tile, has, says } = require("./kings-ransom-harness.cjs");

const TABLE = [2650, [1694, 4259]], GRAIL = 19, BROKEN_ARROW = 687, RIDDLE_SCRIPT = 171;
const uid = (child) => (390 << 16) | child;
const box = (number) => uid(8 + number);

before(() => h.setup([[1694, 4259]]));
after(() => h.teardown());

async function searching(t, stage = 65, options) {
  const f = actor(t, stage, [1694, 4258, 2], options);
  f.player.getSkillManager().setMaxLevels(h.core.Skill.HITPOINTS, 99, false).setCurrentLevels(h.core.Skill.HITPOINTS, 99, false);
  await h.clickObject(f, ...TABLE);
  return f;
}
async function press(f, widgetId) {
  await f.connection.dispatch([{ type: "widget_action", widgetId, groupId: 390, childId: widgetId & 0xffff, opId: 1 }]);
  h.tick(f);
}
const open = (f) => f.player.getInterfaceId() === 390;
const scripts = (f) => f.calls.filter((c) => c.name === "sendClientScript" && c.args[0] === RIDDLE_SCRIPT).length;

test("Search opens the boxes; the riddle button toggles and the close button closes", async (t) => {
  const f = await searching(t);
  assert.ok(open(f));
  assert.equal(scripts(f), 0, "only the button shows the riddle");
  await press(f, uid(8));
  assert.deepEqual([scripts(f), open(f)], [1, true]);
  await press(f, uid(18));
  assert.ok(!open(f));
  await press(f, box(2));
  h.ticks(f, 3);
  assert.deepEqual(tile(f), [1694, 4258, 2], "a stale click on a closed table is nothing");
});

test("empty and junk boxes leave the table open", async (t) => {
  const f = await searching(t);
  for (const number of [1, 4, 7]) {
    const before = f.messages.filter((m) => m.text === "The box is empty.").length;
    await press(f, box(number));
    assert.equal(f.messages.filter((m) => m.text === "The box is empty.").length, before + 1);
  }
  for (const number of [3, 6]) await press(f, box(number));
  assert.ok(says(f, "Just a bit of junk."));
  assert.equal(has(f, BROKEN_ARROW), 2);
  assert.deepEqual([open(f), h.stage(f)], [true, 65]);
});

for (const number of [2, 5, 9]) {
  test(`box ${number} throws the player out: five damage, one skill drained`, async (t) => {
    const f = await searching(t);
    const skills = f.player.getSkillManager();
    const levels = () => h.core.Skill.values().map((skill) => skills.getCurrentLevel(skill));
    for (const skill of h.core.Skill.values()) skills.setMaxLevels(skill, 60, false).setCurrentLevels(skill, 60, false);
    const before = levels();
    await press(f, box(number));
    h.ticks(f, 3);
    f.player.getCombat().getHitQueue().process(h.core.World.getProcessCycle() + 1);
    assert.deepEqual([tile(f), has(f, GRAIL), open(f), h.stage(f)], [[2589, 3231, 0], 0, false, 65]);
    assert.ok(says(f, "A powerful magic seizes you and throws you from Keep Le Faye."));
    const lost = levels().map((level, index) => before[index] - level).filter((n) => n > 0);
    assert.deepEqual(lost.sort((a, b) => a - b), [5, 15], "hitpoints, and a quarter of one other skill");
  });
}

test("the eighth box is the grail, and gives another when it is lost", async (t) => {
  const f = await searching(t);
  const said = await converse(f, () => press(f, box(8)));
  assert.ok(said.some((l) => l.includes("The Holy Grail drops into your pack.")));
  assert.ok(said.at(-1).includes("see Wizard Cromperty"));
  assert.deepEqual([has(f, GRAIL), h.stage(f), open(f)], [1, 70, false]);
  await h.clickObject(f, ...TABLE);
  assert.equal(h.shown(f)?.text, "You already possess the Holy Grail.");
  const lost = await searching(t, 75);
  await converse(lost, () => press(lost, box(8)));
  assert.deepEqual([has(lost, GRAIL), h.stage(lost)], [1, 75]);
});
