/**
 * Marim's houses: the Monkey's Aunt and her rounds, the warehouse's lit floor and its door, the
 * banana trees and the monkey's chatter from the backpack.
 *
 * Sources:
 * - rsprox capture local 1003132 (rev 243): the aunt's round (exactly 127 ticks, over a dozen rounds
 *   between ticks 4400 and 5500), where she noticed the player (tick 5352) and where she didn't, the
 *   door (tick 2113), the trees (ticks 4770-5270) and the chatter (ticks 7391-8090).
 * - rsprox.com c083e0bca0444119b7e065a14d8b64d3 (rev 243): the trees at 2744,2796 (ticks 4860-4877, full again at
 *   5376) and 2742,2797 (ticks 5139-5154). A pick here is a game message without a sound, unlike Karamja's trees.
 * - Wiki, Monkey Madness I: "stay on the dark brown ground along the walls"; Sleeping Monkey: a human
 *   on the lighter tiles "becomes visible to the guards". The lighter tiles are the cache's floor.
 * - Wiki, Monkey (Monkey Madness I): poking, feeding and dropping the monkey.
 */
const AUNT = 5270;
const UNCLE = 5269;
/** [ticks she waits before the first step, the steps]: one round from 2743,2792. */
const AUNT_ROUND = Object.freeze([
  [32, [[2743, 2791], [2743, 2790], [2743, 2789], [2743, 2788], [2743, 2787]]],
  [6, [[2742, 2786], [2741, 2786]]],
  [6, [[2740, 2786], [2739, 2786], [2738, 2786], [2737, 2786]]],
  [6, [[2736, 2787], [2736, 2788], [2736, 2789], [2736, 2790], [2736, 2791], [2736, 2792]]],
  [6, [[2735, 2792], [2734, 2792], [2733, 2792]]],
  [16, [[2734, 2793], [2735, 2794], [2736, 2794], [2737, 2794]]],
  [16, [[2738, 2794], [2739, 2794], [2740, 2794], [2741, 2794], [2742, 2794]]],
  [16, [[2743, 2793], [2743, 2792]]],
]);
/** She noticed the player three tiles off and not seven. */
const AUNT_SIGHT = 3;
const AUNT_GUARDS = [[2743, 2789], [2744, 2788], [2742, 2788]];
const AUNT_LINE = "if-the-player-is-spotted-without-a-disguise";

const WAREHOUSE = Object.freeze({
  door: [2764, 2764], porch: [2764, 2763],
  closed: [[4710, 2764, 2764, 0, 3]],
  open: [[38848, 2764, 2764, 0, 3], [4801, 2764, 2763, 0, 0]],
  ticks: 2, sound: 38,
  /** The floor's lighter overlay (terrain overlay 101 inside the walls); the dark border is overlay 14. */
  light: { minX: 2762, maxX: 2767, minY: 2767, maxY: 2772 },
});

const TREES = Object.freeze({ full: 4749, empty: 4754, regrow: 500 });

const MONKEY_HEAD = 5279;
const MONKEY_PAGE = "Monkey (Monkey Madness I)";
/** The gaps between its recorded lines ran from 28 to 136 ticks. */
const CHATTER = Object.freeze({ min: 28, max: 136 });
const KARAMJA = Object.freeze({ minX: 2688, maxX: 3007, minY: 2880, maxY: 3263 });

/** The aunt's tile on every tick of her round. */
const AUNT_TILES = (() => {
  const tiles = [];
  let at = [2743, 2792];
  for (const [wait, steps] of AUNT_ROUND) {
    for (let tick = 1; tick < wait; tick++) tiles.push(at);
    for (const step of steps) tiles.push(at = step);
  }
  return tiles;
})();

