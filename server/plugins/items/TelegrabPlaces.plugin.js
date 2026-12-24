/** Telekinetic Grab can't be cast close to the Tower of Life (Wiki: Tower of Life (building)). */

/** The Tower of Life's walls, from the Wiki's map of the building: west, east, south, north. */
const [WEST, EAST, SOUTH, NORTH] = [2643, 2656, 3212, 3225];
/** How far from the walls still counts as "close to the tower" for a caster: ours, the Wiki gives no distance. */
const REACH = 5;
const LINE = "That nearby tower seems to be interfering with the spell.";

const isNearTower = (at) => at.getX() >= WEST - REACH && at.getX() <= EAST + REACH
  && at.getY() >= SOUTH - REACH && at.getY() <= NORTH + REACH;

module.exports = {
  name: "TelegrabPlaces",
  description: "Telekinetic Grab doesn't work close to the Tower of Life.",
  members: false,
  register(api) {
    // Only as it is cast: a spell already in the air lands wherever its caster has walked since.
    api.onGroundItemPickup((event) => {
      if (event.handled || !event.casting || !isNearTower(event.player.getLocation())) return;
      event.handled = true;
      event.player.sendMessage(LINE);
    }, { atCast: true });
  },
};
