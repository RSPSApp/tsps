"use strict";

/**
 * The modifiers that put something in the arena: Bees!, Solarflare, Totemic, Volatility and
 * Reentry's molten sand.
 *
 * Wiki ("Fortis Colosseum", Modifiers, and the Strategies page):
 * - Bees!: 1-3 swarms (1 HP) drift towards the player a tile every 12 ticks. Under one, the
 *   player takes up to 10 unblockable poison damage a tick and is poisoned from 1. Antipoison
 *   halves it (the Bee Swarm page, which gives 15-20 a tick where the modifier says up to 10).
 *   A swarm killed comes back 30 seconds later.
 * Capture (R6, 825 steps and 15 swarms): a swarm crawls a tile every two ticks (the Leagues VI
 * recordings rsprox.net 1150, 1156, 1239, 1247, 4119, 4127 show it too: 241 of 270 gaps), and the
 * share of its steps that close the gap falls with the distance (see BEES.closer); a sting hits for 5-10 under Bees! I and II and for 10, 12, 14, 16, 18 or 20
 * under III (the Wiki's "up to 10" and "15-20" are both wrong); and a killed swarm does not
 * vanish - it plays its despawn animation, teleports back to its home tile and comes back there
 * 30 seconds later.
 * - Solarflare: an orb circles the pillars - a tile every 2 ticks and resting 7 at each corner
 *   (I), never resting (II), a tile every tick and resting 2 (III). Capture (four live runs, 29
 *   landings, 16 clean crossings): the orb burns the player standing on it every tick it rests
 *   (hitsplat two ticks later), and when it steps off a tile the player was on (hitsplat one tick
 *   later); the tick it steps onto the player does nothing, a tile swap does nothing, and leaving
 *   before its step dodges it. 10-20 damage at every tier. At III the step-off also turns the
 *   protection prayer off, silently, with its own red line.
 * - Totemic: an enemy at half health or below gets a healing totem (1 HP) to its south-west,
 *   or elsewhere if that tile is taken. Seven ticks later it sends the first heal, each 30%
 *   of the enemy's health, until the enemy is full; then every 6 ticks (also rsprox.net 1150,
 *   1245, 1247, 4143). A heal in flight is lost if the totem dies. A destroyed totem comes back
 *   two minutes later.
 * - Volatility: an enemy explodes as it dies, one tile past its size (II: two). III leaves a
 *   pool of molten sand on its centre tile for the wave (Reentry II or III: for the run).
 * - Reentry: the Javelin Colossus's sky javelin leaves molten sand where it lands, for the
 *   wave; II makes it permanent and adds the tile south-west, III adds the tile west of the
 *   **targeted** tile (a random free tile when one is blocked).
 * - Molten sand: 5-14 damage EVERY tick to a player who was standing on it as the tick began
 *   (36 of 36 ticks in R5, none on the tick a pool appears), and none between
 *   waves. Sol Heredit's own sand is weaker: 6-8 every tick.
 * - In wave 12 the four Solarflare orbs circle the barricaded square's inner corners, and a
 *   totem heals Sol 75 every 4.2 seconds, 7 ticks (Strategies, Modifiers). Recorded difference:
 *   Leagues VI recording 4143 (rsprox.net, rev 238) shows every 6 ticks (ticks 711-753); a league
 *   recording ranks below the Wiki for main-game content (server/docs/agents/sources.md), so 7 stays.
 *   The final wave's modifiers start **three ticks after Sol lands** (the twelve league recordings:
 *   the four orbs added at landing+3 in 18 of 18 Sol fights that have them, the bee jars thrown then
 *   in all 7 with Bees!); waves 1-11 start theirs on the wave's first tick.
 * RuneLite (gameval): the NPCs (bees 12823, totem 12825, solar flare 12826), the totem's
 * animation 10828 and projectile 2687/2688, the explosion graphics 2713-2723 and the
 * Manticore's gib (12829) with animation 10835.
 * Cache: the pillars from the arena's collision; molten sand is loc 50746, which does not block.
 * Estimate (the Wiki gives no figures): which pillar the orb circles.
 */

const Shared = require("./Shared.Colosseum");
const Patterns = require("./SolPatterns.Colosseum");

const NPC = { BEES: 12823, TOTEM: 12825, SOLAR_FLARE: 12826 };
/**
 * The sand locs (capture, R5 and R3): Reentry's and Volatility's targeted pool is
 * colosseum_molten_pool_1 (50743, shape 10); the tiles Reentry II and III melt beside it are
 * colosseum_molten_pool_2/3 (50744/50745, shape 22), put there a tick later. Sol's phase sand is
 * colosseum_holy_fire (50746, shape 10). Which of the two side pools a tile gets looked random
 * (pool_3 in seven of nine): a three-in-four pick is an estimate.
 */
const SAND_LOC = {
  pool: { id: 50743, shape: 10 }, sideA: { id: 50744, shape: 22 }, sideB: { id: 50745, shape: 22 },
  holyFire: { id: 50746, shape: 10 },
};
/**
 * Capture (R5, Reentry II and III, 6 of 6 javelins): the sand thrown to a side tile is the
 * map projectile 2709 (starts at once, 30 cycles, angle 20, progress 10, flat) from the targeted
 * tile; the pool appears where it lands, one tick after the targeted tile's. The impact plays
 * lava_spawn_06 (7973) at tier I and lava_spawn_06_large (7991) from tier II, once, on the
 * targeted tile (delay 1, range 15).
 */
const SPLASH = { projectile: 2709, travel: 30, angle: 20, progress: 10, landsAfter: 1 };
const LAVA_SOUND = { small: 7973, large: 7991, delay: 1, radius: 15 };

/** The four 3x3 pillars by south-west corner (the arena's collision in the cache). */
const PILLARS = [{ x: 1816, y: 3113 }, { x: 1831, y: 3113 }, { x: 1816, y: 3098 }, { x: 1831, y: 3098 }];

