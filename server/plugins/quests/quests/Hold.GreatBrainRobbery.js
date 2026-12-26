/**
 * The Great Brain Robbery: a player held where they are for some ticks, mostly behind a fade: the fall in the gas and the
 * way into and out of the cutscenes.
 *
 * Every tick, and before every step, it is checked that they are still there, alive and not moved by anything else. If not,
 * it is over at once: the player's own hold and fade go, nobody else's do, and no later step runs. Ours: no recording has it.
 */
module.exports = function createHold(api, Scenes) {
  const { CountdownTask, Location, Task, TaskManager } = api.core;
  const entries = new WeakMap();
  /** The dark fade a player is behind, which a scene goes on under until it fades in. */
  const dark = new WeakMap();

  /** Holds the player; `broken()` runs if something ends it early. */
  function start(player, broken = () => {}) {
    finish(player);
    const queue = player.getMovementQueue().reset().setBlockMovement(true);
    const entry = { hold: queue.getBlockMovementGeneration(), serial: player.getTeleportSerial(), tile: player.getLocation().clone(), broken };
    entries.set(player, entry);
    TaskManager.submit(new (class extends Task {
      execute() {
        if (!intact(player, entry)) this.stop();
      }
    })(1, {}));
  }

  /** Whether `entry` is still going on; one that something has broken ends here. */
  function intact(player, entry) {
    if (entries.get(player) !== entry) return false;
    if (player.isRegistered() && player.getHitpoints() > 0 && player.getTeleportSerial() === entry.serial
      && player.getLocation().equals(entry.tile)) return true;
    cancel(player);
    entry.broken();
    return false;
  }

  /** Runs `action` in `ticks`, if the hold it was asked in is still going on. */
  function later(player, ticks, action) {
    const entry = entries.get(player);
    TaskManager.submit(new CountdownTask({}, ticks, () => { if (entry && intact(player, entry)) action(); }));
  }

  /** Over: the player can walk again, unless something else holds them by now. */
  function finish(player) {
    const entry = entries.get(player);
    if (!entry) return;
    entries.delete(player);
    const queue = player.getMovementQueue();
    if (queue.getBlockMovementGeneration() === entry.hold) queue.setBlockMovement(false);
  }

  /** Over before its time: the fade goes as well. */
  function cancel(player) {
    finish(player);
    const mount = dark.get(player);
    dark.delete(player);
    if (mount) player.getPacketSender().closeSubInterfaceMount(mount);
  }

  return {
    start, later, finish, cancel,
    has: (player) => entries.has(player),
    /** Goes on without the hold, which the scene's own takes over. */
    drop: (player) => entries.delete(player),
    fadeOut(player, ...look) { dark.set(player, Scenes.fade(player, true, ...look)); },
    fadeIn(player) {
      dark.delete(player);
      Scenes.fade(player, false);
    },
    /** The hold's own move. */
    move(player, tile) {
      player.moveTo(new Location(...tile));
      const entry = entries.get(player);
      if (entry) Object.assign(entry, { serial: player.getTeleportSerial(), tile: player.getLocation().clone() });
    },
  };
};
