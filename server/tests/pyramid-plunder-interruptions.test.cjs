const assert = require("node:assert/strict");
const { before, after, test } = require("node:test");
const h = require("./quest-capture-harness.cjs");

const entry = [1927, 4477, 0];
before(() => h.setup([entry], { definitions: true }));
after(h.teardown);

function start(t, skill, items = []) {
  const f = h.actor(t, { at: entry, items });
  const { Common: C, Passages, Containers } = require("../plugins/minigames/PyramidPlunder.plugin")._test;
  const skills = f.player.getSkillManager();
  skills.setMaxLevels(skill, 99);
  skills.setCurrentLevel(skill, 99, false);
  const gain = t.mock.method(skills, "addExperiences");
  const run = C.startRun(f.player);
  h.ticks(f, 2);
  return { f, C, Passages, Containers, run, sender: f.player.getPacketSender(), v: C.ids().varbit,
    xp: () => gain.mock.calls.filter(c => c.arguments[0] === skill).map(c => c.arguments[1]) };
}

test("a stopped disarm rejects a same-tick Pass and permits a fresh attempt after cleanup", t => {
  const { TaskManager, Location, Skill } = h.core;
  const { f, Passages, run, sender, v, xp } = start(t, Skill.THIEVING);
  const { player } = f;
  player.moveTo(new Location(1927, 4474, 0));
  h.ticks(f, 2);
  const pass = () => Passages.passTrap({ player, location: { x: 1926, y: 4473, z: 0 } }, () => 0);
  pass();
  h.ticks(f, 4);
  assert.ok(player.getForceMovement());
  TaskManager.cancelTasks(player);
  assert.equal(player.getForceMovement(), null);
  pass();
  h.ticks(f, 4);
  assert.equal(player.getLocation().getY(), 4474);
  assert.equal(run.trapDisarmed, false);
  assert.equal(sender.getVarbit(v.trap), 1);
  assert.equal(sender.getVarbit(v.busy), 0);
  assert.deepEqual(xp(), []);
  pass();
  h.ticks(f, 5);
  assert.equal(run.trapDisarmed, false);
  assert.equal(sender.getVarbit(v.trap), 1);
  assert.deepEqual(xp(), []);
  h.tick(f);
  assert.equal(run.trapDisarmed, true);
  assert.equal(sender.getVarbit(v.trap), 0);
  assert.deepEqual(xp(), [10]);
  h.tick(f);
  assert.equal(player.getLocation().getY(), 4471);
});
