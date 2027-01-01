"use strict";

/**
 * Path of Apmeken, Ba-Ba (Ape-ex Predator). Wiki: https://oldschool.runescape.wiki/w/Ba-Ba
 *
 * Ba-Ba slams the ground under her target and throws a great rock at everyone, which rubble,
 * sarcophagi, baboons or a neighbour share with you. Baboons come and go, wearing down the
 * sarcophagi (which then spit debris). At 66% and 33% she knocks everyone to the pit's edge
 * and rolls waves of boulders at them, one cracked boulder in each wave.
 *
 * Where the numbers come from. Captures are rev/rec/tick; no recording after the 25 June 2025
 * rework has a rock throw or a baboon, so those timings are from before it (rev 223-227).
 *
 * Wiki:
 * - Melee max 24, fully blocked by Protect from Melee (June 2025). 2 points per damage.
 * - Next to cover the rock does nothing, "always split completely" (June 2025); it costs rubble
 *   10, a sarcophagus 30 and a baboon 12. Rubble has 10 health and 10 more per extra player.
 *   Standing by another player also shares it. Destroyed rubble brings the next rockfall.
 * - Thresholds 66% and 33%. Ten sets of boulders. Melee ends the set early.
 * - Boulder hitpoints: the Boulder page's table by team size and path level. The cracked one has
 *   the same, and ranged always lands its maximum on it.
 * - Baboons: 1-4 by group size, 10 hitpoints, always take a maximum hit, two banana peels with
 *   Jungle Japes (June 2025). They hit a sarcophagus for 20.
 * - Shaking Things Up: slam area 5x5 -> 7x7. Boulderdash faster. Peel stun 3 seconds.
 *
 * Captures:
 * - Ids and timing: spawn 9752, melee lands on its animation (234/03280 6171-6185).
 * - Rockfall: 2250 at path 0 lands 6 ticks later, 2251 at paths 3-6 lands in 4 (79 samples across
 *   41 fights; path 2 unseen, taken from the Wiki's level 2 step). Marks the player's tile and
 *   the middle of each rubble. Rubble tiles: the 36 captured in those fights.
 * - Rock: thrown 7 ticks before it lands, projectile 90-210, angle 40 (223/00014 3250-3257).
 * - Slam: rings of shadow 30 cycles apart, landing 4 ticks later or 5 with Shaking Things Up;
 *   1103 at 6 cycles per ring (00014 3240-3244, 00101 17930-2). The stomp under her: 2 ticks.
 * - Boulder phase: 9748 on her throne, scream +2 with 11780, first set +2, every 8 ticks (6 with
 *   Boulderdash: 00553, 00554, 01757), boulders 2 after each throw from (3813, 5401-5413) and gone
 *   16 ticks later, 9751 back to 11778 both times (234/03280 6191-6246, the transformations at 409 and
 *   514).
 * - Sarcophagus: 45752 -> 45753; first shots after 5-6 ticks, every 3, 2-3 a time, projectile
 *   90 cycles at angle 41-44 (01757 30735-30747, 01844, 01845).
 * - Baboons: 9753; 3 ticks between shots, 2243 from height 17 at 4 cycles a tile (00014 3269-3274).
 *
 * Parity notes from a rev 243 solo Expert kill (one live sample unless a count says otherwise):
 * - A destroyed boulder is removed on the tick after the killing hit and rolls that one last tile: 5 of 5 in
 *   the capture (392-393, 396-397, 401-402, 479-480, 502-503), where ours lived five ticks and stopped.
 * - A block rolls seven waves, not ten: 20 blocks of exactly 7 across 9 public fights, and the block is 46
 *   ticks long against our 62.
 * - Two baboons arrive in a solo raid, on one tick (352, 564); public parties of 3 to 8 get 2 to 6.
 * - Her boulder phase is armed at 66% and 33% and ends on a melee hit: magic and ranged fire leaves it
 *   running and her in the digging body, and she is targetable from her first throw of the block (not across
 *   the leap). That rule and the one below are the player's own reading of live, not something the captures
 *   settle: they show her targetable in the digging form but no captured attack input lands on her mid-leap.
 * - The slam's landing covers a solid block out to its penultimate ring, corners included (the 1103s at
 *   delay 6 x distance, diagonals such as (3806,5401) among them); its outermost ring is only the four
 *   cardinal tips at delay 18, 2 to 4 tiles and never a corner over 23 public slams.
 * - A rock thrown at a boulder the player has already shot dead is harmless from the launch: 10 kills, no
 *   contact, and the player stood inside the dying boulder's box at +2 or +3 in six of them. No sample has him
 *   there at launch or launch + 1, so "stops colliding the tick the shot is launched" is the player's rule.
 * - The rock throw lands at message + 7, the slam's landing at its shadows + 5 and the rockfall at the mark
 *   + 6: 3 of 3, 51 of 51 and 6 of 6. A countdown armed in the attack phase and decremented in the same tick's
 *   room phase lost its first tick and landed each a tick early, here and in every other clock in the room.
 * - Her body waits four ticks on its death animation and the "Challenge complete" is on that removal: hit 568,
 *   animation 569, `del` and complete 573, and animation to `del` +4 in about 20 public kills.
 * - The rock's impact behind cover is 1605 on the player and 1463 on the cover (3 of 3); the boulder
 *   knockback's `human_knockdown` (7210) is sent with a delay of 20 (1 of 1), and a rolling boulder spawns
 *   facing west.
 * - The Mind the Gap pit: a boulder that reaches a player standing on the wall column pushes him one tile
 *   past it; three ticks later "You're pushed straight into a deep pit! Ouch!" and a hit for his remaining
 *   hitpoints. Nothing is animated and the fall itself is silent (a rev 243 solo Expert 345 capture).
 * - She spawns facing (3812,5408), then turns to a player and steps at +6 (22 of 22). Only a player down in the
 *   arena is ever her target.
 * - While she throws she faces (3822,5408) from a tick after the digging form and never turns to a player, hit
 *   or not (6 of 6 blocks).
 * - Any melee attack ends a block, a zero included, on the tick its splat shows; a thrown wave still lands
 *   (public: 19 of 19 melee swings in blocks ended it, 3 of 3 waves in the air landed).
 * - A boulder phase ends with her turning to a player at once (6 of 6), but she swings no sooner than +5 and
 *   steps no sooner than +7, attacked or not.
 *
 * From three rev 243 solo raids (path 0, 2 and 3) and public rooms:
 * - Rockfall: she plays 9743 with the marks, 16 of 16, off her swing cadence. 6014 is a synth sound, 90 cycles
 *   in at path 2 and up, 150 below. First marks at +14, +16 and +18; after a boulder phase +15, +15, +21, +21.
 * - Leap: an exact move to her throne over 30 cycles, facing (3812,5408) (6 of 6).
 * - Scream: the exact move starts 5 cycles in, faces east and ends at 30 x (half the tiles to the wall, 1-4).
 * - She stands until +6 and then runs. Her health bar is 21.
 * - Behind cover: 1605 with no height and synth 3947 on the player; on rubble 1463 and a splat of 12 (type 17).
 *   Rubble's health bar is always up, and the leap crushes each pile, gone a tick later.
 * - Her baboons: 2243 homes and ends 80 + 3 x tiles cycles after the send; first step at +5 or later, first
 *   shot mostly +6; a sarcophagus is struck every 4 ticks (16 of 17).
 * - A slam turns her to a tile about ten off toward her target (the exact tile is a fit).
 *
 * Estimates (fits, from few samples):
 * - Slam by rings out, 24/15/10/6 x factor: 9 hits, raid level 0-555.
 * - Boulder collision 13-17 x factor, the path level on top of the cap (docs/tombs-of-amascut.md, "The cap on
 *   damage"). 844 (42, 45, 52) is raid level 750.
 * - Banana peel 6 x factor +- 1: 8 hits of 14-16 at raid level 520.
 * - Rock with no cover in a party, 25 x factor, the path level on top of the cap: 57-60 after the leagues'
 *   15%, 15 hits. About half of it on one raider with nobody beside them (28-29, 5 hits), cause unknown; that
 *   two neighbours take half each is ours.
 * - First baboons 42 ticks in and every 150 ticks: first 39-50 in 10 fights; 3 repeats.
 * - First slam on her third swing, then every
 *   fifth; rock 11+ ticks after rockfall on her next swing (11-25, 14 samples), 34 if no rubble fell.
 * - Sarcophagus reach by path level (width x depth): 7 x 10 at paths 5-6 (7 openings, up to 145
 *   shots); 5 x 8 at path 2 and 3 x 6 at path 0 are guesses from the Wiki's "wider".
 *
 * Still only from Near-Reality: the solo rock's 39 (no uncovered solo rock in any recording), the
 * falling rock's 19-24, the sarcophagus shot's 8-9 and Gotta Have Faith's 15% of missing prayer,
 * the baboon's 12, the pit's rows (y 5406-5410) and the "deep pit" message (never captured).
 */

const Shared = require("./Shared.TombsOfAmascut");
const Raid = require("./RaidState.TombsOfAmascut");

