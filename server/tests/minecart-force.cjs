const assert = require("node:assert/strict");
const h = require("./quest-capture-harness.cjs");

// Start late in task processing. A resubmitted watcher or sale runs behind this task next pass.
module.exports = function cancelForce(player, passes, beforeForce) {
  const { Task, TaskManager, ForceMovementTask, ForceMovement, Location, World } = h.core;
  let force, started;
  TaskManager.submit(new (class extends Task {
    execute() {
      if (!force) {
        beforeForce?.();
        force = new ForceMovementTask(player, 4, new ForceMovement(player.getLocation().clone(), new Location(1, 0, 0), 0, 30, 0, -1));
        TaskManager.submit(force);
        started = player.getForceMovement();
        if (passes === 2) return;
      }
      force.stop();
      this.stop();
    }
  })(1));
  World.process();
  assert.ok(started);
  if (passes === 2) {
    assert.equal(player.getForceMovement(), started);
    World.process();
  }
  assert.ok(!player.getForceMovement());
};
