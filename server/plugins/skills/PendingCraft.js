/**
 * One short skilling craft per player (Forestry's 3-tick item-on-item actions). Starting a
 * second one while the first is running is refused, as one skilling action at a time; the
 * pending task also gives up when the player moves before it completes.
 */
const pending = new WeakMap();

function clear(player) {
  const task = pending.get(player);
  if (task) task.stop();
}

/** Runs `action` after `ticks`, or returns false when this player already has a craft pending. */
function start(api, player, ticks, action) {
  if (pending.has(player)) return false;
  const { Task, TaskManager } = api.core;
  const startLocation = player.getLocation().clone();
  class PendingCraftTask extends Task {
    constructor() {
      super(Math.max(1, ticks), null, false);
    }
    execute() {
      this.stop();
      if (!player.isRegistered?.() || !player.getLocation()?.equals?.(startLocation)) return;
      if (player.getMovementQueue?.().size?.() > 0 || player.getForceMovement?.() != null) return;
      action();
    }
    stop() {
      super.stop();
      if (pending.get(player) === this) pending.delete(player);
    }
  }
  const task = new PendingCraftTask();
  pending.set(player, task);
  TaskManager.submit(task);
  return true;
}

module.exports = { start, clear };