const SPAWN = { x: 3815, y: 5406, z: 0 };
const BOULDER_STARTS = [{ x: 3813, y: 5401 }, { x: 3813, y: 5404 }, { x: 3813, y: 5407 }, { x: 3813, y: 5410 }, { x: 3813, y: 5413 }];
const SARCOPHAGI = [
  { x: 3803, y: 5416 }, { x: 3808, y: 5416 }, { x: 3813, y: 5416 }, { x: 3818, y: 5416 },
  { x: 3803, y: 5400 }, { x: 3808, y: 5400 }, { x: 3813, y: 5400 }, { x: 3818, y: 5400 },
];
// Where rubble has fallen, its south-west tile: one pile from the north half, one from the south.
const RUBBLE_ROW_X = [3798, 3803, 3804, 3805, 3806, 3807, 3808, 3809, 3810, 3811, 3816];
const RUBBLE_TILES = [
  [...RUBBLE_ROW_X.map((x) => ({ x, y: 5413 })), ...[3803, 3805, 3809, 3811].map((x) => ({ x, y: 5407 })), ...[3803, 3805, 3806, 3810, 3811].map((x) => ({ x, y: 5408 }))],
  [...RUBBLE_ROW_X.map((x) => ({ x, y: 5401 })), ...[3803, 3804, 3805, 3808, 3811].map((x) => ({ x, y: 5406 }))],
];
const BABOON_SPAWN = { x: 3811, y: 5408 };
const PIT_WALL_X = 3798;
const PIT_MIN_Y = 5406;
const BOULDER_LIFE = 16;
const BOULDER_SIZE = 3;
/** How long the pit takes to kill after the push that starts it: live's message and hit are 3 ticks on. */
const PIT_DELAY = 3;
/** Live's knockback is five tiles (the one captured boulder contact went (3809,5409) -> (3804,5409)). */
const BOULDER_PUSH = 5;
/** Live rolls seven waves per block: 20 blocks of exactly 7 across 9 public fights. */
const BOULDER_SETS = 7;
/**
 * A player a boulder has knocked is not tested again for this many ticks, whichever boulder reaches him next:
 * live's one contact was 42 at 492 and the player free at 493, where ours was tested by the boulder a wave
 * behind on the next tick for a second hit.
 */
const BOULDER_GRACE = 3;
const THROW_TO_ROLL = 2;
const THROW_INTERVAL = 8;
const THROW_INTERVAL_DASH = 6;
const BOULDER_THROWN_FROM = { x: 3816, y: 5409 };
// Wiki, Boulder: hitpoints by team size (1-8) at path levels 0-1, 2-3 and 4+.
const BOULDER_HITPOINTS = [
  [25, 27, 31], [36, 39, 45], [47, 51, 58], [55, 60, 68], [62, 68, 77], [70, 77, 87], [77, 84, 96], [85, 93, 106],
];

const RUBBLE = 42838;
const SARCOPHAGUS = 45752; // open: + 1
const BANANA_PEEL = 45755;

const ANIMATION = {
  SPAWN: 9752, ATTACK: 9743, THROW_ROCK: 9744, FLY: 9748, THROW_BOULDERS: 9749, END_BOULDERS: 9751, PLAYER_FLYBACK: 9799,
  SLIP: 4030, COLLISION: 7210, SLIDE: 1114, BABOON_SPAWN: 9753, BABOON_RANGED: 9745, BABOON_MELEE: 9742,
};
const GRAPHIC = {
  SHADOW_END: 1103, SHADOW_SLOWEST: 1448, SHADOW_SLOW: 1447, SHADOW_FAST: 2111, SHADOW_RING: 1446, RUBBLE_FALL: 2250, ROCK_IMPACT: 1463,
  // `tob_sotetseg_sharedattack_impact`, the one live puts on a player behind cover when the rock lands.
  SHARED_IMPACT: 1605,
  SARCO_OPEN: 128, SARCO_IMPACT: 2265, SLIP: 1575, STUN: 245,
};
const SHADOW_RINGS = [GRAPHIC.SHADOW_SLOW, GRAPHIC.SHADOW_RING, GRAPHIC.SHADOW_FAST];
const SHADOW_RINGS_SHAKING = [GRAPHIC.SHADOW_SLOWEST, GRAPHIC.SHADOW_SLOW, GRAPHIC.SHADOW_RING, GRAPHIC.SHADOW_FAST];
const SHADOW_RINGS_STOMP = [GRAPHIC.SHADOW_FAST, GRAPHIC.SHADOW_FAST, GRAPHIC.SHADOW_FAST];
const SHADOW_RING_DELAY = 30;
const PROJECTILE = { ROCK: 2244, BOULDER: 2245, SARCO: 2246, BABOON: 2243 };
// Live's sounds for the fight, one sample: the boulder-wall travel (5960) per wave, the rockfall's impact
// (6014) at a 150-cycle delay, her defend (6017) on every hit, the baboon's shot (871), the slam's rings
// (3737 sent four times, 0/30/60/90 cycles, range 10) and the slam's landing (5972, range 7).
const SOUND = {
  THROW_ROCK: 6023, FLYBACK: 3201, BOULDERS: 5981, WALL_TRAVEL: 5960, RUBBLE: 5949, ROCK_IMPACT: 5987,
  ROCKFALL: 6014, SLIP: 2727, COLLISION: 6033, DEFEND: 6017, SHADOW_END: 5972, SHADOW_RINGS: 3737,
  BABOON_SHOT: 871, HURT: 519, COVERED: 3947, SPAWN: [5943, 6007, 6027, 5947, 6008, 6025],
};
/**
 * Live's six spawn sounds arrive 9, 11, 31, 70, 102 and 109 client cycles into the spawn's tick, in the
 * order above; the ids are the spawn scene's (5943, 6007, 6027, 5947, 6008, 6025).
 */
const SOUND_DELAY = { SPAWN: [9, 11, 31, 70, 102, 109], WALL_TRAVEL: 90, ROCKFALL: 150, ROCKFALL_FASTER: 90 };
const SOUND_RADIUS = { DEFEND: 10, SLAM_RINGS: 10, SHADOW_END: 7, BABOON_SHOT: 5 };
/** The slam's rings go out four times, 30 cycles apart, on the centre. */
const SLAM_RING_DELAY = 30;

const MAX_HIT = { MELEE: 24, ROCK_SOLO: 39, ROCK_PARTY: 25, RUBBLE: 19, SARCO: 8, BANANA: 6, BABOON: 12 };
const SLAM_BY_RING = [24, 15, 10, 6];
/** 123 of 128 live hits at the damage cap, and all 18 below it. */
const COLLISION = { min: 13, max: 17 };
const COVER_COST = { rubble: 10, sarcophagus: 30, baboon: 12 };
const RUBBLE_HEALTH = 10;
const SARCOPHAGUS_HEALTH = 100;
const SARCOPHAGUS_HIT = 20;
const SARCOPHAGUS_FIRST_SHOT = 6;
const SARCOPHAGUS_INTERVAL = 3;
const SARCOPHAGUS_SHOTS = { min: 2, max: 3 };
const SARCOPHAGUS_LANDS = 3;
const SARCOPHAGUS_REACH = [{ width: 3, depth: 6 }, { width: 5, depth: 8 }, { width: 7, depth: 10 }];
const FAITH_FACTOR = 0.15;
const BABOON_HITPOINTS = 10;
const BABOON_FIRST = 42;
const BABOON_RESPAWN = 150;
const BABOON_ATTACK_SPEED = 3;
/** Ticks between a baboon's blows on a sarcophagus. */
const BABOON_MELEE_SPEED = 4;
/** A new baboon is let go this many ticks on (first step at +5), and first shoots at +6. */
const BABOON_HOLD = 4;
const BABOON_FIRST_ATTACK = 6;
/** Live's baboon shot leaves after 67 cycles and ends 80 + 3 x tiles after the send, on a flat arc. */
const BABOON_DELAY = 67;
const BABOON_END = 80;
const BABOON_PER_TILE = 3;
const ATTACK_SPEED = 6;
/** The boulder knockback's `human_knockdown` (7210) carries a delay of 20 client cycles on the push tick. */
const KNOCKDOWN_DELAY = 20;
const FIRST_ROCKFALL = 16;
const ROCKFALL_AFTER_BOULDERS = 18;
/** She takes a player and takes her first step this many ticks after she spawns (22 of 22), and swings a tick on. */
const SPAWN_HOLD = 6;
const SPAWN_ATTACK_DELAY = 7;
/** After a boulder phase she turns at once, then stands: first swing at +5, first step at +7. */
const PHASE_HOLD = 7;
const PHASE_ATTACK_DELAY = 5;
/** While she throws boulders: hits don't turn her on their dealer, and nothing turns her from where she faces. */
const THROWING_FLAGS = ["combat:no-retaliate", "combat:keep-facing"];
/** Where live turns her a tick after she starts digging, and leaves her for the whole block (6 of 6). */
const THROWING_FACING = { x: 3822, y: 5408, z: 0 };
/** Live's splat on a pile of rubble that soaks a rock or is crushed by her leap, and its type. */
const RUBBLE_SPLAT = { amount: 12, type: 17 };
/** Where she faces as she spawns and on the leap to her throne. */
const LEAP_FACING = { x: 3812, y: 5408, z: 0 };
const ROCK_AFTER_FALL = 11;
const ROCK_AGAIN = 34;
const ROCK_LANDS = 7;
const FALL_AFTER_ROCK = 2;
const SLAM_EVERY = 5;
const PEEL_STUN = 5;
const TASK = { PERFECT: "Perfect Ba-Ba", SKIP: "No skipping allowed", RUSH: "I'm in a rush", EXPERT: "Ba-Bananza" };
/** The task's own line is "More than five rolling boulders were destroyed.", so the sixth is the first to fail it. */
const RUSH_BOULDERS = 5;
const EXPERT_PATH_LEVEL = 4;

