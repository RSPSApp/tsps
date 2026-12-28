/**
 * The ways between the final battle's platform, the banana trees under it and Bonzara's room in the statue.
 *
 * Sources:
 * - Wiki, Banana plantation (Ape Atoll) and Bonzara: trapdoors at the platform's four corners lead down to the trees,
 *   the crack in the statue leads to Bonzara, and the gnomes are gone from the platform once the player goes down.
 * - LostCity's rebuild of the 2004 quest (mm_demon.rs2, open_mm_demon_trapdoor and enter_mm_demon_trapdoor): where
 *   each one lands, the two messages, the reach down a tick before a trapdoor opens and its 500 ticks open. No public recording goes down there.
 * - Cache 243: the locs, their tiles and the open trapdoors (5803-5806, whose option is "Open" as well).
 */
const PLATFORM = 1;
const TRAPDOOR_TICKS = 500;
const DOOR_OPEN_SOUND = 62;
const REACH_DOWN = 827; // human_pickupfloor
const OPENS = "The trapdoor opens...";
const DOWN = "You climb down the trapdoor.";
const THROUGH = "You enter the crack in the wall.";

/** Each corner's trapdoor: its closed and open locs, its tile and facing, and where it leads. */
const TRAPDOORS = Object.freeze([
  { closed: 5799, open: 5803, x: 2696, y: 9212, face: 1, to: [2696, 9210, 0] },
  { closed: 5800, open: 5804, x: 2741, y: 9205, face: 2, to: [2739, 9205, 0] },
  { closed: 5801, open: 5805, x: 2690, y: 9163, face: 0, to: [2692, 9163, 0] },
  { closed: 5802, open: 5806, x: 2736, y: 9159, face: 3, to: [2736, 9161, 0] },
]);
const CRACKS = Object.freeze([
  { id: 5793, x: 2415, y: 9907, to: [2715, 9184, 0] }, // out of Bonzara's room
  { id: 5794, x: 2696, y: 9211, to: [2696, 9212, 1] },
  { id: 5795, x: 2740, y: 9205, to: [2741, 9205, 1] },
  { id: 5796, x: 2691, y: 9163, to: [2690, 9163, 1] },
  { id: 5797, x: 2736, y: 9160, to: [2736, 9159, 1] },
  { id: 5798, x: 2715, y: 9185, to: [2415, 9908, 0] }, // into the statue
]);

module.exports = function createPlantation(api, common, { scenes, returned }) {
  const { Animation, CountdownTask, Location, TaskManager } = api.core;
  const FLOOR_DECORATION = 22;
  const stands = (at, { x, y }) => (at?.getX?.() ?? at?.x) === x && (at?.getY?.() ?? at?.y) === y;

  function openTrapdoor(player, { closed, open, x, y, face }) {
    const reachedFrom = player.getLocation().clone();
    player.performAnimation(new Animation(REACH_DOWN));
    TaskManager.submit(new CountdownTask(player, 1, () => {
      if (!player.isRegistered() || player.getHitpoints() <= 0 || !player.getLocation().equals(reachedFrom)) return;
      common.openDoor(`plantation-${closed}`, [[closed, x, y, FLOOR_DECORATION, face, PLATFORM]],
        [[open, x, y, FLOOR_DECORATION, face, PLATFORM]], TRAPDOOR_TICKS);
      common.sound(player, DOOR_OPEN_SOUND);
      player.sendMessage(OPENS);
    }));
  }

  function goTo(player, to, message) {
    if (!scenes.travel(player, new Location(...to), { landed: () => returned(player) })) return;
    player.sendMessage(message);
  }

  /** Opens or uses the trapdoor or crack that was clicked; false for any other loc. */
  return function use(player, objectId, at) {
    const trapdoor = TRAPDOORS.find((one) => (one.closed === objectId || one.open === objectId) && stands(at, one));
    if (trapdoor) {
      if (objectId === trapdoor.closed) openTrapdoor(player, trapdoor);
      else goTo(player, trapdoor.to, DOWN);
      return true;
    }
    const crack = CRACKS.find((one) => one.id === objectId && stands(at, one));
    if (crack) goTo(player, crack.to, THROUGH);
    return Boolean(crack);
  };
};
