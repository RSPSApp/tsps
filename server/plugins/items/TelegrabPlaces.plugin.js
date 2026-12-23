/** Places where Telekinetic Grab does not work (Wiki: Telekinetic Grab, Tower of Life (building), Ruins (east)). */
const { refuseTelegrab } = require("./NoTelegrab");

/** The Tower of Life's walls, from the Wiki's map of the building: west, east, south, north. */
const TOWER = [2643, 2656, 3212, 3225];
/** How far from the walls still counts as "close to the tower" for a caster: ours, the Wiki gives no distance. */
const TOWER_REACH = 5;
const TOWER_LINE = "That nearby tower seems to be interfering with the spell.";

/** The walled animal pen at the eastern Ruins in the Wilderness, where two bones lie. No way leads in, so only the spell could reach them. */
const PEN = [3179, 3186, 3722, 3729];

const inside = (at, [west, east, south, north], margin = 0) => at.getX() >= west - margin && at.getX() <= east + margin
  && at.getY() >= south - margin && at.getY() <= north + margin;

module.exports = {
  name: "TelegrabPlaces",
  description: "Telekinetic Grab doesn't work close to the Tower of Life or on the bones in the animal pen at the eastern Ruins.",
  members: false,
  register(api) {
    const { BONES } = api.core.ItemIdentifiers;
    refuseTelegrab(api, (player) => inside(player.getLocation(), TOWER, TOWER_REACH), TOWER_LINE);
    refuseTelegrab(api, (_player, groundItem) => groundItem.isStaticSpawn?.() === true
      && groundItem.getItem().getId() === BONES && inside(groundItem.getPosition(), PEN));
  },
};