/**
 * `Ape-ex Predator`, Ba-Ba's own track (`data/definitions/music-areas.json`, the arena's music area), and
 * `toa_ambience`, the raid's, outside her challenge. The ambience is named out loud rather than left to null
 * because the arena's own map area is already her track: null would let it run from the walk in, where live runs
 * the ambience. 730 is playing before 41 of 41 live challenge starts, her track then starts within 0-3 ticks
 * (+0 6, +1 18, +2 12, +3 5) and 730 comes back once the room is over (+0 13, +1 10, +2 18) - 19 public
 * rev 223-239 captures.
 */
const MUSIC_TRACK = 740;
const AMBIENCE_TRACK = 730;

class BaBaRoom extends Raid.Room {
  build() {
    this.baba = null;
    this.state = null;
    this.rubble = [null, null];
    this.nextRubble = [null, null];
    this.rockTiles = [];
    this.rubbleAt = 0;
    this.sarcophagi = SARCOPHAGI.map((tile, index) => ({ tile, index, health: SARCOPHAGUS_HEALTH, open: false, pending: 0 }));
    this.baboons = new Array(baboonSlots(this.teamSize)).fill(null);
    this.boulders = new Set();
    this.bouldersDestroyed = 0;
    this.dying = false;
    this.peels = new Map();
    this.contacts = new Map();
    this.settingsCache = {
      shaking: this.settings.isActive("SHAKING_THINGS_UP"),
      gap: this.settings.isActive("MIND_THE_GAP"),
      dash: this.settings.isActive("BOULDERDASH"),
      japes: this.settings.isActive("JUNGLE_JAPES"),
      faith: this.settings.isActive("GOTTA_HAVE_FAITH"),
    };
    this.resetSarcophagi();
  }

  onStart() {
    const { NpcIdentifiers, Animation } = Shared.core();
    const now = Shared.cycle();
    this.baba = this.spawn(NpcIdentifiers.BA_BA, SPAWN, { points: 2, face: 3 }); // Wiki, Chest: 2 points per damage
    if (!this.baba) return;
    this.baba.__toaBaba = true;
    // Routefinds (Combat.SMART_PATHING_FLAG), as the Path of Apmeken's soldier scarab does: her chase is the
    // route finder's, rebuilt every tick, so a rubble pile, a baboon or the boulder wall standing in her lane
    // is walked round instead of stopping the engine's one-checkpoint chase dead against it. No capture here
    // shows that stall - her recorded chases are on the open floor and every step of them is on the straight
    // lane to the player - so this is the room's rule rather than a measured defect.
    this.baba.setFlag("combat:smart-pathing");
    Shared.setHealthBar(this.baba, Shared.HEALTH_BAR.BABA);
    // Live's chases run when she is far off, and she stands through her spawn animation.
    this.baba.setPositionToFace?.(Shared.loc(LEAP_FACING));
    this.baba.setMovementSteps?.(2);
    this.baba.getMovementQueue().setBlockMovement(true);
    this.baba.performAnimation(new Animation(ANIMATION.SPAWN));
    // The four clocks are the cycle they fall due on, 0 for one that is not running (see `tick`).
    this.state = {
      shadowCycle: 3, slam: null, underneath: 2, rockDue: 0, fallAt: now + FIRST_ROCKFALL, rockImpactAt: 0, baboonAt: now + BABOON_FIRST,
      script: [], scriptDelay: 0, cracked: Shared.random(1, 3), lastHp: this.baba.getHitpoints(),
      boulders: false, phasesDone: 0, phasesWaiting: 0, target: null, wakeAt: 0,
    };
    this.stand(SPAWN_HOLD, SPAWN_ATTACK_DELAY);
    this.spawnSounds();
    this.openBossHud(this.baba);
  }

  lootSource() {
    return this.baba;
  }

  /**
   * The room's music: `Ape-ex Predator` while her challenge runs (live starts it 0-3 ticks after the start, and
   * the manager sends it a tick after), and the raid's ambience before it and once the room is over.
   */
  getMusicTrack() {
    return this.isStarted() ? MUSIC_TRACK : AMBIENCE_TRACK;
  }

  /** The spawn scene's six sounds, each at its own delay into the tick she lands on (9 to 109 cycles). */
  spawnSounds() {
    for (const player of this.challengePlayers()) {
      SOUND.SPAWN.forEach((id, index) => Shared.sound(player, id, SOUND_DELAY.SPAWN[index]));
    }
  }

  onComplete() {
    this.clearAdds();
    this.reportTasks();
  }

  allInvocations() {
    const on = this.settingsCache;
    return on.shaking && on.gap && on.dash && on.japes && on.faith;
  }

  failPerfect(reason) {
    this.raid.failTask(TASK.PERFECT, reason);
  }

  reportTasks() {
    const survivors = this.deathlessPlayers();
    if (survivors.length > 0) this.raid.completeTask(TASK.RUSH, survivors);
    if (survivors.length > 0 && this.settingsCache.dash) this.raid.completeTask(TASK.SKIP, survivors);
    if (!this.allInvocations()) return;
    if (this.teamSize >= 2) this.raid.completeTask(TASK.PERFECT);
    if (survivors.length > 0 && this.pathLevel() >= EXPERT_PATH_LEVEL) this.raid.completeTask(TASK.EXPERT, survivors);
  }

  /**
   * The Wiki's two boulder tasks: every boulder counts for the rush, a cracked one for its destroyer. A
   * destroyed boulder is taken off the field by `tickBoulders` itself, on the tick after the killing hit.
   */
  boulderDestroyed(boulder) {
    this.bouldersDestroyed++;
    if (boulder.__toaBoulder.cracked && boulder.__toaLastHit?.isPlayer?.()) {
      this.raid.failTask(TASK.SKIP, "You destroyed a weakened boulder.", boulder.__toaLastHit);
    }
    if (this.bouldersDestroyed > RUSH_BOULDERS) this.raid.failTask(TASK.RUSH, "More than five rolling boulders were destroyed.");
  }

  onReset() {
    this.clearAdds();
    if (this.baba) this.despawn(this.baba);
    this.build();
  }

  clearAdds() {
    for (const rubble of this.rubble) if (rubble) this.removeRubble(rubble);
    this.rubble = [null, null];
    for (const rubble of this.crumbling ?? []) this.removeRubble(rubble);
    this.crumbling?.clear();
    for (const baboon of this.baboons) if (baboon) this.despawn(baboon);
    this.baboons = this.baboons.map(() => null);
    for (const boulder of this.boulders) this.despawn(boulder);
    this.boulders.clear();
    for (const tile of this.peels.values()) this.setObject(-1, tile, 10);
    this.peels.clear();
    this.rockTiles = [];
  }

  resetSarcophagi() {
    for (const sarcophagus of this.sarcophagi) {
      sarcophagus.health = SARCOPHAGUS_HEALTH;
      sarcophagus.open = false;
      this.setObject(SARCOPHAGUS, { ...sarcophagus.tile, z: 0 }, 10, sarcophagus.index < 4 ? 1 : 3);
    }
  }

  busy() {
    return !!this.state && (this.state.script.length > 0 || this.state.slam !== null);
  }

  // -------------------------------------------------------------- tick

  tick() {
    const baba = this.baba;
    if (!this.isStarted() || !baba) return;
    const state = this.state;
    // Her removal is the room's end, as live's is (see `died`); nothing else runs once she is dying.
    if (this.dying) {
      if (baba.isRegistered?.() === false) this.complete();
      return;
    }
    if (baba.getHitpoints() <= 0) return;
    const players = this.challengePlayers();
    const now = Shared.cycle();
    // Every countdown is a due cycle rather than a number of ticks counted down here. A count armed in the
    // attack phase was decremented in the same cycle's room phase, so it lost its first tick: the rock throw
    // landed at +6 against live's +7, the slam at +4 against +5 and the rockfall at +5 against +6.
    // Every countdown also runs before the script's short-circuit does: a running boulder phase used to
    // freeze the baboons (and the rockfall) for its whole length, 62 ticks against live's 38 to the first pair.
    if (state.fallAt && now >= state.fallAt) {
      state.fallAt = 0;
      this.dropRubble();
    }
    if (state.rockImpactAt && now >= state.rockImpactAt) {
      state.rockImpactAt = 0;
      this.landRock(players);
    }
    if (state.baboonAt && now >= state.baboonAt) state.baboonAt = now + (this.spawnBaboons() ? BABOON_RESPAWN : 10);
    if (state.slam && now >= state.slam.at) this.slam(players);
    this.checkThresholds();
    this.tickRubble(players);
    this.tickBoulders(players);
    // A wave already thrown when a melee hit ended the block still comes down.
    if (state.lateWave && now >= state.lateWave) {
      state.lateWave = 0;
      this.rollWave();
    }
    this.tickBaboons(players);
    this.takeTarget(players);
    if (state.script.length > 0) {
      if (state.scriptDelay > 0 && --state.scriptDelay > 0) return;
      while (state.script.length > 0 && state.scriptDelay <= 0) {
        const [delay, action] = state.script.shift();
        action();
        state.scriptDelay = delay;
      }
      return;
    }
    if (state.phasesWaiting > 0 && !state.slam) {
      state.phasesWaiting--;
      this.boulderPhase();
      return;
    }
    const target = baba.getCombat().getTarget?.();
    if (target && !state.slam && !state.wakeAt && overlaps(baba, target)) {
      if (--state.underneath <= 0) {
        state.underneath = 2;
        this.startSlam(target, true);
      }
    } else {
      state.underneath = 2;
    }
  }

  /** 66% and 33%: the boulder phase, as soon as the last one is over. */
  checkThresholds() {
    const baba = this.baba;
    const state = this.state;
    const now = baba.getHitpoints();
    const max = baba.getMaxHitpoints();
    const crossed = (share) => state.lastHp > Math.floor(max * share) && now <= Math.floor(max * share);
    if (now > 0 && crossed(0.66)) state.phasesWaiting++;
    if (now > 0 && crossed(0.33)) state.phasesWaiting++;
    state.lastHp = now;
  }