const BEES = {
  /** Capture: a swarm crawls one tile every two ticks (not a 12-tick walk), and appears at wave+5. */
  moveEvery: 2, spawnTicks: 5, spawnAnim: 10821,
  /**
   * Capture (the twelve Leagues VI recordings, 110 swarms): every jar lands at least **five** tiles
   * (Chebyshev) from the player's tile, read as the jar tick began - the 84 swarms thrown while the
   * player stood still are all 5 to 16 tiles out and none is nearer; the 26 thrown while he moved on
   * that tick are all five or more from his start-of-tick tile and two would be under it from his
   * end-of-tick tile. So live reads the tile before his move, as this plugin's task phase does.
   */
  minDistance: 5,
  /**
   * Capture (R2 t377-514 and R6 t359/440, 10 stings under I and II): 5-10 damage a tick - the
   * Modifiers page says "up to 10" and no sample fell below 6. Bees! III doubles the roll (R6
   * t936-2312, 12 stings: 10,10,10,12,12,12,14,14,16,18,20,20, every one even), so the Bee Swarm
   * page's "15-20" fits neither tier. A sting is poison-typed (splat 65) and poisons at severity 10.
   */
  sting: { min: 5, max: 10, anim: 10823 }, harderAt: 3,
  /**
   * Capture (3,007 crawls of 130 swarms, R2, R6 and six rsprox.net Leagues VI captures): the
   * split is not a constant - the gap decides it. Chebyshev distance from the swarm's own tile to
   * the player's, index 12 covering everything beyond: the shares of crawls that close and that
   * hold the gap, `farther` taking the rest. From eleven tiles out the swarm closes every time; at
   * one or two it closes on a quarter to a third and mills round the player. A uniform step from
   * the same positions would close 32%, so the aim is real.
   */
  closer: [1, 0.25, 0.39, 0.54, 0.54, 0.76, 0.8, 0.89, 0.99, 0.97, 0.98, 1, 1],
  level: [0, 0.44, 0.45, 0.39, 0.44, 0.22, 0.2, 0.11, 0.01, 0.03, 0.02, 0, 0],
  /**
   * Capture: a swarm **skips** due crawls - 16% of them at one tile, a third at three to four,
   * almost none past nine - so it moves in bursts of 7.3 crawls with pauses of 1-5 missed ones, and
   * a pause forgets the heading (the crawl after one repeats the last direction 11% of the time,
   * chance). A swarm on the player's own tile never crawls.
   */
  idle: [1, 0.16, 0.21, 0.29, 0.32, 0.13, 0.14, 0.18, 0.06, 0, 0.05, 0, 0],
  /**
   * Capture: 73.6% of crawls repeat the previous direction (chance 12.5%), a change being one notch
   * of 45 deg in 81% of cases and turning toward the player in 75%. This keeps a heading the
   * distance class disagrees with; 0.3 and 0.4 replay to 67% and 72% repeats.
   */
  hold: 0.35,
  /** The eight crawls, by bearing from east (index 0) clockwise: a heading turns one notch at a time. */
  directions: [
    { x: 1, y: 0 }, { x: 1, y: 1 }, { x: 0, y: 1 }, { x: -1, y: 1 },
    { x: -1, y: 0 }, { x: -1, y: -1 }, { x: 0, y: -1 }, { x: 1, y: -1 },
  ],
  /**
   * Capture: a swarm has no leash to its home tile. It roams the whole arena - 13 to 20 tiles from
   * home in the two normal-world captures (R2 5 of 5 over 13, up to 20; R6 7 of 15, up to 18) -
   * and of the 130 recorded swarms not one teleports while it is up: every teleport in a capture
   * follows its own despawn animation (10824), three ticks after it, which is the death-and-respawn
   * cycle below. A wave-11 tsps run showed a swarm that had stalled on a pillar corner since it
   * crossed 13 tiles from home jump back to its jar tile mid-wave; that was a leash this plugin
   * invented to cover the captures' unexplained 14-120 tick stalls, which live never answers with a
   * teleport (see bees.md).
   */
  /**
   * Capture (R6, 41 deaths): a killed swarm plays the despawn animation (10824) on the death
   * animation's own tick - the later of the tick after the killing hit and three ticks after its
   * last step - teleports back to its home tile three ticks later, and is up again there fifty
   * ticks after the teleport, its first crawl 55 after it. Its home never changes and no spawn
   * animation plays when it comes back.
   *
   * At the teleport live also takes every option off it (enabled_ops 0b00000: it cannot
   * be attacked while down), swaps its model for 32709 (invisible: nothing stands on the home
   * tile, though a right-click still offers "Examine Bee swarm") and removes its
   * health bar; at the come-back it puts the Attack option back (0b00010, the type's own mask) and
   * resets the model (an empty body_customisation block).
   */
  despawnGap: 3, homecoming: 50, firstStep: 55, downAnim: 10824, downModel: 32709, attackOp: 0b00010,
  /**
   * Capture (R2 and R6, 20 jar targets; the Leagues VI recordings rsprox.net 1150, 1156, 1239,
   * 1247, 4119, 4127, 4129, 4131: 110 swarms, each added five ticks after its jar): a jar lands on
   * a free tile of this block - anchors x 1818-1832, y 3100-3114, every column and row used, never
   * on one of the block's nine pillar tiles and never at the enemy spawn points the swarms used to
   * pick. It is the anchor tile alone that must be free, not a 2x2: the swarm is 2x2, but three
   * league anchors had a pillar tile under its body ((1830,3114), and (1818,3112) twice), and there
   * is no "taken" list: two jars of one wave can land on the same tile (1239 wave 8, two swarms
   * added together on (1830,3102)). The distance from the player is BEES.minDistance.
   */
  home: { minX: 1818, maxX: 1832, minY: 3100, maxY: 3114 },
};
/**
 * Capture (R2/R6 and the Leagues VI recordings, 125 jars): the jar's map projectile 2708 flies
 * 120 client cycles (four ticks), angle 20, progress 1, heights 400 -> 0 on the wire, and is
 * launched **five tiles north of the tile it breaks on** (`target.x, target.y + 5`, 110 of 110
 * league and 15 of 15 in R6). It breaks four ticks later on the target tile: map animation 2707
 * (delay 120, height 1). The swarm itself appears on the next tick. The three sounds play at the
 * arena's middle, (1824,3104), which is the sound's tile, not the projectile's.
 */
const JAR = {
  soundTile: { x: 1824, y: 3104 }, launchNorth: 5, projectile: 2708, impact: 2707, travel: 120,
  angle: 20, progress: 1, startHeight: 100,
};
/**
 * Move every `moveEvery` ticks, and hold `cornerRest` ticks on each corner (0: no stop, tier II).
 * Capture (tier I): 2,2,2,7 - four tiles a side, then the corner rest.
 *
 * The damage is the same at every tier: 10-20. Capture (R9 w5/w6/w7/w8,
 * R6 w7, R8 w7, R1 w11): the 29 landings the orbit rule accounts for run 10 to 20
 * with the tiers' ranges overlapping (I 11-20, II 10-19, III 12-20), so the Wiki's "more damage"
 * is not visible in play. One tier I sample reads 9 - the killing blow, with 9 hitpoints left, so
 * a roll of 9 or a splat capped at the remaining hitpoints. The damage is unblockable and prayer
 * does not touch it.
 */
const SOLARFLARE = [
  null,
  { moveEvery: 2, cornerRest: 7 },
  { moveEvery: 2, cornerRest: 0 },
  { moveEvery: 1, cornerRest: 2, disablesPrayer: true },
];
const SOLARFLARE_DAMAGE = { min: 10, max: 20 };
/**
 * The line live sends when tier III turns the protection prayer off, on the orb's step-off tick
 * ("Solar Flare" with the capital F and red, capture at four step-offs).
 */
