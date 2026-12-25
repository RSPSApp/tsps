const TICK_MS = 600;

/**
 * Calls `grow(player)` on the tick a quest plant's growing time runs out, for a player who is still online then.
 * `dueAt(player)` is when that is (0: nothing grows); it is the quest's own saved time, so `start` also picks up what is
 * left after a login. The task has its own key: a TaskManager.cancelTasks(player) elsewhere must not stop the plant.
 */
module.exports = function createPlantGrowth({ CountdownTask, TaskManager }, { dueAt, grow }) {
  const waiting = new WeakMap();

  function stop(player) {
    waiting.get(player)?.stop();
    waiting.delete(player);
  }

  function start(player) {
    stop(player);
    const at = dueAt(player);
    if (!(at > 0)) return;
    const task = new CountdownTask({}, Math.max(1, Math.ceil((at - Date.now()) / TICK_MS)), () => {
      if (waiting.get(player) !== task) return;
      waiting.delete(player);
      if (Date.now() < dueAt(player)) start(player);
      else grow(player);
    });
    waiting.set(player, task);
    TaskManager.submit(task);
  }

  return { start, stop };
};
