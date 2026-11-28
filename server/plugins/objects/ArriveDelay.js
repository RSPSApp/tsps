/**
 * Live's arrive delay for a loc op (osrs-docs, Mechanics: Delays): a player who stepped on the
 * previous tick is delayed one more, and the op acts after it; one who was already standing there
 * acts at once. The core runs an op on the tick after the arrival (MovementQueue), so this is the
 * tick after that. The delayed op runs first thing on its tick, before the player's own clicks and
 * steps, and only if the player is still alive on the same tile and in the same private area.
 * Input during the delay is ignored (osrs-docs), so a handler drops a click on the tick the delayed
 * op is due (isDelayed).
 */

/** Each player's last delayed op: the world cycle it was due on. */
const dueOn = new WeakMap();

/** Runs `action` now, or a tick from now if the player stepped last tick. */
function afterArrival(core, player, action) {
  if (!player.getMovementQueue().didMovePreviousCycle()) return void action();
  const start = player.getLocation().clone();
  const area = player.getPrivateArea();
  core.TaskManager.submit(new (class extends core.Task {
    execute() {
      this.stop();
      dueOn.set(player, core.World.getProcessCycle());
      if (player.isRegistered() && !player.isDyingReturn() && player.getHitpoints() > 0
        && player.getLocation().equals(start) && player.getPrivateArea() === area) action();
    }
  })(1));
}

/** True on the tick a delayed op of the player's was due: that tick's clicks came during the delay. */
const isDelayed = (core, player) => dueOn.get(player) === core.World.getProcessCycle();

module.exports = { afterArrival, isDelayed };
