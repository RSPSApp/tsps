/**
 * The last click of a trip's talk or menu ("Yes please.", a place on a map) is held to what the click that opened it
 * was: the player is still there, alive and free to act. As for that first click, a freeze or a teleblock is no matter.
 */

/** A ferryman can wander a tile or two while his last line is up. */
const STILL_WITH_HIM = 3;

/** The copy of the map each {@link tileOf} is in, where it is an instance's. */
const copies = new WeakMap();
const copyOf = (mobile) => mobile.getPrivateArea?.() ?? null;

/** Within {@link STILL_WITH_HIM} of any tile he covers: the ogre boat is an NPC of 5x5. */
function stillWith(player, npc) {
  const location = player.getLocation();
  const at = npc.getLocation(), reach = npc.getSize() - 1 + STILL_WITH_HIM;
  const dx = location.getX() - at.getX(), dy = location.getY() - at.getY();
  return copyOf(player) === copyOf(npc) && location.getZ() === at.getZ() && dx >= -STILL_WITH_HIM && dy >= -STILL_WITH_HIM && dx <= reach && dy <= reach;
}

/** Within `reach` tiles of the tile `from`, in the same copy of the map. */
function stillOn(player, from, reach) {
  const at = player.getLocation();
  if (copies.has(from) && copies.get(from) !== copyOf(player)) return false;
  return at.getZ() === from.getZ() && Math.max(Math.abs(at.getX() - from.getX()), Math.abs(at.getY() - from.getY())) <= reach;
}

/**
 * For a talk, beside its `npc`, or on or next to the tile it began on (`from`): he may wander off while the player reads.
 * For a menu, or a talk nobody stands by, on the tile it was opened on (`from`). One of them is needed: nobody is there without.
 */
function isThere(player, { npc = null, from = null }) {
  return !!(npc ? npc.isRegistered() && (stillWith(player, npc) || (from && stillOn(player, from, 1)))
    : from && stillOn(player, from, 0));
}

/** {@link isThere}, and the player is told when not. */
function stillThere(player, place) {
  if (isThere(player, place)) return true;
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

/** Where a dialogue event's talk is had: its NPC (none where a quest or a loc speaks for one), and the tile it began on. */
const placeOf = (event) => ({ npc: event.npc, from: event.startedOn });

/** {@link maySetOff} for a transcript's travel step ("npc-dialogue:action"): the talk ends there when the trip doesn't go. */
function talkMaySetOff(event, place = placeOf(event)) {
  if (maySetOff(event.player, place)) return true;
  event.handled = true;
  event.end = true;
  return false;
}

/** The tile a talk or menu is opened on, for `from`. */
function tileOf(player) {
  const tile = player.getLocation().clone();
  copies.set(tile, copyOf(player));
  return tile;
}

module.exports = { maySetOff, talkMaySetOff, isThere, stillThere, placeOf, tileOf };
