/**
 * The end of a trip: only a living player is carried. One who dies on the way stays where they fell, and the respawn is
 * the death's own.
 */

/** From the killing blow to the respawn. */
const died = (player) => player.isDyingReturn?.() === true;

/** Whether a death (from the blow on) or a teleport (from its cast to its landing) has the player: each moves and frees them itself. */
const taken = (player) => died(player) || (player.getHitpoints?.() ?? 1) <= 0 || player.isTeleportingReturn?.() === true;

/**
 * For a trip that holds the player on the tile they set off from: called as it starts, it returns the check for the
 * landing, whether they are still on that tile and alive. After a respawn or a teleport they aren't.
 */
function aboard(player) {
  const from = player.getLocation().clone();
  return () => !died(player) && from.equals(player.getLocation());
}

/** The same for a longer way on which they may walk: whether they are alive and nothing else has moved them since. */
function onTheWay(player) {
  const serial = player.getTeleportSerial?.();
  return () => !died(player) && player.getTeleportSerial?.() === serial;
}

/** A forced movement's task, made to end without its landing when the player has died on the way. */
function landing(task, player) {
  const execute = task.execute.bind(task);
  task.execute = () => (died(player) ? task.stop() : execute());
  return task;
}

module.exports = { died, taken, aboard, onTheWay, landing };
