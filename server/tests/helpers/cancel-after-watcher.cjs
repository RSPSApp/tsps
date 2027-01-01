const assert = require('node:assert/strict');
const h = require('../quest-capture-harness.cjs');

function cancelAfterWatcher(player) {
  const { Task, TaskManager, ForceMovementTask, ForceMovement, Location } = h.core;
  let ran = false;
  TaskManager.submit(new (class extends Task {
    constructor() { super(1, player, false); }
    execute() {
      const force = new ForceMovementTask(player, 4,
        new ForceMovement(player.getLocation().clone(), new Location(1, 0, 0), 0, 30, 0, -1));
      TaskManager.submit(force);
      force.stop();
      ran = player.getUpdateFlag().flagged(h.core.Flag.FORCED_MOVEMENT);
      this.stop();
    }
  })());
  return () => {
    assert.ok(ran);
    assert.equal(player.getForceMovement(), null);
    assert.equal(player.getUpdateFlag().flagged(h.core.Flag.FORCED_MOVEMENT), false);
  };
}

module.exports = cancelAfterWatcher;