  // -------------------------------------------------------------- attacks

  /**
   * Who she fights: a player who has descended into the arena, and only one of those. The descent click is
   * what starts the challenge in live too, on the same tick ("Challenge started: Ba-Ba."), so a player still
   * on the upper platform is never her target and never pulled in by an attack of their own.
   */
  takeTarget(players) {
    const baba = this.baba;
    const state = this.state;
    if (!baba || !state || state.wakeAt || state.boulders || state.script.length > 0 || this.busy()) return;
    const current = baba.getCombat().getTarget?.();
    if (current && players.includes(current)) return;
    if (current && !players.includes(current)) baba.getCombat().reset();
    const nearest = players.filter((player) => player.getHitpoints() > 0)
      .sort((a, b) => a.getLocation().getDistance(baba.getLocation()) - b.getLocation().getDistance(baba.getLocation()))[0];
    if (nearest) baba.getCombat().attack(nearest);
  }

  /**
   * Holds her where she is, and keeps her from swinging for `attackDelay` ticks. A task lets her go: tasks run
   * before the NPCs' turn, so she steps (and, with nobody yet, turns) on the tick the hold ends.
   */
  stand(ticks, attackDelay) {
    const state = this.state;
    const due = Shared.cycle() + ticks;
    state.wakeAt = due;
    this.baba.getMovementQueue().setBlockMovement(true);
    this.baba.getCombat().setAttackDelay?.(attackDelay);
    this.later(ticks, () => {
      // A boulder phase or a reset in the meantime has its own say over her.
      if (this.state !== state || state.wakeAt !== due) return;
      state.wakeAt = 0;
      this.baba.getMovementQueue().setBlockMovement(false);
      this.takeTarget(this.challengePlayers());
    });
  }

  /** One swing at her target; every few she slams the ground or throws her rock instead. */
  attack(target, method) {
    const state = this.state;
    // She keeps her form and her boulder cadence against magic and ranged fire: only a melee hit ends the
    // block (boulderStruck), so she never swings out of one.
    if (!state || this.busy()) return [];
    // A player who has not descended is not fought, and an attack of theirs does not pull her.
    if (!this.challengePlayers().includes(target)) return [];
    const { Animation } = Shared.core();
    const players = this.challengePlayers();
    if (state.rockDue > 0 && Shared.cycle() >= state.rockDue && !state.rockImpactAt) {
      state.rockDue = 0;
      state.shadowCycle--;
      this.throwRock(players);
      return [];
    }
    if (--state.shadowCycle <= 0) {
      state.shadowCycle = SLAM_EVERY;
      this.startSlam(target, false);
      return [];
    }
    this.baba.performAnimation(new Animation(ANIMATION.ATTACK));
    if (target.isPlayer?.() && !Shared.isProtected(target, "melee")) {
      this.failPerfect(`${Shared.displayName(target)} didn't pray against a melee attack.`);
    }
    // Wiki: since June 2025 her melee is fully blocked by Protect from Melee.
    return [this.styledHit(this.baba, target, method, "melee", MAX_HIT.MELEE, 0, { prayerMultiplier: 0 })];
  }

  startSlam(target, underneath) {
    const baba = this.baba;
    baba.getCombat().reset();
    this.faceSlam(target);
    const centre = underneath ? baba.getLocation().transform(2, 2) : target.getLocation().clone();
    const fast = overlaps(baba, target);
    const rings = fast ? SHADOW_RINGS_STOMP : this.settingsCache.shaking ? SHADOW_RINGS_SHAKING : SHADOW_RINGS;
    // Live's shadows come first and the landing follows them 5 ticks on (51 of 51 slams); a countdown that
    // this same cycle's `tick` then took one off landed at +4. The stomp under her is 2 ticks and unmeasured.
    this.state.slam = { centre, fast, target, at: Shared.cycle() + (fast ? 2 : rings.length + 1) };
    rings.forEach((graphic, distance) => {
      const delay = distance * SHADOW_RING_DELAY;
      if (distance === 0) {
        this.graphic(graphic, centre, { delay });
        return;
      }
      for (const [dx, dy] of [[0, 1], [1, 0], [0, -1], [-1, 0]]) {
        const tile = centre.transform(dx * distance, dy * distance);
        if (Shared.floorFree(this.area, tile)) this.graphic(graphic, tile, { delay });
      }
    });
    // The rings sound four times, 30 cycles apart, on the middle of the slam: an area sound of range 10
    // (rev 243 capture, 20 of them against our two per-player ones).
    for (let repeat = 0; repeat < 4; repeat++) {
      Shared.areaSound(this, SOUND.SHADOW_RINGS, centre, { range: SOUND_RADIUS.SLAM_RINGS, delay: repeat * SLAM_RING_DELAY });
    }
  }

  /** Live turns her to a fixed tile about ten off toward her target, on one of eight lines. */
  faceSlam(target) {
    const middle = this.baba.getLocation().transform(2, 2);
    const dx = target.getLocation().getX() - middle.getX();
    const dy = target.getLocation().getY() - middle.getY();
    if (dx === 0 && dy === 0) return;
    const octant = Math.round(Math.atan2(dy, dx) / (Math.PI / 4));
    const step = (value) => Math.round(value) * 10;
    this.baba.setPositionToFace?.(middle.transform(step(Math.cos(octant * Math.PI / 4)), step(Math.sin(octant * Math.PI / 4))));
  }

  /** The slam lands: hardest in the middle, weaker each ring out. */
  slam(players) {
    const { Animation } = Shared.core();
    const { centre, fast, target } = this.state.slam;
    this.state.slam = null;
    this.baba.performAnimation(new Animation(ANIMATION.ATTACK));
    const length = this.settingsCache.shaking || fast ? 3 : 2;
    Shared.areaSound(this, SOUND.SHADOW_END, centre, { range: SOUND_RADIUS.SHADOW_END });
    for (let dx = -length; dx <= length; dx++) {
      for (let dy = -length; dy <= length; dy++) {
        const tile = centre.transform(dx, dy);
        if (!Shared.floorFree(this.area, tile)) continue;
        const distance = Math.max(Math.abs(dx), Math.abs(dy));
        // Rings 1 and 2 are solid squares with their corners; live's outermost ring is only its four
        // cardinal tips: at delay 18 three or four tiles, and never a corner (23 slams over three public
        // fights, and 3 of the 4 tips in the reference raid - the south one is off the floor). Whether a
        // ring-3 corner takes damage with it is not measured; the damage follows the graphic here.
        if (length === 3 && distance === 3 && dx !== 0 && dy !== 0) continue;
        this.graphic(GRAPHIC.SHADOW_END, tile, { delay: distance * 6 });
        for (const player of players) {
          if (!player.getLocation().equals(tile)) continue;
          Shared.bossHit(player, this.maxHit(SLAM_BY_RING[distance]));
          this.failPerfect(`${Shared.displayName(player)} was hit by Ba-Ba's slam.`);
        }
      }
    }
    if (target?.getHitpoints?.() > 0 && this.inChallenge(target)) this.baba.getCombat().attack(target);
  }

  /** Rock falls on each player's tile and on two piles of debris; the rock throw follows. */
  dropRubble() {
    const faster = this.pathLevel() >= 2;
    // The mark is followed by the fall 6 ticks on (4 in the faster rooms); counting down lost the first.
    this.rubbleAt = Shared.cycle() + (faster ? 4 : 6);
    this.rockTiles = [];
    for (const player of this.challengePlayers()) {
      const location = player.getLocation();
      if (!this.rockTiles.some((tile) => tile.equals(location))) this.rockTiles.push(location.clone());
      Shared.sound(player, SOUND.RUBBLE);
    }
    for (let side = 0; side < 2; side++) {
      if (this.rubble[side]) continue;
      for (const tile of Shared.shuffle(RUBBLE_TILES[side])) {
        const location = Shared.loc(tile, 0);
        if (!Shared.floorFree(this.area, location) || overlapsTile(this.baba, location, 3)) continue;
        this.nextRubble[side] = location;
        // The shadow marks the pile's middle tile, and only that tile hurts.
        this.rockTiles.push(location.transform(1, 1));
        break;
      }
    }
    for (const tile of this.rockTiles) this.graphic(faster ? GRAPHIC.RUBBLE_FALL + 1 : GRAPHIC.RUBBLE_FALL, tile, { delay: 20 });
    this.baba.performAnimation(new (Shared.core().Animation)(ANIMATION.ATTACK));
    // The impact follows the marks, sooner where the rocks fall faster.
    const delay = faster ? SOUND_DELAY.ROCKFALL_FASTER : SOUND_DELAY.ROCKFALL;
    for (const player of this.challengePlayers()) Shared.sound(player, SOUND.ROCKFALL, delay);
    this.state.rockDue = Shared.cycle() + ROCK_AFTER_FALL;
  }