const SOLARFLARE_DISABLE_MESSAGE = "@mes_hl_red@The Solar Flare disables your protection prayer!</col>";
const TOTEM = {
  /**
   * Capture (R3): a totem's first heal comes seven ticks after it appears, then every six; the
   * projectile flies from cycle 90 to 180 (the heal lands six ticks after the throw) at angle 0
   * from progress 0, heights 220 -> 138.
   */
  firstHeal: 7, healEvery: 6, healShare: 0.3, respawnTicks: 200,
  anim: 10828, projectile: 2687, impact: 2688, travel: 180, start: 90, angle: 0, progress: 0,
};
/** Reentry's and Volatility's sand, and Sol Heredit's. It burns every tick. */
const SAND = { strong: { min: 5, max: 14 }, sol: { min: 6, max: 8 } };
/**
 * Capture (the twelve rsprox.net recordings and our own, 141 clean rolls): the explosion's
 * damage is a uniform **15-25**, one roll per explosion that covers the player's tile. No value
 * below 15 or above 25 in 141 samples, mean 20.26 against a uniform 20 (chi-squared 3.4 on 10
 * degrees of freedom); the tier (means 20.60 / 19.29 / 20.43), the exploding enemy's size
 * (1x1 to Sol's 5x5: 19.45 to 21.57) and the distance from the blast's anchor (0 to 3 tiles:
 * 20.60 to 20.26) change nothing. Two enemies dying on one tick deal two rolls.
 */
const EXPLOSION = { min: 15, max: 25 };
const SOL_EXPLOSION = { gib: 12832, delay: 9, gibTicks: 3 };
const EXPLOSION_GFX = { human: 2713, manticore: 2721, colossus: 2722, minotaur: 2723, sol: 2724 };
/**
 * Capture (R2): a dying enemy leaves a gib on its own tile for three ticks - the human gib (12828,
 * anim 10834) for the trio, the jaguar and the shaman, the manticore's own (12829, 10835) - and the
 * colossi's (12831, 10836) and the minotaur's (12830, 10837) anims are the wave-start preloads' own.
 * The minotaur's gib id is inferred: no minotaur died under Volatility in a recording.
 */
const GIB_TICKS = 3;
const GIBS = {
  human: { npc: 12828, anim: 10834 }, manticore: { npc: 12829, anim: 10835 },
  colossus: { npc: 12831, anim: 10836 }, minotaur: { npc: 12830, anim: 10837 },
};
/** Capture (R2 t363, t774): the blast's ring graphic, delayed twice the tile's distance. */
const FIREBLAST_GFX = 131;
/**
 * Capture (Solarflare I): FOUR orbs (12826), one per pillar, each patrolling the 5x5 ring around its
 * own pillar - the pillar's 3x3 fills the ring's middle. All four appear on the wave's first tick, on
 * the corner of their ring nearest the arena's middle, and go round it clockwise a tile every two
 * ticks (2,2,2,7 ...), holding seven ticks on each corner. Wave 12's four rings are the same size,
 * anchored on the barricaded square's inner corners. They are deleted on the wave-completion tick.
 */
const SOLARFLARE_RINGS = {
  wave: PILLARS.map((pillar) => ({ minX: pillar.x - 1, minY: pillar.y - 1, maxX: pillar.x + 3, maxY: pillar.y + 3 })),
  sol: [
    { minX: 1819, minY: 3108, maxX: 1823, maxY: 3112 },
    { minX: 1826, minY: 3108, maxX: 1830, maxY: 3112 },
    { minX: 1826, minY: 3101, maxX: 1830, maxY: 3105 },
    { minX: 1819, minY: 3101, maxX: 1823, maxY: 3105 },
  ],
};
/** The middle of the arena: each orb starts on the ring corner nearest it (capture). */
const ARENA_MIDDLE = { x: (Shared.ARENA.minX + Shared.ARENA.maxX) >> 1, y: (Shared.ARENA.minY + Shared.ARENA.maxY) >> 1 };
const SOL_TOTEM = { heal: 75, every: 7 };

function randomInclusive(min, max) {
  return min + Math.floor(Math.random() * (max - min + 1));
}

function tier(run, id) {
  return run.modifiers.tierOf(id);
}

function free(run, x, y) {
  const { RegionManager } = Shared.core();
  return (RegionManager.getClipping(x, y, 0, run.area) & RegionManager.BLOCKED_MASK) === 0;
}

function at(npc) {
  return { x: npc.getLocation().getX(), y: npc.getLocation().getY() };
}

function playerAt(run) {
  return { x: run.player.getLocation().getX(), y: run.player.getLocation().getY() };
}

function covers(npc, tile) {
  const { x, y } = at(npc);
  const size = npc.getSize?.() ?? 1;
  return tile.x >= x && tile.x < x + size && tile.y >= y && tile.y < y + size;
}

function sameTile(a, b) {
  return !!a && !!b && a.x === b.x && a.y === b.y;
}

function alive(npc) {
  return npc && npc.isRegistered() && npc.getHitpoints() > 0;
}

/** Something the run owns that is not an enemy: it never counts towards clearing the wave. */
function spawnHazard(run, id, tile) {
  const npc = run.spawnNpc(id, tile);
  if (!npc) return null;
  npc.setFlag?.("combat:no-retaliate");
  npc.setFlag?.(Shared.core().NPC.WALK_THROUGH_ENTITIES_FLAG);
  run.hazards.add(npc);
  return npc;
}

function removeHazard(run, npc) {
  if (!npc) return;
  run.hazards.delete(npc);
  if (npc.isRegistered()) Shared.api().removeNpc(npc);
}

// ---------------------------------------------------------------- bees

/**
 * Where a swarm's jar lands: a free tile of the arena's middle block at least five tiles from the
 * player (capture, 20 samples; the Leagues VI recordings, 110 - see BEES.minDistance), clear of the
 * enemy spawn points the swarms used to pick. In the final wave only the barricaded square's
 * interior qualifies - a swarm thrown outside the barricades never threatens the player - and the
 * barricade tiles themselves are collision-blocked by then. The anchor tile alone must be free (no
 * 2x2 footprint) and the draw is independent per jar: same tile twice is possible.
 */
function beeTile(run) {
  const player = playerAt(run);
  const { minX, maxX, minY, maxY } = BEES.home;
  const solWave = run.wave + 1 >= Shared.FINAL_WAVE;
  const inArena = (x, y) =>
    !solWave || (x >= Patterns.ARENA.minX && x <= Patterns.ARENA.maxX
      && y >= Patterns.ARENA.minY && y <= Patterns.ARENA.maxY);
  const candidates = [];
  for (let x = minX; x <= maxX; x++) {
    for (let y = minY; y <= maxY; y++) {
      if (inArena(x, y) && free(run, x, y)) candidates.push({ x, y });
    }
  }
  const far = candidates.filter((tile) =>
    Math.max(Math.abs(tile.x - player.x), Math.abs(tile.y - player.y)) >= BEES.minDistance);
  const usable = far.length > 0 ? far : candidates;
  return usable[Math.floor(run.random() * usable.length)] ?? null;
}