module.exports = function createVillage(api, common, { guards, jail, monkeyItem, bananaItem, startTranscript }) {
  const { CountdownTask, GameObject, Location, MapObjects, ObjectManager, RegionManager, Skill, TaskManager } = api.core;
  let clock = 0;

  function sees(npc, player, range) {
    return common.distance(npc, player) <= range
      && RegionManager.canProjectileAttackReturn(npc.getLocation(), player.getLocation(), 1, null);
  }

  // ==========================================================================
  // The aunt and the warehouse floor
  // ==========================================================================

  function notice(player, npc) {
    if (!guards.call(player, AUNT_GUARDS)) return;
    player.getPacketSender().sendInterfaceRemoval();
    startTranscript(api, player, AUNT, "The Monkey's Aunt", AUNT_LINE, (steps) => steps.filter((step) => step.npc), npc);
  }

  function onLitFloor(player) {
    const at = player.getLocation();
    const { minX, maxX, minY, maxY } = WAREHOUSE.light;
    return at.getZ() === 0 && at.getX() >= minX && at.getX() <= maxX && at.getY() >= minY && at.getY() <= maxY;
  }

  function tick() {
    clock = (clock + 1) % AUNT_TILES.length;
    if (common.visitors.size === 0) return true;
    const aunt = common.resident(AUNT);
    if (aunt) common.follow(aunt, AUNT_TILES[clock]);
    for (const player of common.visitors) {
      if (guards.isHunting(player) || jail.isCaught(player) || !common.hunted(player)) continue;
      if (aunt && sees(aunt, player, AUNT_SIGHT)) notice(player, aunt);
      else if (onLitFloor(player)) guards.call(player);
    }
    return true;
  }
  common.everyTick(tick);

  /** Talking to the aunt or the uncle as a human calls the guards too (Wiki). */
  function talk(event) {
    const { player, npcId } = event;
    if ((npcId !== AUNT && npcId !== UNCLE) || !common.hunted(player)) return false;
    event.handled = true;
    startTranscript(api, player, npcId, "The Monkey's Aunt",
      "if-the-player-is-spotted-without-a-disguise-attempting-to-talk-to-the-aunt-without-a-disguise", undefined, event.npc);
    guards.call(player, npcId === AUNT ? AUNT_GUARDS : null);
    return true;
  }

  /** The warehouse's south door swings for the player and shuts behind them. */
  function passDoor(player) {
    const inside = player.getLocation().getY() >= WAREHOUSE.door[1];
    const from = player.getLocation();
    const path = inside ? [WAREHOUSE.porch] : [WAREHOUSE.door];
    const first = inside ? WAREHOUSE.door : WAREHOUSE.porch;
    if (from.getX() !== first[0] || from.getY() !== first[1]) path.unshift(first);
    common.openDoor("warehouse", WAREHOUSE.closed, WAREHOUSE.open, WAREHOUSE.ticks);
    common.sound(player, WAREHOUSE.sound);
    common.walkHeld(player, path);
  }

  // ==========================================================================
  // Banana trees
  // ==========================================================================

  /** Each pick takes one banana off the tree everyone sees; an empty tree fills up again. */
  function pickBanana(player, objectId, location) {
    if (objectId === TREES.empty) {
      player.sendMessage("There are no bananas left on the tree."); // Ours: the recorded player never tried one.
      return;
    }
    if (player.getInventory().getFreeSlots() < 1) {
      player.sendMessage("You don't have enough inventory space.");
      return;
    }
    player.getInventory().adds(bananaItem, 1);
    player.sendMessage("You pick a banana.");
    const picked = MapObjects.get(objectId, new Location(location.x, location.y, 0), null);
    if (!picked) return;
    const tree = (id) => new GameObject(id, picked.getLocation().clone(), picked.getType(), picked.getFace(), null);
    ObjectManager.deregister(tree(objectId), true);
    ObjectManager.register(tree(objectId + 1), true);
    if (objectId + 1 !== TREES.empty) return;
    TaskManager.submit(new CountdownTask({ tree: `${location.x},${location.y}` }, TREES.regrow, () => {
      ObjectManager.deregister(tree(TREES.empty), true);
      ObjectManager.register(tree(TREES.full), true);
    }));
  }

  // ==========================================================================
  // The monkey in the backpack
  // ==========================================================================

  /** player -> the ticks left before their monkey speaks up. */
  const passengers = new Map();

  function carries(player) {
    return player.getInventory().getAmount(monkeyItem) > 0;
  }

  const gap = () => CHATTER.min + Math.floor(Math.random() * (CHATTER.max - CHATTER.min + 1));

  function occupied(player) {
    return player.getDialogueManager().isActive() === true || player.getPacketSender().hasModalInterface?.() === true
      || player.getMovementQueue().isMovementBlocked();
  }

  function speak(player, variant) {
    startTranscript(api, player, MONKEY_HEAD, MONKEY_PAGE, variant);
  }

  /** Starts the chatter for a player who has just taken the monkey (or logged in with it). */
  function carry(player) {
    if (passengers.has(player) || !carries(player)) return;
    passengers.set(player, gap());
    common.everyTick(() => {
      if (!passengers.has(player)) return false;
      if (player.isRegistered?.() === false || !carries(player)) {
        passengers.delete(player);
        return false;
      }
      const left = passengers.get(player) - 1;
      passengers.set(player, left);
      if (left > 0 || occupied(player)) return true;
      passengers.set(player, gap());
      speak(player, "random-dialogue");
      return true;
    });
  }

  /** Poke, and the drop: on Karamja it runs off free, anywhere else it is gone (its NPC is not followed up). */
  function monkeyOption(player, option) {
    if (option === "Poke") {
      speak(player, "poking-the-monkey");
      return true;
    }
    if (option !== "Drop") return false;
    player.getInventory().deleteNumber(monkeyItem, 1);
    const at = player.getLocation();
    if (at.getX() >= KARAMJA.minX && at.getX() <= KARAMJA.maxX && at.getY() >= KARAMJA.minY && at.getY() <= KARAMJA.maxY) {
      const skills = player.getSkillManager();
      skills.addExperiences(Skill.THIEVING, 2 * skills.getMaxLevel(Skill.THIEVING));
      speak(player, "dropping-the-monkey-on-karamja");
      return true;
    }
    const npc = api.spawnNpc({ id: MONKEY_HEAD + 1, x: at.getX(), y: at.getY(), z: at.getZ(), owner: player, ownerOnly: true, wanderRadius: 3 });
    if (npc) {
      npc.__skipDefaultRespawn = true;
      TaskManager.submit(new CountdownTask(npc, 50, () => { if (npc.isRegistered?.() !== false) api.removeNpc(npc); }));
    }
    return true;
  }

  api.onPlayerLogin(({ player }) => carry(player));
  api.onPlayerLogout(({ player }) => passengers.delete(player));

  return { passDoor, pickBanana, talk, carry, monkeyOption };
};

module.exports._test = { AUNT_TILES, AUNT_SIGHT, WAREHOUSE, CHATTER };
