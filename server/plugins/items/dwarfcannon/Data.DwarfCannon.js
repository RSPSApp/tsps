/**
 * Dwarf multicannon: the fixed numbers (docs/dwarf-cannon.md). The capture gives the vars,
 * sounds, animations and projectile; the Wiki the capacity, damage, XP and decay.
 */

/** Directions in the order the barrel turns (captured): N, NE, E, SE, S, SW, W, NW. */
const DIRECTIONS = ["n", "ne", "e", "se", "s", "sw", "w", "nw"];

/** Varps and varbits (names as rsprox prints them). */
const VARP = {
  FIRING: 1, // mcannonmulti: 1 << 20 while firing
  STAGE: 2, // dropcannon: 1-4, one per part added
  BALLS: 3, // rockthrower: cannonballs loaded
  OWNED: 4, // ownedmcannon: packed coord
  OWNED_TEMP: 3551, // ownedmcannon_temp: packed coord, -1 when picked up
};
const VARBIT = {
  WORLD: 1968, // mcannon_world
  SETUP_TIME: 2180, // mcannon_setuptime
  BROKEN: 13672, // mcannon_decayed: bit 21 of varp 2903 (1 while broken, 0 once repaired or cleared)
  LOAD_X: 17870, // option_cannonballs_load_x
  BUSY: 12393,
};
/**
 * mcannon_world: the world the cannon stands on, modulo 128. The buff bar shows the cannon's ammo
 * only while it matches the client's own world (map_world % 128), GameConstants.WORLD_NUMBER.
 */
const WORLD_MODULUS = 128;
const FIRING_FLAG = 1 << 20;

/**
 * The buff bar's decay timer: buff_bar_start with a struct ("Cannon decay.", or "Cannon broken.") and the tick it
 * runs from. Captured at each part, a break and a repair (rsprox 241/911556 ticks 533-541, 3031, 3038).
 */
const BUFF_BAR_START_SCRIPT = 5931;
const TIMER = { DECAY: 341, BROKEN: 342 };

const SOUND = { SETUP: 2876, TURN: 2877, FIRE: 1667, REPAIR: 1770, PICK_UP: 2581 };
const SETUP_ANIMATION = 827; // human_pickupfloor
const REPAIR_ANIMATION = 6845; // professor_fixing_scope_screw_driver (captured)
/** Ticks before each part goes down, from the click: base, stand, barrels, furnace (captured). */
const SETUP_TICKS = [2, 2, 3, 3];

const CAPACITY = 30;
const MAX_HIT = { steel: 30, granite: 35 };
const RANGED_XP_PER_DAMAGE = 2;

/** Projectile 53 (granite 1443, Wiki): heights 145 -> 140 as rsprox prints them, a quarter here. */
const PROJECTILE = {
  steel: 53,
  granite: 1443,
  startHeight: 36,
  endHeight: 35,
  angle: 2,
  progress: 11,
  /** Flight in client cycles: 25 + 5 * Chebyshev distance from cannon centre to target south-west tile (captured). */
  baseCycles: 25,
  cyclesPerTile: 5,
};

/** Breaks 2,490 ticks after furnace/repair (captured rsprox.com 84ffdbe8 t541->t3031; cache struct 341); gone 1,000 ticks later (cache struct 342). */
const BREAK_TICKS = 2490;
const LOSE_TICKS = 3490;

/**
 * Where each direction fires: polygon offsets from the cannon's centre. These are
 * originally ported from Near-Reality. Their 49 central tiles now match the OSRS Wiki
 * Cannon Double Shot.png diagram (tests/dwarf-cannon.test.cjs); the outer polygons
 * remain unverified. Indexed as DIRECTIONS.
 */
