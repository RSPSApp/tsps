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

/** For what opens a talk or sets them walking: `onTheWay`, and no death or teleport has begun either, which would take it along. */
function staying(player) {
  const there = onTheWay(player);
  return () => there() && !taken(player);
}

/**
 * For a way in that leaves the player free to act: `staying`, and nothing else holds or moves them, such as the Ectophial's
 * pour or a push, which would go on in the new place.
 */
function comingIn(player) {
  const there = staying(player);
  return () => there() && player.getForceMovement?.() == null && player.getMovementQueue?.().isMovementBlocked?.() !== true;
}

/**
 * How a talk that one of its actions holds (`event.wait`) goes on: for a player who is `staying`, with its next line. For one who
 * has left it ends, unless they have begun another since.
 */
function talkOn(player, resume) {
  const there = staying(player), manager = player.getDialogueManager?.(), held = manager?.getCurrent?.();
  return () => {
    if (there()) resume();
    else if (held && manager.getCurrent() === held) player.getPacketSender().sendInterfaceRemoval();
  };
}

/** A forced movement's task, made to end without its landing when the player has died on the way, or whenever `there` no longer holds. */
function landing(task, player, there = () => !died(player)) {
  const execute = task.execute.bind(task);
  task.execute = () => (there() ? execute() : task.stop());
  return task;
}

/**
 * A scene's net. Every tick until `over` it asks whether the player is still `there` and, while `talking`, whether the talk that
 * ends the scene is still up: whatever closes a window closes that too. The first time either is gone `letGo` runs, once, and is
 * told whether they are still there. `later(player, ticks, action)` is the caller's own clock.
 */
function watchScene(player, later, scene) {
  later(player, 1, () => {
    if (scene.over()) return;
    const here = scene.there();
    if (here && !(scene.talking?.() && player.getDialogueManager().isActive() === false)) watchScene(player, later, scene);
    else scene.letGo(here);
  });
}

module.exports = { died, taken, aboard, onTheWay, staying, comingIn, talkOn, landing, watchScene };
