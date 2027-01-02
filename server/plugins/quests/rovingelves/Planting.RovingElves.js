/**
 * Planting the enchanted seed beside the Chalice of Eternity (rsprox.com 16239b636be34ded8f45b7264502c931 ticks 6339-6343
 * and 8b0b189ed5934cf3a6957801b7901680 ticks 2366-2370, normal worlds, revision 243), in ticks from the click:
 *   0  busy, "You dig a small hole with your spade.", human_dig and crystal_tree_planting, facing the tile to the north
 *   2  "You drop the crystal seed in the hole.", human_pickupfloor, and the crystal growth on that tile
 *   4  the crystal grows, the seed goes, the quest moves on, and the player may act again
 * A second click on the seed at tick 3 did nothing (8b0b189e tick 2369).
 *
 * Both planted from 2604,9901, with the crystal on 2604,9902, the only way into the room, which it closes. Ours: that this is
 * the tile north of the player, another free side where it is taken, and that the crystal stands for 22 ticks (live still had
 * it after 14: 16239b63 tick 6355, as the player left). Ours too: the hold on walking and windows, and that a planting cut
 * short takes the crystal away and keeps the seed, where a logout finishes it.
 */
const ObstacleRunner = require("../../skills/agility/ObstacleRunner.Agility");

const DIG_TEXT = "You dig a small hole with your spade.";
const DROP_TEXT = "You drop the crystal seed in the hole.";
const HUMAN_DIG = 830;
const HUMAN_PICKUP_FLOOR = 827;
const CRYSTAL_TREE_PLANTING_SOUND = 1747;
const CRYSTAL_GROWTH_ANIMATION = 1635; // roving_crystal_growth_anim
const GROWTH_SHAPE = 10;
const GROWTH_ROTATION = 1;
const STEP_TICKS = 2;
const GROWN_TICKS = 20;
/** North first, as recorded. */
const SIDES = [[0, 1], [1, 0], [-1, 0], [0, -1]];

function createPlanting({ Animation, CountdownTask, GameObject, Location, ObjectIdentifiers, ObjectManager, RegionManager, TaskManager }) {
  /** The free tile beside the player that the crystal grows on; none when they are hemmed in. */
  function freeSide(player) {
    const at = player.getLocation(), area = player.getPrivateArea();
    return SIDES.map(([x, y]) => new Location(at.getX() + x, at.getY() + y, at.getZ()))
      .find((tile) => !RegionManager.blocked(tile, area));
  }

  /** Plays it; `planted()` runs as the crystal grows. */
  return function plant(player, planted) {
    const tile = freeSide(player);
    player.getPacketSender().sendInterfaceRemoval(); // a window open over the pack
    let crystal = null;
    const clear = () => ObjectManager.deregister(crystal, true);
    ObstacleRunner.run({ player }, [
      tile && { face: [tile.getX(), tile.getY()] },
      { msg: DIG_TEXT },
      { anim: HUMAN_DIG },
      { sound: CRYSTAL_TREE_PLANTING_SOUND },
      { wait: STEP_TICKS },
      { msg: DROP_TEXT },
      { anim: HUMAN_PICKUP_FLOOR },
      tile && { run: () => {
        crystal = new GameObject(ObjectIdentifiers.CRYSTAL_GROWTH, tile, GROWTH_SHAPE, GROWTH_ROTATION, player.getPrivateArea());
        ObjectManager.register(crystal, true);
      } },
      { wait: STEP_TICKS },
    ], {
      busyVarbit: true,
      keepAnimation: true,
      onFinish(completed) {
        const grown = completed && planted();
        if (!crystal) return;
        if (!grown) return clear();
        crystal.performAnimation(new Animation(CRYSTAL_GROWTH_ANIMATION));
        TaskManager.submit(new CountdownTask(crystal, GROWN_TICKS, clear));
      },
    });
  };
}

module.exports = { createPlanting, isPlanting: ObstacleRunner.isBusy };