const ZONES = [
  [[-5, 19], [-5, 8], [-2, 8], [-2, 7], [-4, 7], [-4, 6], [-3, 6], [-3, 5], [-2, 5], [-2, 4], [-1, 4], [-1, 2], [2, 2], [2, 4], [3, 4], [3, 5], [4, 5], [4, 6], [5, 6], [5, 7], [3, 7], [3, 8], [6, 8], [6, 19]],
  [[18, 19], [7, 19], [7, 8], [5, 8], [5, 7], [4, 7], [4, 6], [3, 6], [3, 4], [1, 4], [1, 4], [1, 1], [4, 1], [4, 3], [6, 3], [6, 4], [7, 4], [7, 5], [8, 5], [8, 7], [18, 7]],
  [[19, 6], [8, 6], [8, 3], [7, 3], [7, 5], [6, 5], [6, 4], [5, 4], [5, 3], [4, 3], [4, 2], [2, 2], [2, -1], [4, -1], [4, -2], [5, -2], [5, -3], [6, -3], [6, -4], [7, -4], [7, -2], [8, -2], [8, -5], [19, -5]],
  [[19, -17], [19, -6], [8, -6], [8, -4], [7, -4], [7, -3], [6, -3], [6, -2], [4, -2], [4, 0], [4, 0], [1, 0], [1, -3], [3, -3], [3, -5], [4, -5], [4, -6], [5, -6], [5, -7], [7, -7], [7, -17]],
  [[6, -18], [6, -7], [3, -7], [3, -6], [5, -6], [5, -5], [4, -5], [4, -4], [3, -4], [3, -3], [2, -3], [2, -1], [-1, -1], [-1, -3], [-2, -3], [-2, -4], [-3, -4], [-3, -5], [-4, -5], [-4, -6], [-2, -6], [-2, -7], [-5, -7], [-5, -18]],
  [[-17, -18], [-6, -18], [-6, -7], [-4, -7], [-4, -6], [-3, -6], [-3, -5], [-2, -5], [-2, -3], [0, -3], [0, -3], [0, 0], [-3, 0], [-3, -2], [-5, -2], [-5, -3], [-6, -3], [-6, -4], [-7, -4], [-7, -6], [-17, -6]],
  [[-18, -5], [-7, -5], [-7, -2], [-6, -2], [-6, -4], [-5, -4], [-5, -3], [-4, -3], [-4, -2], [-3, -2], [-3, -1], [-1, -1], [-1, 2], [-3, 2], [-3, 3], [-4, 3], [-4, 4], [-5, 4], [-5, 5], [-6, 5], [-6, 3], [-7, 3], [-7, 6], [-18, 6]],
  [[-18, 18], [-18, 7], [-7, 7], [-7, 5], [-6, 5], [-6, 4], [-5, 4], [-5, 3], [-3, 3], [-3, 1], [-3, 1], [0, 1], [0, 4], [-2, 4], [-2, 6], [-3, 6], [-3, 7], [-4, 7], [-4, 8], [-6, 8], [-6, 18]],
];

/** Monsters a cannon can't hit (Wiki), by name; the Mage Arena's battle mages and Kolodion included. */
const NO_CANNON_NPCS = [
  "Sand crab", "Ammonite crab", "Demonic gorilla", "Kurask", "Battle mage", "Kolodion",
  // Wiki (Turoth): "the dwarf multicannon is ineffective"; (Vyrewatch Sentinel): Cannons "Immune".
  "Turoth", "Vyrewatch Sentinel",
  // Wiki (Basilisk Knight, revision 15438591): Cannons "Immune".
  "Basilisk Knight",
  // Their superiors share the "leafy" attribute (Wiki infoboxes), so only leaf-bladed weapons, broad ammo and Magic Dart hurt them.
  "Spiked Turoth", "King kurask",
  // Wiki (Sand Snake, revision 15386615): "The dwarf multicannon cannot be used against the sand snake."
  "Sand Snake",
];

/** Is (dx, dy) from the centre inside the polygon (even-odd rule on tile centres)? */
function inZone(direction, dx, dy) {
  const points = ZONES[direction];
  let inside = false;
  for (let i = 0, j = points.length - 1; i < points.length; j = i++) {
    const [xi, yi] = points[i];
    const [xj, yj] = points[j];
    if ((yi > dy) !== (yj > dy) && dx < ((xj - xi) * (dy - yi)) / (yj - yi) + xi) inside = !inside;
  }
  return inside;
}

module.exports = {
  DIRECTIONS, VARP, VARBIT, WORLD_MODULUS, FIRING_FLAG, BUFF_BAR_START_SCRIPT, TIMER, SOUND, SETUP_ANIMATION, REPAIR_ANIMATION, SETUP_TICKS,
  CAPACITY, MAX_HIT, RANGED_XP_PER_DAMAGE, PROJECTILE, BREAK_TICKS, LOSE_TICKS, ZONES, NO_CANNON_NPCS, inZone,
};