/** Capture: the jar is launched five tiles north of the tile it breaks on (see JAR). */
function throwJar(run, tile) {
  const { Graphic, Projectile } = Shared.core();
  const launch = { x: tile.x, y: tile.y + JAR.launchNorth };
  new Projectile(Shared.loc(launch), Shared.loc(tile), null, JAR.projectile, 0, JAR.travel,
    JAR.startHeight, 0, run.area)
    .withAngle(JAR.angle).withProgress(JAR.progress).sendProjectile();
  run.player.getPacketSender?.()?.sendGraphic(
    Object.assign(new Graphic(JAR.impact), { delay: JAR.travel, height: 1 }), Shared.loc(tile));
}

function spawnBees(run, home) {
  const swarm = spawnHazard(run, NPC.BEES, home);
  if (!swarm) return;
  const { Animation } = Shared.core();
  // Capture: the swarm appears with its spawn animation, and resets its facing a tick later.
  swarm.performAnimation(new Animation(BEES.spawnAnim));
  swarm.setCrawling?.(true);
  Shared.later(run, 1, () => swarm.setFace?.(0));
  run.bees.push({ npc: swarm, home, lastStep: null, heading: null, down: false });
}

/** The bearing of a crawl in degrees from east, or -1 when it is not one of the eight. */
function bearing(step) {
  return BEES.directions.findIndex((d) => d.x === step.x && d.y === step.y) * 45;
}

/** The crawl of the class nearest the heading's bearing, or any of them when the heading is gone. */
function nearestHeading(run, options, heading) {
  const from = heading ? bearing(heading) : -1;
  if (from < 0) return options[Math.floor(run.random() * options.length)];
  let best = options[0];
  let bestTurn = 360;
  for (const step of options) {
    const turn = Math.abs((((bearing(step) - from + 540) % 360) - 180));
    if (turn < bestTurn) {
      best = step;
      bestTurn = turn;
    }
  }
  return best;
}

/**
 * The swarm's next crawl (capture: 3,007 of them over 130 swarms). It is neither a drift nor a path
 * to the player: each due crawl is first skipped by the gap, then classed by the gap, then drawn
 * from the eight compass steps with the heading kept where the class allows it. That is the swarm
 * beelining in from range along straight bursts, correcting 45 degrees at a time, and milling round
 * a player it is on top of.
 */
function beeStep(run, bee, tile) {
  const { PathFinder } = Shared.core();
  const here = at(bee.npc);
  const distance = Math.max(Math.abs(tile.x - here.x), Math.abs(tile.y - here.y));
  const index = Math.min(distance, BEES.closer.length - 1);
  if (run.random() < BEES.idle[index]) {
    bee.heading = null;
    return;
  }
  const classes = { closer: [], level: [], farther: [] };
  for (const step of BEES.directions) {
    const to = { x: here.x + step.x, y: here.y + step.y };
    // Capture: not one of the 501 recorded anchors stands on a pillar tile, while two swarms
    // spawned with a pillar under the body - so the crawl checks the tile it lands on, not the body.
    if (!free(run, to.x, to.y)) continue;
    const gap = Math.max(Math.abs(tile.x - to.x), Math.abs(tile.y - to.y));
    classes[gap < distance ? "closer" : gap === distance ? "level" : "farther"].push(step);
  }
  const closer = BEES.closer[index];
  const roll = run.random();
  const order = roll < closer ? ["closer", "level", "farther"]
    : roll < closer + BEES.level[index] ? ["level", "closer", "farther"] : ["farther", "level", "closer"];
  const options = order.map((name) => classes[name]).find((list) => list.length > 0);
  if (!options) return;
  const heading = bee.heading;
  const inClass = heading && options.some((step) => step.x === heading.x && step.y === heading.y);
  const allowed = heading && free(run, here.x + heading.x, here.y + heading.y);
  // Momentum: the heading is a crawl of this class, or - with BEES.hold - the blunder the class
  // disagrees with but the arena allows.
  if (!inClass && !(allowed && run.random() < BEES.hold)) bee.heading = nearestHeading(run, options, heading);
  const step = bee.heading;
  PathFinder.calculateWalkRoute(bee.npc, here.x + step.x, here.y + step.y);
}

/**
 * Capture (R6, 41 deaths): a killed swarm does not vanish. It is prevented from dying (the
 * engine would remove it) and runs live's cycle itself: the despawn animation on the death
 * animation's own tick - the later of the tick after the killing hit and three ticks after its
 * last step - the teleport home three ticks later with its sequence reset, and back up at home
 * fifty ticks after that. Its home tile never changes and no spawn animation plays again.
 */
function beeBeforeDeath(event) {
  const npc = event.npc;
  const run = npc?.__colosseumRun;
  const bee = run?.bees.find((swarm) => swarm.npc === npc);
  if (!bee) return;
  event.preventDeath = true;
  if (bee.down) return;
  const { Animation } = Shared.core();
  // The engine's own death-animation rule, from the step the run took (a bee crawls every other tick).
  const sinceStep = bee.lastStep == null ? BEES.despawnGap : run.waveTicks - bee.lastStep;
  const delay = Math.max(1, BEES.despawnGap - sinceStep);
  bee.down = true;
  bee.reviveAt = Infinity;
  bee.moveFrom = Infinity;
  Shared.later(run, delay, () => {
    if (npc.isRegistered()) npc.performAnimation(new Animation(BEES.downAnim));
  });
  Shared.later(run, delay + BEES.despawnGap, () => {
    if (!npc.isRegistered()) return;
    const homeLocation = Shared.loc(bee.home);
    npc.teleportInView?.(homeLocation) ?? npc.moveTo?.(homeLocation);
    bee.heading = null;
    npc.performAnimation?.(new Animation(-1));
    // Capture: the same block takes every option (enabled_ops 0b00000), the model (32709 - the
    // swarm is invisible at home) and the health bar (id 0 removed). Examine stays: it is the
    // client's own entry, which is why a right-click on the empty tile still names the swarm.
    npc.setEnabledOps?.(0);
    npc.setModelCustomisation?.([{ slot: 0, modelId: BEES.downModel }]);
    npc.removeHeadbar?.(0);
    bee.reviveAt = run.waveTicks + BEES.homecoming;
    bee.moveFrom = bee.reviveAt + (BEES.firstStep - BEES.homecoming);
  });
}

