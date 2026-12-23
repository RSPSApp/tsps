/**
 * The last click of a trip's talk or menu ("Yes please.", a place on a map) is held to what the click that opened it
 * was: the player is still there, alive and free to act. As for that first click, a freeze or a teleblock is no matter.
 */

/** A ferryman can wander a tile or two while his last line is up. */
const STILL_WITH_HIM = 3;

/** Within {@link STILL_WITH_HIM} of any tile he covers: the ogre boat is an NPC of 5x5. */
function stillWith(location, npc) {
  const at = npc.getLocation(), reach = npc.getSize() - 1 + STILL_WITH_HIM;
  const dx = location.getX() - at.getX(), dy = location.getY() - at.getY();
  return location.getZ() === at.getZ() && dx >= -STILL_WITH_HIM && dy >= -STILL_WITH_HIM && dx <= reach && dy <= reach;
}

/** Beside the `npc` of a talk, or on the tile (`from`) where a menu was opened. One of them is needed: nobody is there without. */
function stillThere(player, { npc = null, from = null }) {
  if (from ? from.equals(player.getLocation()) : npc?.isRegistered() && stillWith(player.getLocation(), npc)) return true;
  player.sendMessage("I can't reach that!");
  return false;
}

/** `menu`: the interface the click came from, where the trip keeps it open. */
function occupied(player, menu) {
  if (menu === null || player.getInterfaceId() !== menu) return player.busy();
  return player.getHitpoints() <= 0 || player.isTeleportingReturn();
}

/** Whether a trip sets off on the click just made; the player is told why not as for any other click. */
function maySetOff(player, { npc = null, from = null, menu = null } = {}) {
  if (occupied(player, menu) || !stillThere(player, { npc, from })) return false;
  const mobility = player.getMovementQueue().getMobilityIgnoringFreeze();
  if (mobility.canMove()) return true;
  mobility.sendMessage(player);
  return false;
}

/** Where a dialogue event's talk is had: beside its NPC, or on the tile it began on where a quest or a loc speaks for one. */
const placeOf = (event) => event.npc ? { npc: event.npc } : { from: event.startedOn };

/** {@link maySetOff} for a transcript's travel step ("npc-dialogue:action"): the talk ends there when the trip doesn't go. */
function talkMaySetOff(event, place = placeOf(event)) {
  if (maySetOff(event.player, place)) return true;
  event.handled = true;
  event.end = true;
  return false;
}

/** The tile a menu is opened on, for `from`. */
const tileOf = (player) => player.getLocation().clone();

module.exports = { maySetOff, talkMaySetOff, stillThere, placeOf, tileOf };