  /** Rubble lands on the marked tiles, crushing anyone there and shoving others aside. */
  tickRubble(players) {
    for (const rubble of this.rubble) rubble?.showHealthBar?.();
    if (!this.rubbleAt || Shared.cycle() < this.rubbleAt || this.state.script.length > 0) return;
    this.rubbleAt = 0;
    for (const tile of this.rockTiles) {
      for (const player of players) {
        if (!player.getLocation().equals(tile)) continue;
        Shared.bossHit(player, this.maxHit(MAX_HIT.RUBBLE) + Shared.random(0, 5));
        this.failPerfect(`${Shared.displayName(player)} was hit by falling rocks.`);
      }
    }
    this.rockTiles = [];
    const health = RUBBLE_HEALTH * Math.max(1, players.length);
    for (let side = 0; side < 2; side++) {
      const location = this.nextRubble[side];
      if (!location) continue;
      this.nextRubble[side] = null;
      const { NpcIdentifiers } = Shared.core();
      const rubble = this.spawn(NpcIdentifiers.COL_00FFFF_RUBBLE_COL_6, { x: location.getX(), y: location.getY(), z: 0 }, { scale: false, points: 0 });
      if (!rubble) continue;
      rubble.__toaScripted = true;
      rubble.__toaCover = { kind: "rubble", pending: 0 };
      rubble.setMaxHitpoints(health);
      rubble.setHitpoints(health);
      rubble.getMovementQueue().setBlockMovement(true);
      this.setObject(RUBBLE, { x: location.getX(), y: location.getY(), z: 0 }, 10, 2);
      this.rubble[side] = rubble;
      for (const baboon of this.baboons) if (baboon && overlaps(rubble, baboon)) Shared.kill(baboon);
      for (const player of players) if (overlaps(rubble, player)) this.shoveOut(player, rubble);
    }
  }

  shoveOut(player, rubble) {
    const location = player.getLocation();
    for (let radius = 1; radius < 4; radius++) {
      for (let dx = -radius; dx <= radius; dx++) {
        for (let dy = -radius; dy <= radius; dy++) {
          if (Math.abs(dx) !== radius && Math.abs(dy) !== radius) continue;
          const tile = location.transform(dx, dy);
          if (!Shared.floorFree(this.area, tile) || overlapsTile(rubble, tile, 1)) continue;
          player.forceChat?.("Ouch!");
          Shared.filteredLine(player, "You are knocked back from the rubble.");
          player.performAnimation(new (Shared.core().Animation)(ANIMATION.SLIDE));
          Shared.knockback(player, dx, dy, { ticks: 1, speed: 29 });
          return;
        }
      }
    }
  }

  /** A splat on a pile, as live shows one for a rock it soaked or the leap that crushes it. */
  splatRubble(rubble) {
    const { HitDamage, HitMask } = Shared.core();
    rubble.addTickHit?.(new HitDamage(RUBBLE_SPLAT.amount, HitMask.RED).setSplatTypes(RUBBLE_SPLAT.type, RUBBLE_SPLAT.type));
  }

  /** A spent pile stays for the tick its splat is seen on, and is gone on the next. */
  crumble(side) {
    const rubble = this.rubble[side];
    if (!rubble) return;
    this.rubble[side] = null;
    (this.crumbling ??= new Set()).add(rubble);
    this.later(1, () => {
      if (this.crumbling.delete(rubble)) this.removeRubble(rubble);
    });
  }

  removeRubble(rubble) {
    const location = rubble.getLocation();
    this.setObject(-1, { x: location.getX(), y: location.getY(), z: 0 }, 10);
    this.despawn(rubble);
  }

  throwRock(players) {
    const { Animation } = Shared.core();
    this.baba.performAnimation(new Animation(ANIMATION.THROW_ROCK));
    // Live's throw lands 7 ticks after the message, its 2244 having flown 210 cycles (3 of 3 in the
    // reference raid, 25 of 31 public throws). Counting down here lost the arm tick and landed it at 6.
    this.state.rockImpactAt = Shared.cycle() + ROCK_LANDS;
    for (const player of players) {
      player.sendMessage(`${Shared.highlight("mag", "Ba-Ba throws a large boulder at you.")}</col>`);
      Shared.sound(player, SOUND.THROW_ROCK, 10);
      // At the tile they stood on, not at the player: live's rock does not follow (2244, one throw captured).
      Shared.tileProjectile(this.area, this.baba, player.getLocation(), PROJECTILE.ROCK, { delay: 90, duration: 120, perTile: 0, startHeight: 100, endHeight: 31, angle: 40 });
    }
  }

  /**
   * The rock lands on everyone. Beside cover it does nothing at the cover's expense (Wiki: since
   * June 2025 "always split completely"); two without cover beside each other share it. One behind cover takes no share: the
   * raider beside them took all of it (rsprox 1852 t28034; of 2024, before that update).
   */
  landRock(players) {
    // In a party live shows 57, 58, 59 and 60 at path levels 3 to 6: 67 to 70 less the leagues' 15% (docs, "The cap on
    // damage"). The 1e-9 is for raid level 40, where 25 * 1.16 comes to 28.999... No recording has the rock at one alone.
    const base = this.teamSize > 1 ? Math.floor(MAX_HIT.ROCK_PARTY * this.damageFactorPastCap() + 1e-9) : this.maxHit(MAX_HIT.ROCK_SOLO);
    const covers = new Map(players.map((player) => [player, this.coverFor(player)]));
    for (const [player, cover] of covers) {
      // Behind cover live draws the shared attack's impact (1605) on the player and the rock's (1463) on the
      // cover, 3 of 3; ours put 1463 on the player every time.
      player.performGraphic(cover ? Shared.gfx(GRAPHIC.SHARED_IMPACT) : Shared.gfx(GRAPHIC.ROCK_IMPACT, { height: 50 }));
      Shared.sound(player, SOUND.ROCK_IMPACT);
      if (cover) {
        Shared.sound(player, SOUND.COVERED);
        // Rubble is an NPC and wears the impact itself, once the pile's soaking is applied below.
        if (cover.kind !== "rubble") this.graphic(GRAPHIC.ROCK_IMPACT, cover.at);
        continue;
      }
      const beside = players.filter((other) => other !== player && !covers.get(other) && other.getLocation().getDistance(player.getLocation()) <= 1).length;
      Shared.bossHit(player, Math.floor(base / (1 + beside)));
      this.failPerfect(`${Shared.displayName(player)} was hit by Ba-Ba's rock.`);
    }
    let destroyed = false;
    for (const rubble of this.rubble) {
      if (rubble && rubble.__toaCover.pending > 0) {
        rubble.setHitpoints(Math.max(0, rubble.getHitpoints() - rubble.__toaCover.pending));
        rubble.__toaCover.pending = 0;
        rubble.performGraphic?.(Shared.gfx(GRAPHIC.ROCK_IMPACT, { height: 50 }));
        this.splatRubble(rubble);
        if (rubble.getHitpoints() <= 0) {
          this.crumble(this.rubble.indexOf(rubble));
          destroyed = true;
        }
      }
    }
    for (const sarcophagus of this.sarcophagi) {
      if (sarcophagus.pending > 0) this.damageSarcophagus(sarcophagus, sarcophagus.pending);
      sarcophagus.pending = 0;
    }
    for (const baboon of this.baboons) {
      if (baboon && baboon.__toaCover.pending > 0) {
        baboon.setHitpoints(Math.max(0, baboon.getHitpoints() - baboon.__toaCover.pending));
        baboon.__toaCover.pending = 0;
      }
    }
    if (destroyed) this.state.fallAt = Shared.cycle() + FALL_AFTER_ROCK;
    else this.state.rockDue = Shared.cycle() + ROCK_AGAIN;
  }

  coverFor(player) {
    const besides = (x, y, size) => adjacentNoDiagonal(player.getLocation(), x, y, size);
    for (const rubble of this.rubble) {
      if (rubble && besides(rubble.getLocation().getX(), rubble.getLocation().getY(), rubble.getSize()) && claim(rubble.__toaCover, rubble.getHitpoints(), COVER_COST.rubble)) {
        return { kind: "rubble", at: rubble.getLocation() };
      }
    }
    for (const sarcophagus of this.sarcophagi) {
      if (!sarcophagus.open && besides(sarcophagus.tile.x, sarcophagus.tile.y, 2) && claim(sarcophagus, sarcophagus.health, COVER_COST.sarcophagus)) {
        return { kind: "sarcophagus", at: Shared.loc(sarcophagus.tile, 0) };
      }
    }
    for (const baboon of this.baboons) {
      if (baboon && besides(baboon.getLocation().getX(), baboon.getLocation().getY(), 1) && claim(baboon.__toaCover, baboon.getHitpoints(), COVER_COST.baboon)) {
        return { kind: "baboon", at: baboon.getLocation() };
      }
    }
    return null;
  }

  damageSarcophagus(sarcophagus, amount) {
    if (sarcophagus.open) return;
    sarcophagus.health -= amount;
    if (sarcophagus.health <= 0) this.openSarcophagus(sarcophagus);
  }

  /** An opened sarcophagus spits two or three shots every three ticks, into a cone by path level. */
  openSarcophagus(sarcophagus) {
    sarcophagus.open = true;
    this.failPerfect("A sarcophagus was opened.");
    const origin = Shared.loc(sarcophagus.tile, 0);
    const south = sarcophagus.index > 3;
    this.setObject(SARCOPHAGUS + 1, { ...sarcophagus.tile, z: 0 }, 10, sarcophagus.index < 4 ? 1 : 3);
    const reach = SARCOPHAGUS_REACH[Math.min(2, Math.floor(this.pathLevel() / 2))];
    this.later(SARCOPHAGUS_FIRST_SHOT - SARCOPHAGUS_INTERVAL, () => this.repeat(SARCOPHAGUS_INTERVAL, () => {
      if (!this.baba || this.baba.getHitpoints() <= 0) return false;
      this.graphic(GRAPHIC.SARCO_OPEN, origin, { height: 150 });
      const tiles = [];
      for (let dx = -reach.width; dx <= reach.width; dx++) {
        for (let dy = 1; dy <= reach.depth; dy++) {
          const tile = origin.transform(dx, south ? dy : -dy);
          if (Shared.floorFree(this.area, tile)) tiles.push(tile);
        }
      }
      for (const tile of Shared.shuffle(tiles).slice(0, Shared.random(SARCOPHAGUS_SHOTS.min, SARCOPHAGUS_SHOTS.max))) {
        Shared.tileProjectile(this.area, origin, tile, PROJECTILE.SARCO, { duration: 90, perTile: 0, startHeight: 37, endHeight: 0, angle: 44 });
        this.later(SARCOPHAGUS_LANDS, () => {
          this.graphic(GRAPHIC.SARCO_IMPACT, tile, { delay: 5 });
          for (const player of this.challengePlayers()) {
            if (!player.getLocation().equals(tile)) continue;
            Shared.bossHit(player, this.sarcophagusDamage(player));
          }
        });
      }
      return true;
    }));
  }

