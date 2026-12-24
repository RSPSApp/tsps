"use strict";

/**
 * Household locs that a player opens or shuts (chests, drawers, cupboards, wardrobes, trapdoors) go
 * back to what the map has there by themselves (issue 8071). The rsprox recordings on normal worlds
 * fit one rule: each Open or Shut changes the loc for 299 ticks, counted from the tick the new loc
 * appears. A later Open or Shut of the same loc drops that countdown and starts its own, and when
 * one runs out the map's loc is put back:
 * - chest 375/378 at 3209,3218,1 open at t4296, closed at t4595 (3178, revision 232); drawers
 *   350/351 (3202, twice), garlic cupboard 2612/2613 (3202), Dig Site cupboard 17300/17301 (3231),
 *   Burgh de Rott chest 12768/12769 (365) the same;
 * - wardrobe 388/390, open on the map, shut at t8789, open again at t9088 (365); a broken chest
 *   2380 shut as 375 at t5249, 2380 again at t5548 (3231);
 * - after a Shut of a loc the map has shut, the same shut loc is sent again 299 ticks later, which
 *   changes nothing on screen, and nothing comes 299 ticks after the Open (Varrock chest 5108 in
 *   3219/3220, drawers in 3170, 3178, 3213, 3219, 4283, Draynor wardrobe 5622 in 3202). The server
 *   sends nothing then, as nothing would change.
 * Some locs take longer (loc-swaps.json `revertTicks`: 499 for the mausoleum trapdoor in 365 and the
 * kitchen drawers in 739). No recording shows the time running out while a player searches.
 *
 * Kept per tile and shape (and private area), so the countdown follows the spot, whichever plugin
 * swaps it. If something else has changed the loc meanwhile (a quest), the countdown leaves it.
 */
const DEFAULT_REVERT_TICKS = 299;

/** Private area (null: the main world) -> "x,y,z,type" -> the running countdown. */
const countdowns = new Map();

function spotKey(object) {
  const at = object.getLocation();
  return `${at.getX()},${at.getY()},${at.getZ()},${object.getType()}`;
}

function areaOf(object) {
  return object.getPrivateArea?.() ?? null;
}

function forget(area, key, entry) {
  const bySpot = countdowns.get(area);
  if (bySpot?.get(key) !== entry) return false;
  bySpot.delete(key);
  if (bySpot.size === 0) countdowns.delete(area);
  return true;
}

function expire(core, area, key, entry) {
  if (!forget(area, key, entry)) return;
  if (entry.mapId === entry.placed.getId()) return;
  const { placed } = entry;
  const current = core.MapObjects.getType(placed.getLocation().clone(), placed.getType(), area);
  // Changed by something else since (a quest, another swap that is not ours): leave it.
  if (!current || current.getId() !== placed.getId() || current.getFace() !== placed.getFace()) return;
  core.ObjectManager.replaceInPlace(current, new core.GameObject(
    entry.mapId, placed.getLocation().clone(), placed.getType(), placed.getFace(), area,
  ));
}

/**
 * Call when an Open or Shut has just put `incoming` in place of `outgoing`: in `ticks` ticks the
 * spot gets back the loc it had before the first of its running swaps.
 */
function swapped(core, outgoing, incoming, ticks = DEFAULT_REVERT_TICKS) {
  const area = areaOf(incoming);
  const key = spotKey(incoming);
  let bySpot = countdowns.get(area);
  if (!bySpot) {
    bySpot = new Map();
    countdowns.set(area, bySpot);
  }
  const previous = bySpot.get(key);
  if (previous) previous.task.stop();
  // A running countdown still knows the map's loc, unless the loc it put there is gone already.
  const mapId = previous && previous.placed.getId() === outgoing.getId() ? previous.mapId : outgoing.getId();
  const entry = { mapId, placed: incoming, task: null };
  entry.task = new core.CountdownTask(null, ticks, () => expire(core, area, key, entry));
  bySpot.set(key, entry);
  core.TaskManager.submit(entry.task);
}

/** The loc the spot of `object` goes back to, while a countdown runs there (tests). */
function pendingRevert(object) {
  return countdowns.get(areaOf(object))?.get(spotKey(object))?.mapId ?? null;
}

module.exports = { swapped, pendingRevert, DEFAULT_REVERT_TICKS };