function tendBees(run) {
  const { Animation } = Shared.core();
  const player = run.player;
  const tile = playerAt(run);
  const level = tier(run, "bees");
  for (const bee of run.bees) {
    if (!bee.npc?.isRegistered?.()) {
      // The engine should never take a swarm out (beeBeforeDeath keeps it): put one back at home.
      if (bee.npc) {
        run.hazards.delete(bee.npc);
        bee.npc = null;
      }
      if (!bee.home) continue;
      bee.npc = spawnHazard(run, NPC.BEES, bee.home);
      bee.npc?.performAnimation?.(new (Shared.core().Animation)(BEES.spawnAnim));
      bee.npc?.setCrawling?.(true);
      bee.down = false;
      bee.heading = null;
      continue;
    }
    if (bee.down) {
      if (run.waveTicks < bee.reviveAt) continue;
      bee.down = false;
      bee.heading = null;
      bee.npc.setHitpoints(1);
      // Capture: back to the type's own option (Attack) and its own model, fifty ticks after the
      // teleport; the first crawl comes five ticks later.
      bee.npc.setEnabledOps?.(BEES.attackOp);
      bee.npc.setModelCustomisation?.(null);
    }
    if (run.waveTicks % BEES.moveEvery === 0 && run.waveTicks >= (bee.moveFrom ?? 0)) {
      beeStep(run, bee, tile);
      bee.lastStep = run.waveTicks;
    }
    if (!covers(bee.npc, tile)) continue;
    const protectedFromPoison = !player.getCombat().getPoisonImmunityTimer().finished();
    const damage = randomInclusive(BEES.sting.min, BEES.sting.max)
      * (level >= BEES.harderAt ? 2 : 1);
    bee.npc.performAnimation(new (Shared.core().Animation)(BEES.sting.anim));
    run.hurt(protectedFromPoison ? Math.max(1, Math.floor(damage / 2)) : damage, "GREEN");
    // Capture (R1 t512-514): the swarm's poison starts at 10 (varp 102 decays 10, 9, 8...),
    // where the Wiki's page says 1 - the recording wins here.
    Shared.core().CombatFactory.poisonEntity(player, 10, 1);
  }
}

// ---------------------------------------------------------------- solarflare

/**
 * The perimeter of a square of tiles, clockwise from its south-west corner (west edge up, north edge
 * east, east edge down, south edge west), each tile marked with whether it is a corner: the path a
 * Solarflare orb crawls round.
 */
function squareRing({ minX, minY, maxX, maxY }) {
  const tiles = [];
  const push = (x, y) => tiles.push({ x, y, corner: (x === minX || x === maxX) && (y === minY || y === maxY) });
  for (let y = minY; y < maxY; y++) push(minX, y);
  for (let x = minX; x < maxX; x++) push(x, maxY);
  for (let y = maxY; y > minY; y--) push(maxX, y);
  for (let x = maxX; x > minX; x--) push(x, minY);
  return tiles;
}

/** The ring's corner nearest the arena's middle: where its orb appears (capture). */
function startIndex(path) {
  let best = 0;
  let bestDistance = Infinity;
  path.forEach((tile, index) => {
    if (!tile.corner) return;
    const distance = Math.max(Math.abs(tile.x - ARENA_MIDDLE.x), Math.abs(tile.y - ARENA_MIDDLE.y));
    if (distance < bestDistance) {
      bestDistance = distance;
      best = index;
    }
  });
  return best;
}

function spawnSolarflare(run) {
  const rings = run.wave + 1 >= Shared.FINAL_WAVE ? SOLARFLARE_RINGS.sol : SOLARFLARE_RINGS.wave;
  const orbs = [];
  // One orb per ring, all four on the wave's first tick (capture).
  for (const bounds of rings) {
    const path = squareRing(bounds);
    const index = startIndex(path);
    const npc = spawnHazard(run, NPC.SOLAR_FLARE, path[index]);
    // Capture: an orb crawls the ring (live's every move is a crawl, never a walk).
    npc?.setCrawling?.(true);
    if (npc) orbs.push({ npc, path, index, nextStep: 1, movedAt: -1 });
  }
  run.solarflare = orbs.length > 0 ? { orbs } : null;
}

/** Turns off the active protection prayer (live turns it off silently). True if one was on. */
function disableProtectionPrayer(run) {
  const { PrayerHandler } = Shared.core();
  const active = PrayerHandler.PROTECTION_PRAYERS.filter((prayer) => run.player.getPrayerActive()[prayer]);
  for (const prayer of active) PrayerHandler.deactivatePrayer(run.player, prayer, false);
  return active.length > 0;
}

/**
 * An orb's hit, one tick from now (every live landing is one tick after either the step-off tick
 * or the resting tick it was decided on - this phase runs before movement, so the rest pulse is
 * decided one tick after the live tick it belongs to, and both come out at landing = phase + 1).
 */
function solarflareHit(run) {
  Shared.later(run, 1, () => {
    if (run.stage === "wave") run.hurt(randomInclusive(SOLARFLARE_DAMAGE.min, SOLARFLARE_DAMAGE.max));
  });
}

function tendSolarflare(run, { harmless = false } = {}) {
  const flare = run.solarflare;
  const level = SOLARFLARE[tier(run, "solarflare")];
  if (!flare || !level) return;
  const player = playerAt(run);
  for (const orb of flare.orbs) {
    if (!orb.npc?.isRegistered()) continue;
    // Capture (four live runs, 29 landings, every one with its hit): the orb burns the player who
    // stands on it EVERY tick it rests there, and when it moves off a tile the player stood on at
    // the start of the tick. Both hitsplat in the tick after the live tick that decided them. The
    // tick the orb steps ONTO the player does nothing (a move, not a rest), a tile swap does
    // nothing (16 clean crossings), and leaving before the orb's
    // move dodges the step-off.
    const shared = sameTile(at(orb.npc), player);
    if (run.waveTicks < orb.nextStep) {
      // The rest: the tick that just ended was a resting one with the player on the orb (not the
      // arrival tick, when the orb moved). R8: a 7-tick corner rest under the player,
      // six hits, one per resting tick.
      if (!harmless && shared && orb.movedAt !== run.waveTicks - 1) solarflareHit(run);
      continue;
    }
    orb.index = (orb.index + 1) % orb.path.length;
    const next = orb.path[orb.index];
    Shared.core().PathFinder.calculateWalkRoute(orb.npc, next.x, next.y);
    orb.movedAt = run.waveTicks;
    // Capture: four tiles a side at a two-tick interval, then seven ticks held on the corner.
    orb.nextStep = run.waveTicks + (next.corner && level.cornerRest > 0 ? level.cornerRest : level.moveEvery);
    if (!shared || harmless) continue;
    // Capture (R9, four times): tier III turns the protection prayer off on the
    // step-off tick itself, one tick before the hitsplat, and only when one was on.
    if (level.disablesPrayer && disableProtectionPrayer(run)) {
      run.player.sendMessage(SOLARFLARE_DISABLE_MESSAGE);
    }
    solarflareHit(run);
  }
}

