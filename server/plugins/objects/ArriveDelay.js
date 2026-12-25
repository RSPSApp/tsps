/**
 * Live's arrive delay for a loc op (osrs-docs, Mechanics: Delays): a player who stepped on the
 * previous tick is delayed one more, and the op acts after it; one who was already standing there
 * acts at once. The core runs an op on the tick after the arrival (MovementQueue), so this is the
 * tick after that. The delayed op runs first thing on its tick, before the player's own clicks and
 * steps, and only if the player is still alive on the same tile and in the same private area.
 * Input during the delay is ignored (osrs-docs): the hook ignoreInputWhenDue registers claims every
 * world click on the tick the delayed op is due, and a handler drops one that still reaches it
 * (isDelayed).
 */

/** Each player's last delayed op: the world cycle it was due on. */
const dueOn = new WeakMap();

/** For a task that acts on the player: this tick's world clicks are ignored, as on the tick of a delayed op. */
const ignoreInputNow = (core, player) => void dueOn.set(player, core.World.getProcessCycle());

/** Runs `action` now, or a tick from now if the player stepped last tick. */
function afterArrival(core, player, action) {
  if (!player.getMovementQueue().didMovePreviousCycle()) return void action();
  const start = player.getLocation().clone();
  const area = player.getPrivateArea();
  core.TaskManager.submit(new (class extends core.Task {
    execute() {
      this.stop();
      ignoreInputNow(core, player);
      if (player.isRegistered() && !player.isDyingReturn() && player.getHitpoints() > 0
        && player.getLocation().equals(start) && player.getPrivateArea() === area) action();
    }
  })(1));
}

/** True on the tick a delayed op of the player's was due: that tick's clicks came during the delay. */
const isDelayed = (core, player) => dueOn.get(player) === core.World.getProcessCycle();

/**
 * Registers the "player:world-input" hook that ignores every world click, a walk click included, on
 * the tick a delayed op is due, so it neither acts nor closes what the delayed op has just opened.
 * Each plugin that uses afterArrival or ignoreInputNow calls it from register.
 */
function ignoreInputWhenDue(api) {
  api.onCustomEvent("player:world-input", (input) => {
    if (isDelayed(api.core, input.player)) input.handled = true;
  });
}

module.exports = { afterArrival, ignoreInputNow, isDelayed, ignoreInputWhenDue };