  /** Wiki: Gotta Have Faith adds damage the lower the player's prayer points. */
  sarcophagusDamage(player) {
    let damage = this.maxHit(MAX_HIT.SARCO);
    if (this.settingsCache.faith) {
      const { Skill } = Shared.core();
      const skills = player.getSkillManager();
      damage += Math.floor(Math.max(0, skills.getMaxLevel(Skill.PRAYER) - skills.getCurrentLevel(Skill.PRAYER)) * FAITH_FACTOR);
    }
    return damage + Shared.random(0, 1);
  }

  // -------------------------------------------------------------- baboons

  spawnBaboons() {
    const { NpcIdentifiers, Animation } = Shared.core();
    const free = this.baboons.map((baboon, index) => (!baboon || baboon.getHitpoints() <= 0 ? index : -1)).filter((index) => index !== -1);
    if (free.length === 0) return false;
    const tiles = [];
    for (let dx = -5; dx <= 8; dx++) {
      for (let dy = -4; dy <= 6; dy++) {
        const tile = Shared.loc({ x: BABOON_SPAWN.x + dx, y: BABOON_SPAWN.y + dy }, 0);
        if (Shared.floorFree(this.area, tile) && !overlapsTile(this.baba, tile, 1)) tiles.push(tile);
      }
    }
    const shuffled = Shared.shuffle(tiles);
    free.forEach((slot, index) => {
      const tile = shuffled[index];
      if (!tile) return;
      const baboon = this.spawn(NpcIdentifiers.BABOON, { x: tile.getX(), y: tile.getY(), z: 0 }, { points: 1, scale: false });
      if (!baboon) return;
      baboon.setMaxHitpoints(BABOON_HITPOINTS);
      baboon.setHitpoints(BABOON_HITPOINTS);
      baboon.__toaCover = { kind: "baboon", pending: 0, shots: 3, wakeAt: Shared.cycle() + BABOON_HOLD, meleeAt: 0 };
      baboon.getMovementQueue().setBlockMovement(true);
      baboon.getCombat().setAttackDelay?.(BABOON_FIRST_ATTACK);
      baboon.performAnimation(new Animation(ANIMATION.BABOON_SPAWN));
      this.baboons[slot] = baboon;
      const target = Shared.randomOf(this.challengePlayers());
      if (target) baboon.getCombat().attack(target);
    });
    return true;
  }

  /** Baboons shoot three times, then go and batter the nearest sarcophagus. */
  tickBaboons(players) {
    const { PathFinder, Animation } = Shared.core();
    this.baboons.forEach((baboon, slot) => {
      if (!baboon) return;
      if (baboon.getHitpoints() <= 0 || baboon.isRegistered?.() === false) {
        this.baboons[slot] = null;
        if (this.settingsCache.japes) this.dropPeels(baboon.getLocation());
        return;
      }
      const cover = baboon.__toaCover;
      if (cover.wakeAt && Shared.cycle() >= cover.wakeAt) {
        cover.wakeAt = 0;
        baboon.getMovementQueue().setBlockMovement(false);
      }
      if (cover.shots > 0) {
        if (!baboon.getCombat().getTarget?.()) {
          const target = Shared.randomOf(players);
          if (target) baboon.getCombat().attack(target);
        }
        return;
      }
      baboon.getCombat().reset();
      const sarcophagus = this.sarcophagi.filter((entry) => !entry.open)
        .sort((a, b) => baboon.getLocation().getDistance(Shared.loc(a.tile, 0)) - baboon.getLocation().getDistance(Shared.loc(b.tile, 0)))[0];
      if (!sarcophagus) {
        cover.shots = 3;
        return;
      }
      const tile = Shared.loc(sarcophagus.tile, 0);
      if (baboon.getLocation().getDistance(tile) > 2) {
        if (baboon.getMovementQueue().size() === 0) PathFinder.calculateWalkRoute(baboon, tile.getX(), tile.getY() + (sarcophagus.index < 4 ? -2 : 2));
      } else if (Shared.cycle() >= (cover.meleeAt ?? 0)) {
        cover.meleeAt = Shared.cycle() + BABOON_MELEE_SPEED;
        baboon.performAnimation(new Animation(ANIMATION.BABOON_MELEE));
        this.damageSarcophagus(sarcophagus, SARCOPHAGUS_HIT);
        if (sarcophagus.open) cover.shots = 3;
      }
    });
  }

  /**
   * The baboon's shot as live sends it: 2243 homing on the player at a flat 146 quarter units, an arc of 128
   * 1/128ths of a tile, angle 8.
   */
  baboonShot(npc, target, method) {
    const { Animation } = Shared.core();
    npc.performAnimation(new Animation(ANIMATION.BABOON_RANGED));
    const ticks = Shared.tileProjectile(this.area, npc, target, PROJECTILE.BABOON, { delay: BABOON_DELAY, duration: BABOON_END - BABOON_DELAY, perTile: BABOON_PER_TILE, startHeight: 36.5, endHeight: 36.5, angle: 8, progress: 128 });
    Shared.areaSound(this, SOUND.BABOON_SHOT, npc.getLocation(), { range: SOUND_RADIUS.BABOON_SHOT });
    if (npc.__toaCover.shots > 0) npc.__toaCover.shots--;
    return [this.styledHit(npc, target, method, "ranged", MAX_HIT.BABOON, ticks, { scale: false })];
  }

  /** Wiki: since June 2025 two peels from each fallen baboon, on its tile and one beside it. */
  dropPeels(location) {
    this.dropPeel(location);
    for (const [dx, dy] of Shared.shuffle([[1, 0], [-1, 0], [0, 1], [0, -1]])) {
      if (this.dropPeel(location.transform(dx, dy))) return;
    }
  }

  dropPeel(location) {
    const tileKey = `${location.getX()},${location.getY()}`;
    if (this.peels.has(tileKey) || !Shared.floorFree(this.area, location)) return false;
    const tile = { x: location.getX(), y: location.getY(), z: 0 };
    this.peels.set(tileKey, tile);
    this.setObject(BANANA_PEEL, tile, 10, Shared.random(0, 3));
    return true;
  }

  /** Jungle Japes: banana skins left by fallen baboons trip you up. */
  onStep(player, _from, to) {
    const tileKey = `${to.getX()},${to.getY()}`;
    const tile = this.peels.get(tileKey);
    if (!tile) return;
    const { Animation } = Shared.core();
    this.peels.delete(tileKey);
    this.setObject(-1, tile, 10);
    Shared.damage(player, this.maxHit(MAX_HIT.BANANA) + Shared.random(-1, 1));
    player.performAnimation(new Animation(ANIMATION.SLIP));
    player.performGraphic(Shared.gfx(GRAPHIC.SLIP, { height: 124 }));
    Shared.sound(player, SOUND.SLIP);
    player.getMovementQueue().reset();
    player.getMovementQueue().setBlockMovement(true);
    Shared.later(player, PEEL_STUN, () => player.getMovementQueue().setBlockMovement(false));
  }

  // -------------------------------------------------------------- boulders

