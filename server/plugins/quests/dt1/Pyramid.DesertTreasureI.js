/**
 * The Jaldraocht Pyramid's floor traps, from the Wiki alone (Ancient Pyramid; Desert Treasure I,
 * "The Ancient Pyramid"). The rsprox capture of a full run (rev 243) crossed all four floors
 * without one opening, so it gives no figures.
 *
 * Wiki:
 * - "random traps in the floor occasionally open up underneath the player, depositing the player
 *   outside, next to the south side of the pyramid"; "with no damage done"; "The traps do not stop
 *   your forward motion." They "cannot be detected in advance."
 * - Mod Ash: the pyramid traps "are checking both Agility and Thieving"; "Higher levels in Agility
 *   and Thieving will give the player a better chance at avoiding some of the traps".
 * - They are on "Levels 1-3" (the quest's numbering, from the top: the floors the player climbs
 *   down through); Level 2 "might have a few traps", Level 3 has "a vast amount"; "The room
 *   containing the altar on Level 4, however, has no traps". "Do not click directly to the ladder;
 *   keep clicking to your goal as this will reduce the chances of getting caught".
 *
 * Ours, where the Wiki gives no figure: a trap can open on any tick the player steps on a trapped
 * floor, at the floor's chance (TRAP_CHANCE: more on the lower floors); a player then keeps their
 * footing with probability AVOID_WEIGHT * (Agility + Thieving) / 198, so a maxed thief-acrobat
 * avoids half of them; the message and the fall graphic are ours too (the Wiki quotes none). The
 * landing is the pyramid's south side, where Azzanadra's portal also puts the player.
 */
module.exports = function createDesertTreasureIPyramid(api, { landing } = {}) {
  const core = api.core;
  const { Location, Skill } = core;

  /** The three trapped floors, from the top (each its own map square and level). */
  const FLOORS = Object.freeze([
    Object.freeze({ name: "Level 1", minX: 2880, maxX: 2943, minY: 4928, maxY: 4991, levels: [3], chance: 1 / 60 }),
    Object.freeze({ name: "Level 2", minX: 2816, maxX: 2879, minY: 4928, maxY: 4991, levels: [2], chance: 1 / 50 }),
    Object.freeze({ name: "Level 3", minX: 2752, maxX: 2815, minY: 4928, maxY: 4991, levels: [1], chance: 1 / 30 }),
  ]);
  const AVOID_WEIGHT = 0.5;
  const TRAP_MESSAGE = "A trapdoor opens beneath your feet and you tumble out of the pyramid!";
  const LANDING = landing ?? new Location(3233, 2887, 0);

  const inside = new Set();
  let task = null;

  const floorOf = (location) => FLOORS.find((floor) => location.getX() >= floor.minX && location.getX() <= floor.maxX
    && location.getY() >= floor.minY && location.getY() <= floor.maxY && floor.levels.includes(location.getZ())) ?? null;

  /** Ours: the chance of keeping one's footing over an opening trap. */
  function avoidChance(player) {
    const skills = player.getSkillManager();
    const agility = skills.getCurrentLevel(Skill.AGILITY);
    const thieving = skills.getCurrentLevel(Skill.THIEVING);
    return AVOID_WEIGHT * (agility + thieving) / 198;
  }

  /** Whether a trap opens under a stepping player this tick; true when they fall. */
  function trapCheck(player, random = Math.random) {
    const floor = floorOf(player.getLocation());
    if (!floor) return false;
    // Tasks run before the players step each cycle, so the step just taken is last cycle's.
    const queue = player.getMovementQueue();
    if (!(queue.steppedThisWorldCycle?.() || queue.didMovePreviousCycle?.())) return false;
    if (random() >= floor.chance) return false;
    if (random() < avoidChance(player)) return false;
    fall(player);
    return true;
  }

  function fall(player) {
    player.getMovementQueue().reset();
    player.moveTo(LANDING.clone());
    player.sendMessage(TRAP_MESSAGE);
  }

  function tick() {
    for (const player of inside) {
      if (!player.isRegistered()) {
        inside.delete(player);
        continue;
      }
      if (player.getHitpoints() <= 0) continue;
      trapCheck(player);
    }
    return inside.size > 0;
  }

  function watch({ player }) {
    inside.add(player);
    if (task?.isRunning()) return;
    task = new (class extends core.Task {
      constructor() { super(1, false); }
      execute() { if (!tick()) this.stop(); }
    })();
    core.TaskManager.submit(task);
  }

  function forget({ player }) {
    inside.delete(player);
  }

  function register() {
    for (const floor of FLOORS) {
      api.onZoneEnter(floor, watch);
      api.onZoneExit(floor, forget);
    }
    api.onPlayerLogout(forget);
    api.onPlayerDisconnect?.(forget);
  }

  return { register, FLOORS, AVOID_WEIGHT, TRAP_MESSAGE, LANDING, floorOf, avoidChance, trapCheck, tick, inside };
};