// ---------------------------------------------------------------- molten sand

function addSand(run, tile, permanent, kind = "strong", look = null) {
  const key = `${tile.x},${tile.y}`;
  const existing = run.sand.get(key);
  if (existing) {
    existing.permanent ||= permanent;
    return;
  }
  const { GameObject, ObjectManager } = Shared.core();
  // Capture: live places each pool with its own rotation (0-3 all appear in the kill tick's loc_anim).
  const face = Math.floor(run.random() * 4);
  const shape = look ?? (kind === "sol" ? SAND_LOC.holyFire : SAND_LOC.pool);
  const object = new GameObject(shape.id, Shared.loc(tile), shape.shape, face, run.area);
  ObjectManager.register(object, true);
  run.sand.set(key, { object, permanent, kind });
}

function lavaSpawnSound(run, tile, large) {
  Shared.areaSound(run.player, large ? LAVA_SOUND.large : LAVA_SOUND.small, { x: tile.x, y: tile.y, z: 0 },
    { radius: LAVA_SOUND.radius, delay: LAVA_SOUND.delay });
}

function hasSand(run, tile) {
  return run.sand.has(`${tile.x},${tile.y}`);
}

/** A free tile without sand next to `tile` (or already promised in `taken`), or null. */
function nearbyFreeTile(run, tile, taken = []) {
  const options = [];
  for (let dx = -1; dx <= 1; dx++) {
    for (let dy = -1; dy <= 1; dy++) {
      const option = { x: tile.x + dx, y: tile.y + dy };
      if ((dx !== 0 || dy !== 0) && free(run, option.x, option.y) && !hasSand(run, option)
        && !taken.some((other) => other.x === option.x && other.y === option.y)) options.push(option);
    }
  }
  return options.length > 0 ? options[Math.floor(run.random() * options.length)] : null;
}

/**
 * Where a side pool goes: its own tile when that is free, else any free tile around the TARGETED
 * tile (capture, R5, Reentry III's second and third javelins: with the south-west and west tiles
 * already sand, the pools went to the north-west and north of the target, and to its south-east -
 * never beside the taken tile, which two of them are not even next to).
 */
function sideTile(run, target, own, taken) {
  const own_ok = free(run, own.x, own.y) && !hasSand(run, own) && !taken.some((t) => t.x === own.x && t.y === own.y);
  return own_ok ? own : nearbyFreeTile(run, target, taken);
}

/** Reentry: where a sky javelin lands (its impact tick). */
function javelinLanded(run, tile) {
  const level = tier(run, "reentry");
  if (!run || level === 0 || run.stage !== "wave") return;
  const permanent = level >= 2;
  addSand(run, tile, permanent);
  lavaSpawnSound(run, tile, level >= 2);
  if (level < 2) return;
  // Reentry II melts the tile south-west of the target, III also the one west of it (the Wiki).
  const wanted = level >= 3 ? [{ x: tile.x - 1, y: tile.y - 1 }, { x: tile.x - 1, y: tile.y }] : [{ x: tile.x - 1, y: tile.y - 1 }];
  const chosen = [];
  for (const own of wanted) {
    const side = sideTile(run, tile, own, chosen);
    if (side) chosen.push(side);
  }
  const { Projectile } = Shared.core();
  for (const side of chosen) {
    new Projectile(Shared.loc(tile), Shared.loc(side), null, SPLASH.projectile, 0, SPLASH.travel, 0, 0, run.area)
      .withAngle(SPLASH.angle).withProgress(SPLASH.progress).sendProjectile();
  }
  Shared.later(run, SPLASH.landsAfter, () => {
    if (run.stage !== "wave") return;
    for (const side of chosen) {
      addSand(run, side, permanent, "strong", run.random() < 0.25 ? SAND_LOC.sideA : SAND_LOC.sideB);
    }
  });
}

function tendSand(run) {
  const tile = playerAt(run);
  const pool = run.sand.get(`${tile.x},${tile.y}`);
  if (!pool) return;
  const strength = SAND[pool.kind];
  run.hurt(randomInclusive(strength.min, strength.max));
}

/**
 * A temporary pool's tile goes back to being plain floor. Capture (R3 t2299, R5 t473 and
 * t792, on the wave-completion tick three ticks before the intermission opens): live swaps the loc
 * for `invisible_type8_nonblocking` (29733) with the pool's own shape and rotation - a loc change,
 * not a despawn. There is no animation (10814 is the kill tick's) and no loc_del; the tile is left
 * free and walkable.
 */
const SAND_GONE = 29733;

function clearSand(run, all) {
  const { GameObject, ObjectManager } = Shared.core();
  for (const [key, pool] of run.sand) {
    if (!all && pool.permanent) continue;
    if (all) {
      ObjectManager.deregister(pool.object, true);
    } else {
      const object = pool.object;
      ObjectManager.replaceInPlace(
        object,
        new GameObject(SAND_GONE, object.getLocation(), object.getType(), object.getFace(), run.area),
      );
    }
    run.sand.delete(key);
  }
}

// ---------------------------------------------------------------- totems

function totemTile(run, enemy) {
  const { x, y } = at(enemy);
  const southWest = { x: x - 1, y: y - 1 };
  return free(run, southWest.x, southWest.y) ? southWest : nearbyFreeTile(run, southWest);
}

function sendHeal(run, totem, enemy, amount) {
  const { Animation, Graphic, Projectile } = Shared.core();
  totem.performAnimation(new Animation(TOTEM.anim));
  // Capture (R3 t143/149/155...): the heal projectile starts 90 cycles in and
  // ends at 180 - a six-tick flight - at angle 0 from progress 0, flying at wire heights 220 -> 138
  // quarter-units; createProjectile takes tile units and multiplies by four.
  const shot = Projectile.createProjectile(totem, enemy, TOTEM.projectile, TOTEM.start, TOTEM.travel, 220 / 4, 138 / 4);
  shot.withAngle?.(TOTEM.angle);
  shot.withProgress?.(TOTEM.progress);
  shot.sendProjectile();
  const ticks = Math.ceil(TOTEM.travel / 30);
  Shared.later(run, ticks, () => {
    // Capture (R3, 12 of 12): a heal whose totem dies before it lands is lost.
    if (!alive(totem) || !alive(enemy)) return;
    const max = enemy.getMaxHitpoints?.() ?? enemy.getHitpoints();
    const healed = Math.min(max, enemy.getHitpoints() + amount) - enemy.getHitpoints();
    enemy.setHitpoints(Math.min(max, enemy.getHitpoints() + amount));
    // Capture: the healed enemy gets a heal splat and the totem's own beam graphic.
    if (healed > 0) enemy.showHitsplat?.(healed, { mine: Shared.HEAL_SPLAT, others: Shared.HEAL_SPLAT });
    enemy.performGraphic(Object.assign(new Graphic(TOTEM.impact), { delay: 0, height: 0 }));
  });
}