  /**
   * She leaps back, throws everyone against the pit wall, then rolls waves of boulders. She is untargetable
   * for the leap and targetable from her first throw of the block - live's digging form carries the Attack
   * option, but no capture here settles whether a click lands during the jump, so the leap keeps the flag.
   */
  boulderPhase() {
    const { Animation, NpcIdentifiers } = Shared.core();
    const baba = this.baba;
    const state = this.state;
    baba.getCombat().reset();
    baba.getMovementQueue().reset();
    baba.getMovementQueue().setBlockMovement(true);
    baba.setUntargetable(true);
    state.boulders = true;
    state.cracked = Shared.random(1, 3);
    state.rockDue = 0;
    state.rockImpactAt = 0;
    state.fallAt = 0;
    state.slam = null;
    state.underneath = 2;
    state.wakeAt = 0;
    state.thrownAt = 0;
    state.lateWave = 0;
    // After the reset above, which has to be free to drop the player she was facing.
    for (const flag of THROWING_FLAGS) baba.setFlag?.(flag);
    this.clearRockfall({ keepPiles: true });
    const script = [];
    state.target = baba.getCombat().getTarget?.() ?? null;
    script.push([3, () => {}]);
    script.push([2, () => {
      // Live glides her there over the tick; an exact move also keeps her in view, so 9748 is not lost.
      baba.exactMove(Shared.loc(SPAWN), { startCycles: 0, endCycles: 30 });
      baba.setPositionToFace?.(Shared.loc(LEAP_FACING));
      baba.performAnimation(new Animation(ANIMATION.FLY));
      for (let side = 0; side < 2; side++) {
        if (!this.rubble[side]) continue;
        this.splatRubble(this.rubble[side]);
        this.crumble(side);
      }
    }]);
    script.push([THROW_TO_ROLL, () => {
      // From here on she can be attacked in the digging body, and only a melee hit ends the block.
      baba.setNpcTransformationId(NpcIdentifiers.BA_BA_3);
      this.knockToWall();
      baba.setUntargetable(false);
      this.later(1, () => {
        if (this.state === state && state.boulders) baba.setPositionToFace?.(Shared.loc(THROWING_FACING));
      });
    }]);
    const interval = this.settingsCache.dash ? THROW_INTERVAL_DASH : THROW_INTERVAL;
    for (let wave = 0; wave < BOULDER_SETS; wave++) {
      script.push([THROW_TO_ROLL, () => {
        state.thrownAt = Shared.cycle();
        for (const player of this.challengePlayers()) Shared.sound(player, SOUND.BOULDERS);
        // The boulders' travel along the wall, 90 cycles in: live sends it once per wave (12 in one fight).
        for (const player of this.challengePlayers()) Shared.sound(player, SOUND.WALL_TRAVEL, SOUND_DELAY.WALL_TRAVEL);
        for (const start of BOULDER_STARTS) {
          Shared.tileProjectile(this.area, Shared.loc(BOULDER_THROWN_FROM, 0), Shared.loc({ x: start.x + 2, y: start.y }, 0), PROJECTILE.BOULDER,
            { delay: 30, duration: 60, perTile: 0, startHeight: 50, endHeight: 5, angle: 35, progress: 0 });
        }
        baba.performAnimation(new Animation(ANIMATION.THROW_BOULDERS));
        // Wiki: the first in the middle three, then up to two places from the last.
        if (wave > 0) state.cracked = Math.max(0, Math.min(4, state.cracked + Shared.random(0, 4) - 2));
      }]);
      script.push([interval - THROW_TO_ROLL, () => {
        state.thrownAt = 0;
        this.rollWave();
      }]);
    }
    script.push([0, () => this.endBoulders()]);
    state.script = script;
    state.scriptDelay = 0;
  }

  /** The thrown boulders land at the far end and start to roll, the cracked one among them. */
  rollWave() {
    BOULDER_STARTS.forEach((start, index) => this.rollBoulder(start, index === this.state.cracked));
  }

  /**
   * The set is over, or (Wiki) someone hit her with melee: back to fighting. Live's first block ends in her own
   * body (`toa_baba`, 11778) and the second in the coffin's (`toa_baba_coffin`, 11779), in which she stays until
   * she dies: 409 then 514 in a rev 243 Expert raid, the same order in every capture of the room.
   */
  endBoulders() {
    const { Animation, NpcIdentifiers } = Shared.core();
    const baba = this.baba;
    const state = this.state;
    if (!state.boulders) return;
    state.lateWave = state.thrownAt ? state.thrownAt + THROW_TO_ROLL : 0;
    state.thrownAt = 0;
    state.boulders = false;
    state.script = [];
    state.scriptDelay = 0;
    state.phasesDone++;
    baba.setNpcTransformationId(state.phasesDone > 1 ? NpcIdentifiers.BA_BA_2 : NpcIdentifiers.BA_BA);
    baba.performAnimation(new Animation(ANIMATION.END_BOULDERS));
    baba.setUntargetable(false);
    state.shadowCycle = 3;
    for (const flag of THROWING_FLAGS) baba.setFlag?.(flag, false);
    state.fallAt = Shared.cycle() + ROCKFALL_AFTER_BOULDERS;
    // Live turns to a player on the tick the block ends, whether or not anyone is attacking her (6 of 6):
    // whoever she was fighting, or else the nearest.
    const players = this.challengePlayers();
    const target = state.target && players.includes(state.target) ? state.target : null;
    state.target = null;
    if (target) baba.getCombat().attack(target);
    else {
      state.wakeAt = 0;
      this.takeTarget(players);
    }
    this.stand(PHASE_HOLD, PHASE_ATTACK_DELAY);
  }

  clearRockfall({ keepPiles = false } = {}) {
    this.rockTiles = [];
    this.rubbleAt = 0;
    for (let side = 0; side < 2; side++) {
      if (!keepPiles) {
        if (this.rubble[side]) this.removeRubble(this.rubble[side]);
        this.rubble[side] = null;
      }
      this.nextRubble[side] = null;
    }
  }

  intoGap(y) {
    return y >= PIT_MIN_Y && y <= PIT_MIN_Y + 4;
  }

  /**
   * The scream always ends on the wall column, x = 3798: 75 of 75 knockbacks across the public corpus and
   * both main-game captures. It cannot kill by itself - the boulder that arrives while the player stands
   * there does (a rev 243 capture's pit is a boulder contact, not a scream).
   */
  knockToWall() {
    const { Animation } = Shared.core();
    for (const player of this.challengePlayers()) {
      player.sendMessage(`${Shared.highlight("mag", "Ba-Ba screams and knocks you back!")}</col>`);
      player.performAnimation(new Animation(ANIMATION.PLAYER_FLYBACK));
      player.performGraphic(Shared.gfx(GRAPHIC.STUN, { height: 124 }));
      Shared.sound(player, SOUND.FLYBACK);
      const location = player.getLocation();
      // Live: facing east, 5 cycles in, and longer the further there is to go (82 of 82).
      const tiles = Math.abs(location.getX() - PIT_WALL_X);
      const speed = 30 * Math.max(1, Math.min(4, Math.floor(tiles / 2)));
      if (tiles !== 0) Shared.knockback(player, PIT_WALL_X - location.getX(), 0, { ticks: 1, delay: 5, speed, direction: 1 });
    }
  }

  /**
   * The pit, as live's one deliberate capture shows it: the push happens on the contact, the body stands
   * past the wall for two silent, animation-free ticks, and the third brings the line, the fall's sound and
   * a hit for the player's remaining hitpoints (rev 243, solo Expert 345: pushed at 530, message and 6
   * damage for 6 hitpoints at 533).
   */
  fallIntoPit(player) {
    if (!player.isRegistered?.() || player.getHitpoints() <= 0) return;
    player.sendMessage(`${Shared.highlight("red", "You're pushed straight into a deep pit! Ouch!")}</col>`);
    Shared.sound(player, SOUND.HURT);
    Shared.damage(player, player.getHitpoints());
  }

  rollBoulder(start, cracked) {
    const { NpcIdentifiers, Direction } = Shared.core();
    const id = cracked ? NpcIdentifiers.COL_00FFFF_BOULDER_COL_6 : NpcIdentifiers.COL_00FFFF_BOULDER_COL_5;
    // Every boulder live adds carries `spawnangle=west` before it rolls; ours spawned facing south.
    const boulder = this.spawn(id, { ...start, z: 0 }, { scale: false, points: 1, face: Direction.WEST.getId() }); // Wiki: 1 point for most NPCs
    if (!boulder) return;
    boulder.__toaScripted = true;
    boulder.__toaBoulder = { cracked, life: BOULDER_LIFE };
    boulder.setFlag("movement:walk-through-entities");
    const level = this.pathLevel();
    const health = BOULDER_HITPOINTS[Math.min(8, Math.max(1, this.teamSize)) - 1][level >= 4 ? 2 : level >= 2 ? 1 : 0];
    boulder.setMaxHitpoints(health);
    boulder.setHitpoints(health);
    this.boulders.add(boulder);
  }

  /**
   * Boulders roll a tile west each tick, flattening whoever they meet, baboons and debris too.
   *
   * A contact is tested once per player: the throw is remembered, so neither the same boulder on the next
   * tick nor the one behind it can hit him again inside the grace (live: one knockback and one splat, 42 at
   * 492 and free at 493; ours chained to 45 then 52 within two ticks).
   */
  tickBoulders(players) {
    const now = Shared.cycle();
    for (const boulder of [...this.boulders]) {
      if (boulder.isRegistered?.() === false) {
        this.boulders.delete(boulder);
        continue;
      }
      const location = boulder.getLocation();
      // A destroyed boulder still rolls its last tile: live's killing hit is followed by one more step and
      // the `del` the tick after it, 5 of 5. It has no death animation there, so the removal is ours. A
      // boulder already shot dead by a shot still in the air does not collide either (see `doomed`).
      if (boulder.getHitpoints() > 0 && !doomed(boulder, players)) this.collide(boulder, players, location, now);
      for (const baboon of this.baboons) {
        if (baboon && overlaps(boulder, baboon)) Shared.kill(baboon);
      }
      for (let side = 0; side < 2; side++) {
        const rubble = this.rubble[side];
        if (rubble && overlaps(boulder, rubble)) {
          this.removeRubble(rubble);
          this.rubble[side] = null;
        }
      }
      const lastStep = boulder.getHitpoints() <= 0 || --boulder.__toaBoulder.life <= 0;
      // No animate here: the boulder's own idle and walk animation is the roll (9518), and
      // restarting it every tick held the boulder still on the client (the sequence blocks
      // movement while it plays), however far it moved on the server.
      Shared.walkStraight(boulder, location.transform(-1, 0));
      if (lastStep) {
        this.boulders.delete(boulder);
        this.despawn(boulder);
      }
    }
    this.forgetContacts(now);
  }

