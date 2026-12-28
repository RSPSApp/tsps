/**
 * Shared by the worn-items tab's three screens (equipment stats, Guide prices, items kept on death), so they agree on
 * when live drops the click.
 *
 * Mid-teleport, mid-obstacle, held by a loc's delay (a ladder climb), mid forced move (a ditch jump) or dying: live
 * drops the click. Recorded only in Leagues V (rsprox 228/02229 t236-238, 227/1000370 t25076; corroboration only).
 * Just placed (a login, a teleport, a respawn) counts too: the flag is cleared at the end of the same tick, so the next
 * tick's click is not held.
 *
 * A player who is only kept on the spot (`keptOnTheSpot`) is in no delayed action: live answers every other click.
 */
const onTheSpot = new WeakSet();
const keptOnTheSpot = (player, kept) => { kept ? onTheSpot.add(player) : onTheSpot.delete(player); };

function inDelayedAction(player) {
  const movement = player.getMovementQueue();
  return player.getHitpoints() <= 0 || player.isLocked?.() || player.isNeedsPlacement?.()
    || player.getForceMovement?.() != null || (movement.isMovementBlocked?.() === true && !onTheSpot.has(player));
}

module.exports = { inDelayedAction, keptOnTheSpot };
