"use strict";

/**
 * A pet's growth clock: `tick(player)` every `ticks` ticks from `start(player)`, until it answers false or `stop(player)`.
 * One per player, on a task key of its own, so stopping it never touches another clock or another plugin's tasks.
 * `core` answers the plugin API's core, which is there only once the plugin has registered.
 */
function growthClock(ticks, tick, core) {
  const keys = new WeakMap();

  function stop(player) {
    const key = keys.get(player);
    if (!key) return;
    core()?.TaskManager?.cancelTasks?.(key);
    keys.delete(player);
  }

  function start(player) {
    const { Task, TaskManager } = core() ?? {};
    if (!Task || typeof TaskManager?.submit !== "function") return;
    stop(player);
    const key = {};
    keys.set(player, key);
    TaskManager.submit(new (class extends Task {
      constructor() {
        super(ticks, key, false);
      }
      execute() {
        if (tick(player) === false) this.stop();
      }
    })());
  }

  return { start, stop };
}

module.exports = { growthClock };