function tendTotems(run) {
  if (tier(run, "totemic") === 0) return;
  for (const enemy of run.npcs) {
    if (!alive(enemy)) continue;
    const max = enemy.getMaxHitpoints?.() ?? enemy.getHitpoints();
    let record = run.totems.get(enemy);
    if (record?.totem && !alive(record.totem)) {
      removeHazard(run, record.totem);
      record.totem = null;
      record.respawnAt = run.waveTicks + TOTEM.respawnTicks;
    }
    const wounded = enemy.getHitpoints() * 2 <= max;
    if (!record?.totem && wounded && run.waveTicks >= (record?.respawnAt ?? 0)) {
      const tile = totemTile(run, enemy);
      const totem = tile ? spawnHazard(run, NPC.TOTEM, tile) : null;
      if (!totem) continue;
      record = { totem, nextHeal: run.waveTicks + TOTEM.firstHeal, respawnAt: 0 };
      run.totems.set(enemy, record);
    }
    // Capture: a totem turns to face the enemy it heals every tick.
    if (record?.totem && alive(record.totem)) record.totem.setMobileInteraction?.(enemy);
    if (!record?.totem || run.waveTicks < record.nextHeal) continue;
    if (enemy.getHitpoints() >= max) continue;
    const sol = enemy === run.solFight?.npc;
    sendHeal(run, record.totem, enemy, sol ? SOL_TOTEM.heal : Math.floor(max * TOTEM.healShare));
    record.nextHeal = run.waveTicks + (sol ? SOL_TOTEM.every : TOTEM.healEvery);
  }
}

// ---------------------------------------------------------------- Echo Sol's totems

/**
 * Raging Echoes' Echo Sol Heredit (Wiki): at each phase change "he will spawn multiple Healing Totems that, after a delay,
 * will begin healing" him for 17 HP per totem, shot down with no tick delay; the last phase's stand "in the corners of the
 * arena". Ours: two totems per phase change at free tiles of the middle block, four in the corners for the last; the first heal
 * seven ticks after they rise, then every six (the Totemic modifier's timing, Hazards.TOTEM).
 */
const ECHO_TOTEM = { heal: 17, perPhase: 2 };

function echoTotems(run, corners) {
  const fight = run.solFight;
  if (!fight?.echo) return;
  const { minX, maxX, minY, maxY } = Patterns.ARENA;
  const wanted = corners
    ? [{ x: minX + 1, y: minY + 1 }, { x: maxX - 1, y: minY + 1 }, { x: minX + 1, y: maxY - 1 }, { x: maxX - 1, y: maxY - 1 }]
    : Array.from({ length: ECHO_TOTEM.perPhase }, () => beeTile(run));
  run.echoTotems ??= [];
  for (const tile of wanted) {
    const spot = tile && (free(run, tile.x, tile.y) ? tile : nearbyFreeTile(run, tile));
    const totem = spot ? spawnHazard(run, NPC.TOTEM, spot) : null;
    if (totem) run.echoTotems.push({ totem, nextHeal: run.waveTicks + TOTEM.firstHeal });
  }
}

function tendEchoTotems(run) {
  const sol = run.solFight?.npc;
  if (!run.echoTotems?.length || !alive(sol)) return;
  for (const record of run.echoTotems) {
    if (!alive(record.totem)) continue;
    record.totem.setMobileInteraction?.(sol);
    if (run.waveTicks < record.nextHeal) continue;
    record.nextHeal = run.waveTicks + TOTEM.healEvery;
    if (sol.getHitpoints() < sol.getMaxHitpoints()) sendHeal(run, record.totem, sol, ECHO_TOTEM.heal);
  }
}

// ---------------------------------------------------------------- volatility

function explosionGfx(kind) {
  if (kind === "sol") return EXPLOSION_GFX.sol;
  if (kind === "manticore") return EXPLOSION_GFX.manticore;
  if (kind === "javelin" || kind === "shockwave") return EXPLOSION_GFX.colossus;
  if (kind === "minotaur") return EXPLOSION_GFX.minotaur;
  return EXPLOSION_GFX.human;
}

/** The gib is scenery and outlasts the chest appearing on the victory tick. */
function removeSolGib(run) {
  const gib = run.solGib;
  if (!gib) return;
  run.solGib = null;
  run.area.detach(gib);
  Shared.api().removeNpc(gib);
}

/** An enemy has died: its totem goes, and under Volatility it explodes as it leaves the world. */
function enemyDied(run, npc, kind) {
  const record = run.totems.get(npc);
  if (record) {
    removeHazard(run, record.totem);
    run.totems.delete(npc);
  }
  if (tier(run, "volatility") === 0 || kind !== "sol") return;
  const { x, y } = at(npc);
  // RSProx 237/01150 t14991-15003: Sol's gib is at his origin, with the blast at his centre. His
  // death keys on the killing hit (ten ticks before his del), not on leaving the world - and his
  // explosion is the full Volatility one (t15000): the gib playing the colossi gib animation
  // (10836), the blast graphic, the fireblast wave, the sound and the damage.
  Shared.later(run, SOL_EXPLOSION.delay, () => {
    if (run.stage === "ended" || run.dying) return;
    run.solGib = run.spawnNpc(SOL_EXPLOSION.gib, { x, y });
    run.solGib?.performAnimation?.(new (Shared.core().Animation)(GIBS.colossus.anim));
    run.solGib?.setFlag?.(Shared.core().NPC.WALK_THROUGH_ENTITIES_FLAG);
    Shared.later(run, SOL_EXPLOSION.gibTicks, () => removeSolGib(run));
    explode(run, npc, kind);
  });
}

/**
 * The Volatility explosion itself, whatever exploded: the blast graphic at the enemy's middle
 * tile, a fireblast wave running out over the blast area, the sound and the damage.
 * Capture (R2, every explosion): the wave covers exactly the blast/damage area - the footprint
 * grown by the reach on every side (a 3x3 for a 1x1 at tier I, 4x4 for the 2x2 jaguar at t547,
 * 5x5 for a 3x3 at tier I, 7x7 for the Manticore at II) - and every tile's delay is twice its
 * Chebyshev distance from the middle tile, the anchor plus half the size rounded down (the
 * jaguar's from its anchor, a 3x3's from its centre): 0 mismatches across all samples. The
 * explosion graphic goes on that same middle tile.
 */