  /** One contact, one hit: a boulder that reaches a player throws him and hits him once. */
  collide(boulder, players, location, now) {
    const { Animation } = Shared.core();
    for (const player of players) {
      const at = player.getLocation();
      // The boulder's own three-by-three body, not two columns of it.
      if (at.getX() < location.getX() || at.getX() >= location.getX() + BOULDER_SIZE || at.getY() < location.getY() || at.getY() >= location.getY() + BOULDER_SIZE) continue;
      const contact = this.contacts.get(player);
      if (contact && (contact.boulder === boulder || now < contact.until)) continue;
      this.contacts.set(player, { boulder, until: now + BOULDER_GRACE });
      Shared.sound(player, SOUND.COLLISION);
      const pushTo = at.getX() - BOULDER_PUSH;
      if (this.settingsCache.gap && at.getX() <= PIT_WALL_X && this.intoGap(at.getY())) {
        // The player is already on the wall column: the boulder pushes him one tile past it, and the fall
        // resolves three ticks later. From further east the push is clamped to the wall and nothing happens
        // (the same capture's 525: standing at 3803 he survived the boulder that pushed him to 3798). The
        // comparison is inclusive, so a player already past the wall (3797) falls without being pushed; one
        // capture has no such case either way.
        Shared.knockback(player, PIT_WALL_X - 1 - at.getX(), 0, { ticks: 1, speed: 30 });
        this.later(PIT_DELAY, () => this.fallIntoPit(player));
      } else {
        // Live sends `human_knockdown` (7210) with its delay at 20 on the push tick (1 of 1); ours had none.
        player.performAnimation(new Animation(ANIMATION.COLLISION, KNOCKDOWN_DELAY));
        Shared.knockback(player, Math.max(PIT_WALL_X, pushTo) - at.getX(), 0, { ticks: 1, speed: 30 });
        this.later(1, () => Shared.bossHit(player, Math.floor(Shared.random(COLLISION.min, COLLISION.max) * this.damageFactorPastCap())));
      }
      this.failPerfect(`${Shared.displayName(player)} was hit by a rolling boulder.`);
    }
  }

  /** A contact stops counting once its grace is up, so a later wave's boulder can hit the same player. */
  forgetContacts(now) {
    for (const [player, contact] of this.contacts) {
      if (now < contact.until) continue;
      this.contacts.delete(player);
    }
  }
  /**
   * Her death plays out before the room is over, and in the coffin's own form (already hers after the second
   * block, so this is then a no-op): live's killing hit is followed by 9754 on the entity that became `toa_baba_coffin` (11779), and the `del` and "Challenge
   * complete" share a tick, four after the animation (a rev 243 kill: hit 568, animation 569, `del` and
   * complete 573; animation to `del` +4 in about 20 public kills). `tick` completes on that removal, so the
   * room's end is her body's rather than a count of ours; `deathTicks` 4 for 11778-11781 is what puts the
   * removal on live's tick.
   */
  died() {
    if (this.dying) return;
    this.dying = true;
    const { NpcIdentifiers } = Shared.core();
    this.baba?.setNpcTransformationId(NpcIdentifiers.BA_BA_2);
  }

  graphic(id, tile, options = {}) {
    const viewer = this.roomPlayers()[0];
    if (!viewer) return;
    const location = tile.getX ? tile : Shared.loc({ x: tile.x, y: tile.y, z: 0 });
    Shared.graphicAt(viewer, id, location, options);
  }
}

/**
 * Whether the shots already on their way to `boulder`, summed over the party, will destroy it. The rule is the
 * player's own reading of live - "as soon as I've launched the projectile that kills it" - not a measurement:
 * no live contact has the player inside a dying boulder's box at launch or launch + 1, and the ones at launch
 * + 2 and + 3 are all harmless (10 kills, 0 contacts), so where in those two ticks the boulder stops counting
 * is his. Ours collided while it still had hitpoints, which is until the shot lands at launch + 2.
 */
function doomed(boulder, players) {
  const queue = boulder.getCombat?.()?.getHitQueue?.();
  if (!queue) return false;
  const pending = players.reduce((total, player) =>
    total + queue.getPendingHitsFrom(player).reduce((sum, hit) => sum + hit.getTotalDamage(), 0), 0);
  return pending > 0 && pending >= boulder.getHitpoints();
}

/** A cover soaks up to its remaining health of rock, `cost` per player sheltering. */
function claim(holder, health, cost) {
  const pending = holder.pending ?? 0;
  if (pending >= health) return false;
  holder.pending = pending + cost;
  return true;
}

/**
 * Baboons a wave brings, by party size: live sends two in a solo raid (352 and 564) and its parties see 2, 3,
 * 4 and 6 at sizes 3, 3, 6 and 8. The sizes between are interpolated.
 */
const BABOONS_BY_TEAM = [2, 2, 3, 3, 4, 4, 5, 6];

function baboonSlots(teamSize) {
  return BABOONS_BY_TEAM[Math.min(BABOONS_BY_TEAM.length, Math.max(1, teamSize)) - 1];
}

function overlaps(npc, other) {
  return overlapsTile(npc, other.getLocation(), other.getSize?.() ?? 1);
}

function overlapsTile(npc, location, size) {
  if (!npc) return false;
  const at = npc.getLocation();
  const npcSize = npc.getSize?.() ?? 1;
  return location.getX() < at.getX() + npcSize && location.getX() + size > at.getX()
    && location.getY() < at.getY() + npcSize && location.getY() + size > at.getY();
}

/** Beside a square of `size` tiles, not diagonally. */
function adjacentNoDiagonal(location, x, y, size) {
  const px = location.getX();
  const py = location.getY();
  const insideX = px >= x && px < x + size;
  const insideY = py >= y && py < y + size;
  if (insideX && (py === y - 1 || py === y + size)) return true;
  return insideY && (px === x - 1 || px === x + size);
}

function babaRoom(npc) {
  const room = npc?.__toaRoom;
  return room instanceof BaBaRoom && !room.destroyed ? room : null;
}

// ------------------------------------------------------------------ hooks

function babaDowned(event) {
  const npc = event.npc;
  const room = babaRoom(npc);
  if (!room) return;
  if (npc.__toaBaba) room.died();
  else if (npc.__toaBoulder) room.boulderDestroyed(npc);
}

/** Who last hit a boulder (for the tasks); melee on Ba-Ba ends the boulders (Wiki). */
function boulderStruck(event) {
  const npc = event.npc;
  const room = babaRoom(npc);
  if (!room) return;
  const attacker = event.hit.getAttacker?.();
  if (npc.__toaBoulder) npc.__toaLastHit = attacker;
  // Every hit on her plays her defend at her own tile, range 10: live sends it 46 times in one kill.
  if (npc.__toaBaba) Shared.areaSound(room, SOUND.DEFEND, npc.getLocation(), { range: SOUND_RADIUS.DEFEND });
  // Only melee takes her out of a block: magic and ranged fire leaves her in the digging body and the
  // boulders rolling, as live does.
  if (npc.__toaBaba && room.state?.boulders && attacker?.isPlayer?.()
    && event.hit.getCombatType?.() === Shared.core().CombatType.MELEE) room.endBoulders();
}

/** Baboons always take a maximum hit (Wiki, June 2025); so does a cracked boulder from ranged. */
function certainHits(roll) {
  const npc = roll.target;
  if (!roll.attacker?.isPlayer?.() || !babaRoom(npc)) return;
  const baboon = npc.__toaCover?.kind === "baboon";
  const cracked = npc.__toaBoulder?.cracked && roll.combatType === Shared.core().CombatType.RANGED;
  if (baboon || cracked) {
    roll.forceAccurate = true;
    roll.forceMaxHit = true;
  }
}

/** Actual combat forms; cinematic actors and projectile/scenery helpers stay excluded. */
function describeEncounters({ npcIds }) {
  const N = Shared.core().NpcIdentifiers;
  for (const id of [N.BA_BA, N.BABOON]) npcIds.add(id);
}

module.exports = Object.assign(registerBaBa, { BOULDER_STARTS, BOULDER_SIZE, GRAPHIC, ANIMATION, ROCK_LANDS, SARCOPHAGUS });

function registerBaBa(api) {
  Shared.bind(api);
  api.onCustomEvent("bestiary:encounters", describeEncounters);
  Raid.registerRoom("APMEKEN_BOSS", BaBaRoom);
  api.onNpcBeforeDeath(babaDowned);
  api.onNpcHitModify(boulderStruck);
  api.onCombatHitRoll(certainHits);
  registerBaBaCombat(api);
}

function registerBaBaCombat(api) {
  const { CombatMethod, CombatType, NpcIdentifiers } = api.core;

  class BaBaCombatMethod extends CombatMethod {
    type() {
      return CombatType.MELEE;
    }

    attackSpeed() {
      return ATTACK_SPEED;
    }

    /**
     * She is targetable for the whole fight, the boulder phases included: live's digging form carries the
     * Attack option (`enabled_ops 0b11111`), and only a melee hit is what interrupts the block.
     */
    canAttack(npc) {
      const room = babaRoom(npc);
      return !!room && room.isStarted();
    }

    hits(npc, target) {
      const room = babaRoom(npc);
      return room ? room.attack(target, Raid.styleMethod("melee")) : [];
    }
  }

  class BaBaBaboonCombatMethod extends CombatMethod {
    type() {
      return CombatType.RANGED;
    }

    attackSpeed() {
      return BABOON_ATTACK_SPEED;
    }

    attackDistance() {
      return 7;
    }

    hits(npc, target) {
      const room = babaRoom(npc);
      return room && npc.__toaCover ? room.baboonShot(npc, target, Raid.styleMethod("ranged")) : [];
    }
  }

  api.registerNpcCombatMethodProvider([NpcIdentifiers.BA_BA, NpcIdentifiers.BA_BA_2, NpcIdentifiers.BA_BA_3], BaBaCombatMethod, { singleton: false });
  api.registerNpcCombatMethodProvider(NpcIdentifiers.BABOON, BaBaBaboonCombatMethod);
}
