/**
 * The Ancient Pyramid's floor traps (Wiki, Ancient Pyramid and Desert Treasure I, "Tomb raider"): on Levels 1-3 one
 * opens under the player now and then and puts them outside by the pyramid's south side, unhurt. Agility and Thieving
 * both help (Mod Ash), and none goes off while an interface, House Options included, is open.
 *
 * Shown: the cache's own pitfall (deserttreasure_pitfall_animated, 6522; its sequence 1939 opens in 23 client cycles).
 *
 * Ours: the chance, which no source gives. The shortest way through the three levels is 427 steps. At 1 in 400 a step
 * about one walk in three meets no trap at level 1 in both skills, and at 1 in 800 more than half do at 99. No message is
 * known, so none is sent. The landing is where Azzanadra's portal comes out, on the same side.
 */
const { staying } = require("../../world/Landing");

const PITFALL = "deserttreasure_pitfall_animated";
const PITFALL_SHAPE = 10;
/** Ticks from the trap opening to the landing. */
const FALL_TICKS = 2;
const CHANCE = { low: 1 / 400, high: 1 / 800 };
const SOUTH_SIDE = [3233, 2887, 0];
/** Levels 1, 2 and 3: a map square each. */
const LEVELS = [
  { minX: 2880, maxX: 2943, minY: 4928, maxY: 4991, levels: [3] },
  { minX: 2816, maxX: 2879, minY: 4928, maxY: 4991, levels: [2] },
  { minX: 2752, maxX: 2815, minY: 4928, maxY: 4991, levels: [1] },
];

module.exports = function createDesertTreasureITraps(api, random = () => Math.random()) {
  const { CacheDefinitions, CombatFactory, GameObject, Location, Skill } = api.core;
  const common = require("./Common.DesertTreasureI")(api);
  const falling = new WeakSet();

  const levelAt = (location) => LEVELS.find((level) => common.inZone(location, level)) ?? null;

  /** The chance that a step sets one off: halved evenly from level 1 to 99 in both skills. */
  function chance(player) {
    const skills = player.getSkillManager();
    const level = (skills.getCurrentLevel(Skill.AGILITY) + skills.getCurrentLevel(Skill.THIEVING)) / 2;
    return CHANCE.low + (CHANCE.high - CHANCE.low) * (Math.max(1, Math.min(99, level)) - 1) / 98;
  }

  function held(player) {
    if (player.hasBlockingInterface?.() === true) return true;
    const request = { player, open: false };
    api.emitCustomEvent("house:options-open", request);
    return request.open;
  }

  /** A walked or run move; a ladder or teleport on to the level is none. */
  function onMove({ player, previous, location }) {
    const level = levelAt(location);
    if (!level || levelAt(previous) !== level || falling.has(player)) return;
    const steps = Math.max(Math.abs(location.getX() - previous.getX()), Math.abs(location.getY() - previous.getY()));
    if (steps < 1 || steps > 2 || held(player)) return;
    const each = chance(player);
    for (let i = 0; i < steps; i++) if (random() < each) return fall(player);
  }

  function fall(player) {
    falling.add(player);
    const pit = new GameObject(CacheDefinitions.getLocId(PITFALL), player.getLocation().clone(), PITFALL_SHAPE, 0, player.getPrivateArea?.() ?? null);
    const still = staying(player);
    player.getMovementQueue().reset();
    CombatFactory.stunTicks(player, FALL_TICKS, true, { graphic: null, message: false });
    player.getPacketSender().sendObject(pit);
    common.later(player, FALL_TICKS, () => {
      falling.delete(player);
      player.getPacketSender().sendObjectRemoval(pit);
      if (player.isRegistered() && still()) player.moveTo(new Location(...SOUTH_SIDE));
    });
  }

  return { onMove, chance, LEVELS, SOUTH_SIDE, FALL_TICKS };
};