function explode(run, npc, kind) {
  const level = tier(run, "volatility");
  if (level === 0 || run.stage === "ended") return;
  const { Graphic } = Shared.core();
  const { x, y } = at(npc);
  const size = npc.getSize?.() ?? 1;
  const reach = Math.min(level, 2);
  const middle = { x: x + Math.floor((size - 1) / 2), y: y + Math.floor((size - 1) / 2) };
  const sender = run.player.getPacketSender();
  sender.sendGraphic(Object.assign(new Graphic(explosionGfx(kind)), { delay: 0, height: 0 }), Shared.loc(middle));
  for (let dx = -reach; dx < size + reach; dx++) {
    for (let dy = -reach; dy < size + reach; dy++) {
      if (!free(run, x + dx, y + dy)) continue;
      const distance = Math.max(Math.abs(middle.x - (x + dx)), Math.abs(middle.y - (y + dy)));
      sender.sendGraphic(Object.assign(new Graphic(FIREBLAST_GFX), { delay: distance * 2, height: 0 }),
        Shared.loc({ x: x + dx, y: y + dy }));
    }
  }
  // Capture (R2): everyone gets 7970 at tier I (the size-3 colossi too); from tier II everyone
  // gets 7992 (1x1 humans included). The tier picks the sound, not the enemy's size.
  Shared.areaSound(run.player, Shared.SOUND[level >= 2 ? "VOLATILITY_EXPLOSION_LARGE" : "VOLATILITY_EXPLOSION"],
    { x: middle.x, y: middle.y, z: 0 }, { radius: 8 });
  const tile = playerAt(run);
  const inside = tile.x >= x - reach && tile.x < x + size + reach && tile.y >= y - reach && tile.y < y + size + reach;
  // The player's tile as the tick began, the same convention as the sand's: live damages the
  // start-of-tick tile (168 of 172 explosions, against 118 of 134 for the end-of-tick one).
  if (inside) run.hurt(randomInclusive(EXPLOSION.min, EXPLOSION.max));
  if (level >= 3 && free(run, middle.x, middle.y)) {
    // The same pool and sound as Reentry I's (R3: pool_1 and 7973 on the kill's tick); not
    // recorded under Reentry II, where the Wiki only makes it permanent.
    addSand(run, middle, tier(run, "reentry") >= 2);
    lavaSpawnSound(run, middle, false);
  }
}

/**
 * An enemy leaves the world (the del tick). Capture (R2, every death): the Volatility explosion
 * is this whole tick - the gib on its own tile, then the explosion itself (explode above).
 */
function enemyLeft(run, npc, kind) {
  const level = tier(run, "volatility");
  if (level === 0 || kind === "sol" || run.stage === "ended") return;
  const { Animation } = Shared.core();
  const { x, y } = at(npc);
  const gib = GIBS[kind === "javelin" || kind === "shockwave" ? "colossus" : kind] ?? GIBS.human;
  const scenery = run.spawnNpc(gib.npc, { x, y });
  scenery?.performAnimation(new Animation(gib.anim));
  scenery?.setFlag?.(Shared.core().NPC.WALK_THROUGH_ENTITIES_FLAG);
  Shared.later(run, GIB_TICKS, () => {
    if (!scenery) return;
    run.area.detach(scenery);
    Shared.api().removeNpc(scenery);
  });
  explode(run, npc, kind);
}

// ---------------------------------------------------------------- the run's hooks

function waveStarted(run) {
  // Capture: the jar the swarms arrive in is thrown at the wave's own start tick (R2 t152/344/
  // 614/854 and R6 t185/395/.../2189: the falling-jar sound at the wave's first tick, its two
  // breaks 123 and 143 client cycles later, one jar per swarm launched five tiles north of its
  // landing tile) - the swarm NPCs themselves only come in five ticks into the wave. In wave 12
  // this runs three ticks after Sol lands (see SolHeredit.land).
  if (tier(run, "bees") > 0) {
    const count = tier(run, "bees");
    const tile = { x: JAR.soundTile.x, y: JAR.soundTile.y, z: 0 };
    Shared.areaSound(run.player, Shared.SOUND.BEE_JAR_FALLING, tile, { radius: 15 });
    Shared.areaSound(run.player, Shared.SOUND.BEE_JAR_BREAK, tile, { radius: 15, delay: 123 });
    Shared.areaSound(run.player, Shared.SOUND.BEE_JAR_BREAK_B, tile, { radius: 15, delay: 143 });
    const homes = [];
    for (let i = 0; i < count; i++) {
      const home = beeTile(run);
      if (!home) continue;
      homes.push(home);
      throwJar(run, home);
    }
    Shared.later(run, BEES.spawnTicks, () => {
      if (run.stage !== "wave") return;
      for (const home of homes) spawnBees(run, home);
    });
  }
  if (tier(run, "solarflare") > 0) spawnSolarflare(run);
}

function tick(run) {
  if (run.stage !== "wave") return;
  tendBees(run);
  tendSolarflare(run);
  tendSand(run);
  tendTotems(run);
  tendEchoTotems(run);
}

/**
 * Volatility's wave 12: the orbs kept past Sol's kill go on patrolling until the chest tick, when
 * `cleared` removes them with everything else. 231/911282 (normal world, Solarflare I + Volatility I):
 * kill t11388, the four orbs crawl on t11392/11394/11396/11398 (the corner hold, then a tile every
 * two ticks) and all four are deleted with the chest (50741) on t11399. The recording never has the
 * player on an orb after the kill, so whether one still burns is unknown: here they no longer hurt.
 */
function tendKeptSolarflare(run) {
  tendSolarflare(run, { harmless: true });
}

/** A wave is over: swarms, the orbs and totems go, and so does any sand that isn't permanent. */
function waveEnded(run, { keepSolarflare = false } = {}) {
  const kept = new Set(keepSolarflare ? (run.solarflare?.orbs ?? []).map((orb) => orb.npc) : []);
  for (const npc of run.hazards) {
    if (!kept.has(npc)) removeHazard(run, npc);
  }
  run.bees = [];
  if (!keepSolarflare) run.solarflare = null;
  run.totems.clear();
  run.echoTotems = [];
  clearSand(run, false);
}

function cleared(run) {
  waveEnded(run);
  clearSand(run, true);
}

module.exports = {
  echoTotems, NPC, PILLARS, SOLARFLARE_RINGS, ARENA_MIDDLE, squareRing, startIndex, addSand, hasSand, javelinLanded, enemyDied, enemyLeft, waveStarted, tick, tendKeptSolarflare, waveEnded, cleared, removeSolGib,
};

module.exports.register = function registerColosseumHazards(api) {
  api.onNpcBeforeDeath(beeBeforeDeath);
};
module.exports.beeBeforeDeath = beeBeforeDeath;
module.exports.beeTile = beeTile;
module.exports.tendEchoTotems = tendEchoTotems;
module.exports.ECHO_TOTEM = ECHO_TOTEM;
module.exports.SAND_LOC = SAND_LOC;
