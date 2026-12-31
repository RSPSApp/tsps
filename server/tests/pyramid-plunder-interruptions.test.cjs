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

for (const interruption of ["ANCIENT teleport", "zero HP", "logout", "full-pack logout"]) {
  test("no lid payment after " + interruption, t => {
    const { World, Skill, TeleportHandler, TeleportType, Location } = h.core;
    const full = interruption === "full-pack logout";
    const { f, C, Containers, sender, v, xp } = start(t, Skill.STRENGTH, full ? Array(28).fill(4151) : []);
    const { player } = f;
    const inventory = player.getInventory();
    const slots = full ? 0 : 28;
    assert.equal(inventory.getFreeSlots(), slots);
    const diary = t.mock.method(C.getApi(), "emitCustomEvent");
    const open = () => Containers.openSarcophagus({
      player, objectId: C.ids().sarcophagus, location: { x: 1927, y: 4464, z: 0 },
    }, () => 0.5);
    open();
    h.ticks(f, 6);
    assert.equal(sender.getVarbit(v.sarcophagus), 2);
    assert.deepEqual(xp(), [20]);
    const before = new Set(World.getItems());
    if (interruption.endsWith("logout")) {
      World.getRemovePlayerQueue().push(player);
      World.process();
      assert.equal(player.isRegistered(), false);
    } else {
      if (interruption === "zero HP") player.setHitpoints(0);
      else TeleportHandler.teleport(player, new Location(3222, 3218, 0), TeleportType.ANCIENT, false);
      h.tick(f);
    }
    assert.equal(inventory.getFreeSlots(), slots);
    assert.equal(World.getItems().filter(item => !before.has(item) && !item.isPendingRemoval()
      && item.getOwner() === player.getUsername()).length, 0);
    assert.ok(!diary.mock.calls.some(c => c.arguments[0] === "pyramid-plunder:sarcophagus-opened"));
    assert.equal(sender.getVarbit(v.sarcophagusPush), 0);
    assert.equal(sender.getVarbit(v.busy), 0);
    assert.deepEqual(xp(), [20]);
  });
}
