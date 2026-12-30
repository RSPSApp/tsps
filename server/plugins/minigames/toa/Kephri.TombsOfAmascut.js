"use strict";

/**
 * Path of Scabaras, Kephri (A Mother's Curse). Kephri never moves; she bombards players' tiles,
 * throws eggs and flings players back through a trail of dung. Twice she falls asleep while
 * scarab swarms crawl in to heal her and her overlords (spitting, soldier, arcane) join the
 * fight; the third time she is down for good.
 * Wiki: https://oldschool.runescape.wiki/w/Kephri
 *
 * Tiles are template coordinates; captures compared by offset from her spawn (3549, 5406).
 * From captures (44 Kephri fights, revs 223-235; rev/rec/tick; rev 234-235 are the current ones):
 * - Autos: 9577 every 6 ticks from 6 after the start at every path level (all 44). The rising
 *   fireball is 1481 from (3551,5408) to the next tile towards the target, 39 to 90 cycles, heights
 *   175-250, angle 50. 3 ticks later: 5896 (range 12 at her centre), the falling 2266 for the flight
 *   time, heights
 *   250-9, angle 115, and a shadow on the tile (223/00014 tick 892-899).
 * - Path levels: "faster" is the fireball's flight, not her attack speed. Levels 0-1: 120 cycles,
 *   4 ticks, shadow 1447. 2-3: 90, 3, 1446. 4-5: 60, 2, 2111 (from all 44; levels read from
 *   toa_client_scabaras_level). Level 6 isn't captured.
 * - Trios: at 2-3 every 8th swarm of an intermission, at 4-5 every 6th (the same in every run); on
 *   all three tiles of its spawn point. Never at 0-1.
 * - Specials: three autos, then 5 autos between specials, Dung Strike first, then eggs in turn.
 *   Flies (2146) on the target, the throw 5 ticks later, the next auto 8 after the throw
 *   (223/00014 tick 910-923). Eggs: 9578, the next auto 6 later (tick 953-959). In 223/00014 alone,
 *   the final phase has only 2 autos between specials; later ones have 5 (227/01753 tick 5633-).
 * - Thrown: "@mes_hl_mag@Kephri throws you back!</col>", player seq 9799, 6442 at her centre (range 9)
 *   and a synth 3201 on the player, `busy` 12393 on the throw tick and off two later; the move
 *   starts at cycle 5 and ends at 30, or 60 for 5 tiles (132 throws). Distance 8 - her ring's
 *   distance; straight when the smaller offset is under half the larger, else diagonal: 130/132
 *   throws. Dung falls from the thrown-from tile to the landing tile: 2145 2 ticks later, 10 cycles
 *   apart, then loc 45504 at 4 ticks (first 3) and 5 (the rest).
 * - Sleep: seq 9579 and transform to 11720 on the same tick; seq 9581 and back to 11719 at wake.
 *   Her shield is a spotanim: 2141 every 3 ticks while she is up, 2142 every 3 while downed, 2143 on
 *   each of the three downings and 2144 on each wake. Lengths: 54 then 51; with More Overlords 51
 *   then 48 (every first sleep, 47 of 47; the second is 60 in 7 of 22 with it, cause unknown).
 * - Swarms: first 5 ticks into a 54-long sleep, else 6 in; 4 at 4 ticks apart, 4 at 3, 4 at 2, then
 *   every tick to the end: the Wiki's 28 and 24 (234/03280 tick 5415-5463). Clockwise over the
 *   Wiki's six points (NE, SE, S, SW, NW, N), sometimes skipping one; each point a band of 3-5 tiles
 *   (five on the east wall, four on the west, in the rev 243 capture: 62 spawns on 22 tiles) and a
 *   trio on three consecutive tiles of its band. They wait 3 ticks, then walk
 *   a tile a tick (2 ticks with Medic), and heal with hitmark 11 and 6462 (range 8) on reaching her. All
 *   but Medic's fade at wake. Medic's come at 12, 10, 8 ticks apart by phase (227/01757 tick
 *   26928-), first 18 in, and heal while she's awake until the final phase.
 * - Overlords spawn the tick she sleeps (the others a tick apart): spitter (3556,5413), soldier
 *   (3556,5407), arcane (3556,5401). Without More Overlords: the spitter, then soldier and arcane
 *   (25 of 25 fights); with it: spitter and soldier, then arcane, spitter and soldier (22 of 22).
 *   Spitter: seq 9588, 5 after spawning then every 3. Soldier's
 *   heal: 2150 at 8 after spawning, every 6. Arcane: charges from 5 after spawning, one more every
 *   3 ticks, on the 9th step it fires 2149 (115 cycles, angle 20), seq 9597, 2151 on its charges,
 *   and lands on the next tile 2 ticks later, seq 9596 (223/00014 tick 1238-1274).
 * - Bombers: 2147 from her centre to each player, heights 450-38 (rev 235), 120 cycles, shadow
 *   1447 whatever the path, explosion 2148 at 4 ticks, first 7 after her first sleep, then every 12
 *   until the final phase, through her wake (234/03280 tick 5417-5525).
 * - Eggs land 4 ticks after her throw and go off 15 later (135 samples): 2156-2159 with synth
 *   6436, brown 2166. Projectiles 70 to 120 cycles, heights 86-0, angle 14.
 * - Sounds (rev 243 window, by live's id): 6435 her auto (synth, once per attack), 5896 the fall,
 *   6475 one per impact at the tile it lands on (range 6; 48 sends against tsps's 441, one per AoE
 *   tile), 6592 range 10 on each hit she takes, 6596 range 10 on each hit a scarab takes, 6462 the
 *   swarm's heal, 6427 the soldier's (range 9), 6446 range 7 on each egg landing, 6483 the throw
 *   (synth, 70 cycles), 6436/6479 an egg exploding or killed (range 5), 6480 one per dung tile
 *   (range 10, 17 cycles out and ten apart), 6442 the throw, 6482 the arcane's relocation.
 * - Facings: while she is up she aims at the tile the player stood on when the tick ran, **re-sent on
 *   every awake tick and not change-deduped**: live's 302 `facing coord=` (of 347 facing blocks) include
 *   220 that repeat the previous tile and only 82 that change it, over 35 tiles. Her own run does the
 *   same (244 awake tile sends, 172 repeats, 72 changes, 38 tiles), so the awake aim is already live's
 *   and this room changes nothing about it. Live's other 45 are an entity face (`facing player=`, 40)
 *   on the challenge tick, a 35-tick stretch after the first wake, the first tick after the second and
 *   the two death ticks, and `facing type=reset` on five (four ticks a throw flung a player away, the
 *   death).
 *   **Asleep she faces nobody: 0 facing blocks in the 57 and 54 ticks of her two sleeps** - her last
 *   aim is on the downing tick itself - against 54 and 51 on tsps, and the first after a wake comes
 *   with her first attack, 7 ticks later (831 -> 838, 954 -> 961). The spitter and arcane face as an
 *   entity, which needs the interaction:keep flag.
 * - Bars: 13 shielded and downed, 21 enraged, 17 for the three overlords.
 * - Death: seq 9582 and 11722 on the same tick, the challenge complete 3 ticks later.
 * - The third down: 11721, and a throw on everyone on the same tick; the next auto 8 later.
 * - All out of medics: "Kephri was healed above 25% of her hitpoints." (223/00014 tick 1074) at
 *   every mode, Medic or not; the CA unit decides who it counts for.
 * From the Wiki: her hitpoints (150 shield, 80 final), max hit 24, 66% off with Protect from Magic;
 * defence never under 60, restored for the final phase; heal cap ~115%; swarm 10 hitpoints; egg 35,
 * always takes a max hit; agile 5 max hit and unscaled, soldier 17 and speed 7, spitter 10, poison 6,
 * arcane relocates at 39+ in a hit or after 2 + players hits, misses counting (dated 25 June 2025);
 * Lively Larvae, More Overlords, Blowing Mud; Aerial's 3x3 (bombers too).
 * Estimates:
 * - Level 6's flight: uses 4-5's, because no capture reaches 6.
 * - A swarm heals 8-11% of her maximum: fit from about 700 hits at raid levels 0-750.
 * - The soldier's heal: 1.5-1.8% of her maximum x its health share: about 10 samples, full health.
 * - Egg explosion: up to 11 x the damage factor, at least a fifth. 8 samples, raid levels 500-530.
 * - Dung underfoot: 3.2 x the factor. 2 samples, both 8 at raid level 500+.
 * - Aerial Assault's "more damage": x1.25, no number anywhere.
 * - Brown eggs in parties of 5+: double. 3 samples of 8-10 at 5p; 6p shows 5-10.
 * - The first auto after waking: 7 ticks, the most common (38 of 69); 8, 10 and 11 are also seen,
 *   cause not found.
 * - Perfect Kephri's failure wording: no capture fails it, so its reasons copy Perfect Scabaras'.
 * Still only from Near-Reality:
 * - More than 4 + team agile scarabs turning eggs into dung (the Wiki says "too many").
 * - An egg landing on a player for 2 x the factor.
 * - Spitter damage through Protect from Missiles (x0.2; the Wiki only says it hits through).
 */

const Shared = require("./Shared.TombsOfAmascut");
const Raid = require("./RaidState.TombsOfAmascut");

const SPAWN = { x: 3549, y: 5406, z: 0 };
const CENTRE = { x: 3551, y: 5408, z: 0 };
const KEPHRI_SIZE = 5;
/**
 * Clockwise from north-east, each a band of 3 to 5 tiles: the rev 243 capture spawns 62 swarms on 22
 * distinct tiles, five of them along the east wall (y 5402-5406) and four along the west (5402-5405).
 * A trio sits on three consecutive tiles of its band; a single swarm takes any tile of it.
 */
const SWARM_POINTS = [
  [{ x: 3559, y: 5411 }, { x: 3559, y: 5412 }, { x: 3559, y: 5413 }],
  [{ x: 3559, y: 5402 }, { x: 3559, y: 5403 }, { x: 3559, y: 5404 }, { x: 3559, y: 5405 }, { x: 3559, y: 5406 }],
  [{ x: 3551, y: 5400 }, { x: 3552, y: 5400 }, { x: 3553, y: 5400 }],
  [{ x: 3543, y: 5402 }, { x: 3543, y: 5403 }, { x: 3543, y: 5404 }, { x: 3543, y: 5405 }],
  [{ x: 3543, y: 5411 }, { x: 3543, y: 5412 }, { x: 3543, y: 5413 }],
  [{ x: 3551, y: 5416 }, { x: 3552, y: 5416 }, { x: 3553, y: 5416 }],
];
const EGG_TILES = [
  { x: 3551, y: 5404 }, { x: 3549, y: 5402 }, { x: 3545, y: 5406 }, { x: 3551, y: 5412 }, { x: 3549, y: 5414 },
  { x: 3545, y: 5410 }, { x: 3547, y: 5408 }, { x: 3553, y: 5402 }, { x: 3557, y: 5406 }, { x: 3553, y: 5414 },
  { x: 3555, y: 5408 }, { x: 3557, y: 5410 },
];
const SOLDIER_SPAWN = { x: 3556, y: 5407 };
const SPITTER_SPAWN = { x: 3556, y: 5413 };
const ARCANE_TILES = [{ x: 3556, y: 5401 }, { x: 3544, y: 5413 }, { x: 3550, y: 5401 }, { x: 3556, y: 5413 }];
const ARCANE_CHARGE_OFFSETS = [[0, 0], [0, 1], [0, 2], [1, 2], [2, 2], [2, 1], [2, 0], [1, 0]];

const DUNG = 45504;
const INVISIBLE_BLOCK = 32740;
const FINAL_PHASE_HITPOINTS = 80;
const BASE_DEFENCE = 80;
const MIN_DEFENCE = 60;
const ATTACK_SPEED = 6;
const FIRST_SPECIAL_AFTER = 3;
const AUTOS_BETWEEN_SPECIALS = 5;
const THROW_WARNING = 5;
const AFTER_THROW = 8;
const AFTER_WAKE = 7;
const FIREBALL_FALL_DELAY = 3;
const FIREBALL_MAX_HIT = 24;
const AERIAL_FACTOR = 1.25;
/**
 * A countdown that has to fire `ticks` ticks after the event arming it. The room's own tick counts an
 * armed countdown down in the same tick it is set in (the arming happens in the tick's combat or a
 * task, before the room ticks), so every one of them ran a tick short: a sleep of 54 lasted 53, the
 * eggs' 15-tick fuse went off on the 14th, the first spit 4 after spawning instead of 5. A countdown a
 * handler re-arms after it fires is already right (it counts down, then acts, then re-arms) and is left
 * alone.
 */
function countdown(ticks) {
  return ticks + 1;
}

/** Live's sleep lengths follow More Overlords, not Medic!: 54 then 51, or 51 then 48 with it. */
const SLEEP_TICKS = [54, 51];
const SLEEP_TICKS_MORE_OVERLORDS = [51, 48];
/** Live: the first step is three ticks after the spawn (140 of 140). */
const SWARM_MOVE_DELAY = 2;
/** A swarm that reached her is removed three ticks after its 9607; one that fades at the wake, two. */
const SWARM_ABSORB_TICKS = 3;
const SWARM_FADE_TICKS = 2;
/**
 * Live's first swarm lands six ticks into the sleep at both downings (rel 80 with the down at 74, and
 * 207 with it at 200), and those two sleeps are 51 and 48 ticks long, so the length of the sleep does
 * not move the swarm: one number serves both intermissions.
 */
const SWARM_FIRST = 6;
const EGG_LAND_DELAY = 4;
const EGG_FUSE = 15;
const EGG_HATCH_MAX_HIT = 11;
const DUNG_FLOOR_HIT = 3.2;
const HEAL_CAP = 1.15;
const SWARM_HEAL = [0.08, 0.11];
const SOLDIER_HEAL = [0.015, 0.018];
const MEDICS_HEAL_LIMIT = 0.25;
const MEDIC_INTERVALS = [12, 10, 8, 8];
const MEDIC_FIRST_EXTRA = 6;
const BOMBER_FIRST = 8;
const BOMBER_INTERVAL = 12;
const BOMBER_FLIGHT = 4;
const DEATH_TICKS = 3;
const SPITTER_RANGE = 10;
/**
 * Where live's spitter stops walking: in the one life measured it closed from (3556,5413) to
 * (3553,5413) with the player on (3553,5411), two tiles off, and spat from there. One sample, so the
 * standoff is the least certain number in the room; it is well inside the spit's reach of 10 either
 * way.
 */
const SPITTER_STANDOFF = 2;
/** Severity 30, a 6 first hit (rsprox_transcripts/223/00014.txt tick 1056: poison varp 0 -> 30). */
const SPITTER_POISON = 30;
const SPIT_PRAYER_FACTOR = 0.2;
const SPIT_MAX_HIT = 10;
const SPITTER_SPEED = 3;
const SPITTER_FIRST = 5;
const SOLDIER_MAX_HIT = 17;
const SOLDIER_SPEED = 7;
/** Live: the first heal 7 ticks after the soldier spawns, then one every 5 (14 samples). */
const SOLDIER_FIRST_HEAL = 7;
const SOLDIER_HEAL_INTERVAL = 5;
const AGILE_MAX_HIT = 5;
const AGILE_SPEED = 4;
/**
 * Live's agile scarabs only run (555 of 555 steps) and stand 5-6 tiles from their target: they back
 * off from 4 or closer and close in from 7 or further, attacking every 4 ticks all the while.
 */
const AGILE_TOO_CLOSE = 4;
const AGILE_TOO_FAR = 7;
const AGILE_KEEP = 6;
const AGILE_RUN = 2;
const AGILE_PROGRESS = 64;
const ARCANE_MAX_HIT = 66;
const ARCANE_STEPS = 9;
const ARCANE_CHARGE_FIRST = 5;
const ARCANE_CHARGE_INTERVAL = 3;
const ARCANE_RELOCATE_DAMAGE = 39;
const ARCANE_RELOCATE_HITS = 2;
const ARCANE_LAND_TICKS = 2;
const SCARAB_POINTS = 0.5;
const PRAYER_THIRD = 3;
/** `toa_ambience`, what live plays in her arena until the challenge starts. */
const AMBIENCE_TRACK = 730;
/** `toa_boss_kephri`, the track live starts the tick after "Challenge started: Kephri." (706 -> 707). */
const BOSS_TRACK = 737;

const FLIGHT = [
  { from: 4, cycles: 60, ticks: 2, shadow: 2111 },
  { from: 2, cycles: 90, ticks: 3, shadow: 1446 },
  { from: 0, cycles: 120, ticks: 4, shadow: 1447 },
];
const TRIO_EVERY = [{ from: 4, every: 6 }, { from: 2, every: 8 }];

const TASK = { PERFECT: "Perfect Kephri", MEDICS: "All out of medics", BUG: "Doesn't bug me" };
const BUG_PATH_LEVEL = 4;

const ANIMATION = {
  THROW: 9577, THROW_EGGS: 9578, SUMMON: 9579, AWAKE: 9581, DEATH: 9582, EGG_SPAWN: 8630,
  PLAYER_THROWN: 9799, PLAYER_SLIDE: 1114, SCARAB_SPAWN: 9589, SCARAB_ATTACK: 9587, SPIT: 9588,
  AGILE_ATTACK: 9594, ARCANE_UP: 9598, ARCANE_DOWN: 9596, SWARM_SPAWN: 9605, SWARM_FADE: 9607,
};
const GRAPHIC = {
  BOMBER_SHADOW: 1447, EXPLOSIONS: [2156, 2157, 2158, 2159], BOMBER_EXPLODE: 2148, PLAYER_FLIES: 2146,
  PLAYER_STUN: 245, EGG_BREAK: 2166, DUNG: 2145, ARCANE_CHARGE: 2149, ARCANE_DISPERSE: 2151,
  /** Her shield: alive and downed every third tick, the death as it goes down and the reform as she wakes. */
  SHIELD_ALIVE: 2141, SHIELD_DEAD: 2142, SHIELD_DEATH: 2143, SHIELD_REFORM: 2144,
};
const SHIELD_GRAPHIC_INTERVAL = 3;
/** A heal splat, as live shows the swarm and the soldier topping her shield up (`[hit] id=11`). */
const HEAL_SPLAT = 11;
/**
 * Her shield's splat: live sends 18 on every damaging hit while the shield forms (11719, 11720) are
 * up (82 samples) and the plain 16 on the enrage form (11721, 18). The max-hit variant is the
 * encoder's own: `PlayerSession.MAX_HIT_SPLAT_VARIANTS` turns a chosen 18 into 44 on a max hit (two
 * samples in the capture), so the room only sets the 18. 19 for other viewers is the Nightmare's
 * pairing, not seen in a solo capture.
 */
const SHIELD_SPLAT = { mine: 18, others: 19 };
/**
 * The boss HUD's three bar components: live's teal while her shield forms are up and the default red
 * and green the plugin starts with once she is enraged (BossHud's own COLOURS).
 */
const HUD_COLOURS = { SHIELD: [132, 623, 853], ENRAGED: [25600, 576, 800] };
const EXPLOSION_HEIGHT = 38;
const PROJECTILE = {
  THROW_RISE: 1481, THROW_FALL: 2266, BROWN_EGG: 2164, EGG: 2165, BOMBER: 2147, HEAL: 2150, SPIT: 2152, ARCANE: 2149,
};
/**
 * Live's `progress` field on each of the room's projectiles (the encoder's default is 64, which every
 * one of tsps's went out with): 0 on her rising and falling fireball and on a bomber (44, 41 and 8
 * sends), 30 on the soldier's heal (14), 96 on both eggs (21 and 13). The spitter's 2152 keeps 64.
 */
const THROW_PROGRESS = 0;
const EGG_PROGRESS = 96;
const HEAL_PROGRESS = 30;
/**
 * The room's sounds, by live's own names (rev 243 capture). The room plays every one of them; her
 * attack and the eggs' throw are synths live sends to the player, the rest are positioned
 * `sound_area_v2` at the tile they happen on, with the ranges below.
 */
const SOUND = {
  ATTACK: 6435, FIREBALL_FALL: 5896, FIREBALL_IMPACT: 6475, DEFEND: 6592, SCARAB_DEFEND: 6596,
  SWARM_HEAL: 6462, SOLDIER_HEAL: 6427, EGG_LAND: 6446, EGG_THROW: 6483, EGG_EXPLODE: 6436,
  EGG_KILLED: 6479, DUNG_IMPACT: 6480, DUNG_THROW: 6442, TELEPORT: 6482, THROWN: 3201,
};
const SOUND_RANGE = {
  FIREBALL_FALL: 12, FIREBALL_IMPACT: 6, DEFEND: 10, SCARAB_DEFEND: 10, SWARM_HEAL: 8,
  SOLDIER_HEAL: 9, EGG_LAND: 7, EGG_EXPLODE: 5, EGG_KILLED: 5, DUNG_IMPACT: 10, DUNG_THROW: 9,
  TELEPORT: 9,
};
/**
 * The same 6462 goes with each soldier heal, at her centre, range 9 and 30 client cycles late (27 of
 * 27); a swarm reaching her plays it at the swarm's own tile, range 8, at once.
 */
const SOLDIER_HEAL_ECHO = { delay: 30, range: 9 };
/** The egg's throw is a synth 70 client cycles ahead of the landing; the dung's first impact 17. */
const EGG_THROW_SOUND_DELAY = 70;
const DUNG_IMPACT_SOUND_DELAY = 17;
/** The throw's own `exactmove` starts 5 client cycles in (88 of 89 throws). */
const THROW_MOVE_DELAY = 5;
/**
 * The facing live sends with a throw, by the direction the player is flung, as `Shared.knockback` takes
 * it (its packet remaps the index with [1024, 1536, 0, 512], so 2 is wire 0 and 3 is wire 512). Live
 * sends 0 for a throw due north and for its north-east diagonal alike, 512 for east and south-east,
 * 1024 for south and south-west and 1536 for west and north-west: every recorded throw, with (-,+) the
 * pattern's, not recorded. North-west -> index 1, due west -> 1.
 */
const THROW_DIRECTION = { "0,1": 2, "1,1": 2, "1,0": 3, "1,-1": 3, "0,-1": 0, "-1,-1": 0, "-1,0": 1, "-1,1": 1 };

class KephriRoom extends Raid.Room {
  build() {
    const { NpcIdentifiers } = Shared.core();
    const settings = this.settings;
    this.aerialAssault = settings.isActive("AERIAL_ASSAULT");
    this.blowingMud = settings.isActive("BLOWING_MUD");
    this.livelyLarvae = settings.isActive("LIVELY_LARVAE");
    this.moreOverlords = settings.isActive("MORE_OVERLORDS");
    this.medic = settings.isActive("MEDIC");
    this.phase = 0;
    this.dead = false;
    this.shieldTicks = 0;
    this.attackTicks = ATTACK_SPEED;
    this.specialCycle = FIRST_SPECIAL_AFTER;
    this.dungNext = true;
    this.playerIndex = 0;
    this.eggFuse = 0;
    this.medicTicks = countdown(MEDIC_INTERVALS[0] + MEDIC_FIRST_EXTRA);
    this.shieldGraphicTicks = SHIELD_GRAPHIC_INTERVAL;
    this.bomberTicks = 0;
    this.downPending = false;
    this.aiming = true;
    this.swarmPoint = Shared.random(0, SWARM_POINTS.length - 1);
    this.swarmTicks = 0;
    this.swarmCount = 0;
    this.dung = new Set();
    this.eggs = new Set();
    this.agile = new Set();
    this.swarms = new Set();
    this.overlords = new Set();
    this.kephri = this.spawn(NpcIdentifiers.KEPHRI, SPAWN, { points: 1 });
    if (this.kephri) {
      this.kephri.__toaScripted = true;
      this.kephri.__toaKephri = true;
      this.kephri.getMovementQueue().setBlockMovement(true);
      Shared.setHealthBar(this.kephri, Shared.HEALTH_BAR.KEPHRI_SHIELDED);
    }
    this.setObject(INVISIBLE_BLOCK, SPAWN, 10, 0);
  }

  onStart() {
    this.raid.scale(this.kephri, this.pathLevel());
    this.openBossHud(this.kephri);
  }

  lootSource() {
    return this.kephri;
  }

  /**
   * The area asks this once a tick (`TombsOfAmascutArea.getMusicTrack`) and passes the answer on. Live
   * runs `toa_ambience` in her arena until the challenge and `toa_boss_kephri` from the tick after
   * "Challenge started: Kephri." (706 -> 707). The ambience is named out loud rather than left to null,
   * because the arena's own map area is `toa_boss_kephri` already: null leaves her track running from
   * the moment the player walks in (tsps 1187 against a 1192 start) instead of from the challenge.
   */
  getMusicTrack(_player) {
    return this.isStarted() ? BOSS_TRACK : AMBIENCE_TRACK;
  }

  /**
   * Live colours the HUD's bar to her shield: the back, sliding and remaining parts go to
   * 132 / 623 / 853 (15-bit RGB, teal) with 11719 or 11720 on screen (525 + 58 sends) and only come back
   * to the default 25600 / 576 / 800 from the enrage form 11721 (121 sends). The boss HUD redraws them
   * itself when they change.
   */
  hudValues(player) {
    const values = super.hudValues(player);
    return { ...values, colours: this.phase < 3 ? HUD_COLOURS.SHIELD : HUD_COLOURS.ENRAGED };
  }

  onComplete() {
    this.clearAdds();
    this.clearDung();
    const { raid } = this;
    if (this.teamSize >= 2) raid.completeTask(TASK.PERFECT);
    const survivors = this.deathlessPlayers();
    if (this.medic) raid.completeTask(TASK.MEDICS, survivors);
    const allFive = this.aerialAssault && this.blowingMud && this.livelyLarvae && this.moreOverlords && this.medic;
    if (allFive && this.pathLevel() >= BUG_PATH_LEVEL) raid.completeTask(TASK.BUG, survivors);
  }

  onReset() {
    this.clearAdds();
    this.clearDung();
    this.despawn(this.kephri);
    this.build();
  }

  clearAdds() {
    for (const set of [this.eggs, this.agile, this.swarms, this.overlords]) {
      for (const npc of set) this.despawn(npc);
      set.clear();
    }
  }

  clearDung() {
    for (const key of this.dung) {
      const [x, y] = key.split(",").map(Number);
      this.setObject(-1, { x, y, z: 0 }, 10);
    }
    this.dung.clear();
  }

  alive(npc) {
    return npc && npc.getHitpoints() > 0 && npc.isRegistered?.() !== false;
  }

  /** Whatever of hers hurt `player`: Perfect Kephri goes (only ever a group's task). */
  failPerfect(player, what) {
    if (this.teamSize < 2) return;
    this.raid.failTask(TASK.PERFECT, `${Shared.displayName(player)} was hit by ${what}.`);
  }

  tick() {
    const kephri = this.kephri;
    if (!this.isStarted() || this.dead || !this.alive(kephri)) return;
    this.prune();
    const players = this.challengePlayers();
    if (players.length === 0) return;
    if (this.aiming) this.faceKephri(players);
    this.tickShieldGraphic();
    this.dungDamage(players);
    if (this.eggFuse > 0 && --this.eggFuse === 0) {
      for (const egg of [...this.eggs]) this.hatch(egg);
    }
    this.tickOverlords(players);
    this.tickSwarms();
    this.tickAgile();
    this.tickBombers();
    if (this.shieldTicks > 0) {
      // She sleeps facing nobody: live sends no facing block in the 57 and 54 ticks of her two sleeps,
      // where tsps re-aimed on 54 and 51 of them. Live's last aim is on the downing tick itself (780, 906),
      // so the clock keeps that tick's aim and the held tile is dropped on the next one - which is what
      // a viewer arriving mid-sleep is added without.
      if (this.aiming) {
        this.aiming = false;
        this.later(1, () => this.kephri.holdFaceTile(null));
      }
      this.tickShield();
      return;
    }
    if (this.medic && --this.medicTicks <= 0) {
      this.medicTicks = MEDIC_INTERVALS[this.phase];
      this.spawnSwarm(true);
    }
    if (--this.attackTicks > 0) return;
    this.attackTicks = ATTACK_SPEED;
    // Her aim comes back with her first attack after a wake, not with the wake: live's next facing
    // after the two wakes is 7 ticks later, on the auto (831 -> 838, 954 -> 961).
    if (!this.aiming) {
      this.aiming = true;
      this.faceKephri(players);
    }
    if (this.specialCycle === 0) {
      this.specialCycle = AUTOS_BETWEEN_SPECIALS;
      if (this.dungNext || this.agile.size > 4 + this.teamSize) {
        this.dungNext = false;
        this.prepareDung(players);
      } else {
        this.dungNext = true;
        this.throwEggs();
      }
    } else {
      this.specialCycle--;
      this.regularAttack(players);
    }
  }

  /**
   * She aims at the tile the player stood on when the tick ran, as live does: 302 of its 347 facing
   * blocks, one step behind a running player (738's run from (3558,5416) is faced as (3558,5416)), and
   * the two runs agree send for send - live repeats the previous tile on 220 of those 302 against this
   * room's 172 of 244, over 35 and 38 tiles - so a held tile re-aimed every tick is what live's own
   * wire is, not a defect to smooth over. A held facing also survives the engine's two-tile
   * interaction drop, which is why her aim never turned before round 2.
   */
  faceKephri(players) {
    const target = this.nearest(players);
    if (target) this.kephri.holdFaceTile(target.getLocation());
  }

  /**
   * Live's shield flickers every third tick: alive while she is up, dead while she sleeps. The clock is
   * uninterrupted, and the tick a transition goes out on is one of its slots (2141 at 777, the death
   * 2143 at 780, 2142 from 783; 2142 at 828, the reform 2144 at 831, 2141 from 834), so both
   * transitions re-phase it rather than leaving it free-running.
   */
  tickShieldGraphic() {
    if (--this.shieldGraphicTicks > 0) return;
    this.shieldGraphicTicks = SHIELD_GRAPHIC_INTERVAL;
    const id = this.shieldTicks > 0 ? GRAPHIC.SHIELD_DEAD : GRAPHIC.SHIELD_ALIVE;
    this.kephri.performGraphic(Shared.gfx(id));
  }

  /** The nearest of `players` to her (or to `npc`): the one live's aim follows as he walks. */
  nearest(players, npc = this.kephri) {
    let best = null;
    let distance = Infinity;
    for (const player of players) {
      const d = player.getLocation().getDistance(npc.getLocation());
      if (d < distance) {
        best = player;
        distance = d;
      }
    }
    return best;
  }

  /** Path levels shorten the fireball's fall (every two levels), not her attack speed. */
  flight() {
    const level = this.pathLevel();
    return FLIGHT.find((flight) => level >= flight.from);
  }

  prune() {
    for (const set of [this.eggs, this.agile, this.swarms, this.overlords]) {
      for (const npc of set) {
        if (!this.alive(npc)) set.delete(npc);
      }
    }
  }

  tickBombers() {
    if (this.bomberTicks <= 0 || this.phase >= 3) return;
    if (--this.bomberTicks === 0) {
      this.bomberTicks = BOMBER_INTERVAL;
      this.bombers();
    }
  }

  tickShield() {
    const { NpcIdentifiers, Animation } = Shared.core();
    const kephri = this.kephri;
    if (--this.shieldTicks === 0) {
      kephri.setNpcTransformationId(NpcIdentifiers.KEPHRI);
      kephri.setUntargetable(false);
      kephri.performAnimation(new Animation(ANIMATION.AWAKE));
      kephri.performGraphic(Shared.gfx(GRAPHIC.SHIELD_REFORM));
      // The reform takes the shield clock's slot: the next alive flicker is three ticks after it.
      this.shieldGraphicTicks = SHIELD_GRAPHIC_INTERVAL;
      // Armed in the room's own tick, which returns here before counting it down.
      this.attackTicks = AFTER_WAKE;
      this.medicTicks = countdown(MEDIC_INTERVALS[this.phase] + MEDIC_FIRST_EXTRA);
      // Waking stops the exploding scarabs: live has none of its eight outside the sleeps.
      this.bomberTicks = 0;
      for (const swarm of [...this.swarms]) {
        if (!swarm.__toaSwarm.medic) this.fadeSwarm(swarm);
      }
      return;
    }
    if (--this.swarmTicks <= 0) {
      this.swarmCount++;
      this.swarmTicks = this.swarmGap(this.swarmCount);
      this.spawnSwarm(false);
    }
  }

  /** 4 at 4 ticks apart, 4 at 3, 4 at 2, then every tick. */
  swarmGap(spawned) {
    if (spawned < 4) return 4;
    if (spawned < 8) return 3;
    if (spawned < 12) return 2;
    return 1;
  }

  sleepLength() {
    return (this.moreOverlords ? SLEEP_TICKS_MORE_OVERLORDS : SLEEP_TICKS)[this.phase - 1];
  }

  /**
   * The breaking hit only empties her bar. Everything else - the new form, the stun, the hitpoints that
   * go with it - lands the tick after, as live's does: fill 0 and HUD hp 0 on the hit (73), 11720 with
   * hp 1 and `npc_kephri_stunned` at 74; the final hit at 457, the death at 458 and the challenge
   * complete at 461. `preventDeath` holds her at 0 for that tick, and being untargetable in it keeps a
   * second queued hit from downing her twice.
   */
  downLater() {
    if (this.downPending) return;
    this.downPending = true;
    this.kephri.setUntargetable(true);
    this.later(1, () => {
      this.downPending = false;
      if (!this.onDowned()) this.finalDeath();
    });
  }

  /** Her health reaching zero: the first two times she sleeps; the third, she's up for good. */
  onDowned() {
    const { Animation, NpcIdentifiers } = Shared.core();
    const kephri = this.kephri;
    this.phase++;
    if (this.phase === 4) return false;
    if (this.phase === 3) {
      const scaled = Math.round(FINAL_PHASE_HITPOINTS * this.raid.hitpointFactor(this.pathLevel()));
      kephri.setNpcTransformationId(NpcIdentifiers.KEPHRI_3);
      kephri.performGraphic(Shared.gfx(GRAPHIC.SHIELD_DEATH));
      // As on the first two downings, the shield clock restarts on the transition itself.
      this.shieldGraphicTicks = countdown(SHIELD_GRAPHIC_INTERVAL);
      // Live takes bar 13 away at the switch (`headbar id=13 removed=true`, rel 399) and shows the
      // enraged bar 21 only with her next hit (404, fill 131): the shield's bar is removed here and
      // the enraged type is only set on her, for the update that hit brings. `removeHeadbar` is the
      // wire's removed form; `setHealthBarVisible(false)` would be wrong, since 21 appears four ticks
      // later.
      kephri.removeHeadbar(Shared.HEALTH_BAR.KEPHRI_SHIELDED.id);
      Shared.setHealthBar(kephri, Shared.HEALTH_BAR.KEPHRI_ENRAGED);
      kephri.setUntargetable(false);
      kephri.setMaxHitpoints(scaled);
      kephri.setHitpoints(scaled);
      kephri.setDefenceLevel(BASE_DEFENCE);
      this.specialCycle = AUTOS_BETWEEN_SPECIALS;
      this.attackTicks = countdown(AFTER_THROW);
      this.dungNext = false;
      // The HUD's colours go back to the default on the enrage form, this tick rather than the next.
      this.updateBossHud();
      for (const player of this.challengePlayers()) this.dungAttack(player);
      return true;
    }
    const length = this.sleepLength();
    this.shieldTicks = countdown(length);
    this.swarmTicks = countdown(SWARM_FIRST);
    this.swarmCount = 0;
    // Both intermissions: live's eight bombers are four in each sleep, the first eight ticks in
    // (74 -> 82, 200 -> 208) and then every twelve, and none while she is up.
    this.bomberTicks = countdown(BOMBER_FIRST);
    kephri.setNpcTransformationId(NpcIdentifiers.KEPHRI_2);
    kephri.setUntargetable(true);
    kephri.getCombat().reset();
    kephri.performAnimation(new Animation(ANIMATION.SUMMON));
    kephri.performGraphic(Shared.gfx(GRAPHIC.SHIELD_DEATH));
    // Armed from the downing tick, before the room ticks its own clock this tick, so the first dead
    // flicker comes three ticks after the death graphic and not two.
    this.shieldGraphicTicks = countdown(SHIELD_GRAPHIC_INTERVAL);
    kephri.setHitpoints(1);
    // With More Overlords: spitter and soldier, then arcane, spitter and soldier, a tick apart.
    // Without it the spitter comes alone, then the soldier and, a tick later, the arcane.
    const overlords = this.phase === 1
      ? ["spitting", ...(this.moreOverlords ? ["soldier"] : [])]
      : this.moreOverlords ? ["arcane", "spitting", "soldier"] : ["soldier", "arcane"];
    overlords.forEach((kind, index) => {
      if (index === 0) this.spawnOverlord(kind);
      else this.later(index, () => this.spawnOverlord(kind));
    });
    return true;
  }

  /** Seq and body on the same tick; the challenge completes a little later. */
  finalDeath() {
    const { Animation, NpcIdentifiers } = Shared.core();
    this.dead = true;
    this.kephri.setHitpoints(1);
    this.kephri.setUntargetable(true);
    this.kephri.getCombat().reset();
    this.kephri.performAnimation(new Animation(ANIMATION.DEATH));
    this.kephri.setNpcTransformationId(NpcIdentifiers.KEPHRI_4);
    this.later(DEATH_TICKS, () => this.complete());
  }

  /** How much she can still be healed by, up to 115% of her health; her final phase takes none. */
  healRoom() {
    if (this.phase >= 3) return 0;
    const kephri = this.kephri;
    return Math.floor(kephri.getMaxHitpoints() * HEAL_CAP) - kephri.getHitpoints();
  }

  /** Heals her by a share of her health, up to 115%; her final phase takes no healing. */
  heal(minShare, maxShare) {
    const kephri = this.kephri;
    const maximum = kephri.getMaxHitpoints();
    const room = this.healRoom();
    if (room <= 0) return 0;
    const amount = Math.min(room, Math.max(1, Shared.random(Math.floor(maximum * minShare), Math.floor(maximum * maxShare))));
    kephri.setHitpoints(kephri.getHitpoints() + amount);
    // Live shows the shield regaining: 36 heal splats a fight, 18 in each intermission, the swarm's
    // 39-43 and the soldier's 7 down to 2 as it is hurt.
    kephri.showHitsplat(amount, { mine: HEAL_SPLAT, others: HEAL_SPLAT });
    if (this.phase >= 1 && kephri.getHitpoints() > maximum * MEDICS_HEAL_LIMIT) {
      this.raid.failTask(TASK.MEDICS, "Kephri was healed above 25% of her hitpoints.");
    }
    return amount;
  }

  // -------------------------------------------------------------- attacks

  /** The fireball rises to the tile beside her towards each target, and falls 3 ticks after her throw. */
  regularAttack(players) {
    const { Animation } = Shared.core();
    this.kephri.performAnimation(new Animation(ANIMATION.THROW));
    this.soundAll(SOUND.ATTACK);
    for (const player of players) {
      Shared.tileProjectile(this.area, Shared.loc(CENTRE), Shared.loc(this.besideHer(player.getLocation())), PROJECTILE.THROW_RISE,
        { delay: 39, duration: 51, perTile: 0, startHeight: 175, endHeight: 250, angle: 50, progress: THROW_PROGRESS });
    }
    this.later(FIREBALL_FALL_DELAY, () => {
      if (this.shieldTicks > 0 || this.dead) return;
      this.soundAt(SOUND.FIREBALL_FALL, CENTRE, SOUND_RANGE.FIREBALL_FALL);
      const flight = this.flight();
      this.falling((location) => ({ from: Shared.loc(this.besideHer(location)), id: PROJECTILE.THROW_FALL, cycles: flight.cycles, startHeight: 250, endHeight: 38 / 4, progress: THROW_PROGRESS }),
        flight.shadow, flight.ticks, null, "Kephri's attack");
    });
  }

  besideHer(location) {
    return {
      x: CENTRE.x + Math.sign(location.getX() - CENTRE.x),
      y: CENTRE.y + Math.sign(location.getY() - CENTRE.y),
      z: 0,
    };
  }

  /** Exploding scarabs: her auto's damage and area, a fixed flight, from her centre. */
  bombers() {
    // 450 to 38 on the wire (8 samples), so 450/4 and 38/4 here: the packet multiplies both by 4.
    this.falling(() => ({
      from: Shared.loc(CENTRE), id: PROJECTILE.BOMBER, cycles: BOMBER_FLIGHT * 30,
      startHeight: 450 / 4, endHeight: 38 / 4, progress: THROW_PROGRESS,
    }), GRAPHIC.BOMBER_SHADOW, BOMBER_FLIGHT, GRAPHIC.BOMBER_EXPLODE, "an exploding scarab");
  }

  /** Something falling on every player's tile (3x3 with Aerial Assault). */
  falling(projectile, shadow, ticks, explosion, what) {
    const centres = [];
    const tiles = new Map();
    // Live draws nothing under her: 0 of 20,500 shadows and explosions fall on her 5x5.
    const mark = (x, y) => {
      if (!underKephri(x, y)) tiles.set(`${x},${y}`, { x, y });
    };
    for (const player of this.challengePlayers()) {
      const location = player.getLocation();
      const key = `${location.getX()},${location.getY()}`;
      if (tiles.has(key)) continue;
      mark(location.getX(), location.getY());
      centres.push(key);
      const { from, id, cycles, startHeight, endHeight, progress } = projectile(location);
      Shared.tileProjectile(this.area, from, location.clone(), id, { duration: cycles, perTile: 0, startHeight, endHeight, angle: 115, progress });
    }
    if (this.aerialAssault) {
      for (const key of centres) {
        const [x, y] = key.split(",").map(Number);
        for (let dx = -1; dx <= 1; dx++) for (let dy = -1; dy <= 1; dy++) mark(x + dx, y + dy);
      }
    }
    for (const tile of tiles.values()) this.graphic(shadow, tile);
    this.later(ticks, () => {
      if (this.dead) return;
      const hit = [];
      const centreKeys = new Set(centres);
      for (const tile of tiles.values()) {
        const centre = centreKeys.has(`${tile.x},${tile.y}`);
        // The fireball's blast is drawn on every tile of its 3x3; the bomber's is two graphics on one tile for
        // the whole event - 2148 and, at delay 1 and the same height, one of 2156-2159 (live: 8 exploding
        // scarabs, each with its 2148 and one of the four, against tsps's 171).
        if (explosion) {
          if (centre) {
            this.graphic(explosion, tile, 0, EXPLOSION_HEIGHT);
            this.graphic(Shared.randomOf(GRAPHIC.EXPLOSIONS), tile, 1, EXPLOSION_HEIGHT);
          }
        } else {
          this.graphic(Shared.randomOf(GRAPHIC.EXPLOSIONS), tile, 0, centre && !this.aerialAssault ? EXPLOSION_HEIGHT : 0);
        }
        for (const player of this.challengePlayers()) {
          const location = player.getLocation();
          if (location.getX() === tile.x && location.getY() === tile.y) hit.push(player);
        }
      }
      // One impact sound per event, at the tile it landed on (live: 48 for 41 fireballs and 8 bombers).
      for (const key of centres) {
        const [x, y] = key.split(",").map(Number);
        this.soundAt(SOUND.FIREBALL_IMPACT, { x, y }, SOUND_RANGE.FIREBALL_IMPACT);
      }
      // The splat goes out with the explosion, on the tile the player ended the last tick on.
      for (const player of hit) {
        if (player.getHitpoints() > 0 && this.inChallenge(player)) this.fireballHit(player, what);
      }
    });
  }

  /** Wiki: max hit 24, a third of it through Protect from Magic. */
  fireballHit(player, what) {
    const top = this.maxHit(FIREBALL_MAX_HIT * (this.aerialAssault ? AERIAL_FACTOR : 1));
    let damage = Shared.random(Math.floor(top / 2), top);
    if (Shared.isProtected(player, "magic")) damage = Math.floor(damage * this.throughPrayer(1 / PRAYER_THIRD));
    Shared.bossHit(player, damage);
    if (damage > 0) this.failPerfect(player, what);
  }

  throwEggs() {
    const { Animation } = Shared.core();
    this.kephri.performAnimation(new Animation(ANIMATION.THROW_EGGS));
    this.soundAll(SOUND.EGG_THROW, EGG_THROW_SOUND_DELAY);
    const bigParty = this.teamSize >= 5 ? 2 : 1;
    const brown = (this.livelyLarvae ? Shared.random(3, 5) : 2) * bigParty;
    const tiles = Shared.shuffle(EGG_TILES);
    tiles.forEach((tile, index) => {
      if (this.dung.has(`${tile.x},${tile.y}`)) return;
      Shared.tileProjectile(this.area, Shared.loc(CENTRE), Shared.loc(tile, 0), index < brown ? PROJECTILE.BROWN_EGG : PROJECTILE.EGG,
        { delay: 70, duration: 50, perTile: 0, startHeight: 346 / 4, endHeight: 0, angle: 14, progress: EGG_PROGRESS });
    });
    this.later(EGG_LAND_DELAY, () => {
      if (this.dead || this.challengePlayers().length === 0) return;
      tiles.forEach((tile, index) => this.placeEgg(tile, index < brown));
      this.eggFuse = countdown(EGG_FUSE);
    });
  }

  placeEgg(tile, brown) {
    if (this.dung.has(`${tile.x},${tile.y}`)) return;
    const { NpcIdentifiers, Animation } = Shared.core();
    // An egg pays 1x, as the Wiki's default has every NPC outside its multiplier table ("for most NPCs,
    // 1 damage dealt equates to 1 room point"); it was spawned at 0, which cost a raid about 90 points.
    // Live's damage counter includes the eggs (105 in one run) and its points total fits with them at 1x
    // (3 off) against 21 off at 0x - one live total, one model, so this is a one-sample fit.
    const egg = this.spawn(brown ? NpcIdentifiers.COL_00FFFF_EGG_COL_2 : NpcIdentifiers.COL_00FFFF_EGG_COL, { ...tile, z: 0 }, { scale: false, inert: true });
    if (!egg) return;
    egg.__toaScripted = true;
    egg.__toaEgg = brown ? "brown" : "plain";
    egg.getMovementQueue().setBlockMovement(true);
    egg.performAnimation(new Animation(ANIMATION.EGG_SPAWN));
    this.soundAt(SOUND.EGG_LAND, tile, SOUND_RANGE.EGG_LAND);
    this.eggs.add(egg);
    for (const player of this.challengePlayers()) {
      const location = player.getLocation();
      if (location.getX() === tile.x && location.getY() === tile.y) {
        Shared.bossHit(player, this.maxHit(2));
        this.failPerfect(player, "an egg");
      }
    }
  }

  /** An egg left too long: plain eggs explode, brown ones hatch an agile scarab. */
  hatch(egg) {
    if (!this.alive(egg)) return;
    const location = egg.getLocation().clone();
    this.eggs.delete(egg);
    this.despawn(egg);
    if (egg.__toaEgg === "plain") {
      this.graphic(Shared.randomOf(GRAPHIC.EXPLOSIONS), location);
      this.soundAt(SOUND.EGG_EXPLODE, location, SOUND_RANGE.EGG_EXPLODE);
      for (const player of this.challengePlayers()) {
        if (player.getLocation().getDistance(location) <= 1) {
          player.sendMessage("You are damaged by a nearby egg explosion!");
          const top = this.maxHit(EGG_HATCH_MAX_HIT);
          Shared.bossHit(player, Shared.random(Math.floor(top / 5), top));
          this.failPerfect(player, "an egg explosion");
        }
      }
      return;
    }
    this.graphic(GRAPHIC.EGG_BREAK, location);
    if (this.teamSize >= 2) this.raid.failTask(TASK.PERFECT, "An egg hatched.");
    const { NpcIdentifiers } = Shared.core();
    const scarab = this.spawn(NpcIdentifiers.AGILE_SCARAB, { x: location.getX(), y: location.getY(), z: 0 }, { scale: false, points: SCARAB_POINTS });
    if (!scarab) return;
    // The room moves and attacks with it: the engine's combat lost the target for good when a throw
    // or a dung slide placed the player.
    scarab.__toaScripted = true;
    scarab.__toaAgile = { target: null, attackTicks: countdown(AGILE_SPEED) };
    scarab.setFlag("combat:no-retaliate");
    // Over the other NPCs, not stopped by them.
    scarab.setFlag("movement:walk-through-entities");
    this.agile.add(scarab);
  }

  /**
   * An egg killed by a hit leaves at once, as live's do: the egg is deleted the tick after the hit
   * (3 of 3 samples), with no death animation at all and one positioned 6479 where it stood. The
   * engine's death task would keep a body for three ticks (hit + 1, the animation, then the removal).
   */
  eggBroken(egg) {
    const location = egg.getLocation().clone();
    this.eggs.delete(egg);
    this.later(1, () => {
      this.despawn(egg);
      this.soundAt(SOUND.EGG_KILLED, location, SOUND_RANGE.EGG_KILLED);
    });
  }

  prepareDung(players) {
    const { Graphic } = Shared.core();
    this.attackTicks += THROW_WARNING + AFTER_THROW - ATTACK_SPEED;
    const first = players[this.playerIndex % players.length];
    const second = players[(this.playerIndex + 1) % players.length];
    first.performGraphic(new Graphic(GRAPHIC.PLAYER_FLIES));
    if (this.blowingMud && second !== first) second.performGraphic(new Graphic(GRAPHIC.PLAYER_FLIES));
    this.later(THROW_WARNING, () => {
      if (this.dead || this.shieldTicks > 0) return;
      this.dungAttack(first);
      if (this.blowingMud && second !== first) this.dungAttack(second);
    });
    this.playerIndex += this.blowingMud ? 2 : 1;
  }

  /** Throws a player away from her and leaves a trail of dung where they flew. */
  dungAttack(player) {
    if (this.shieldTicks > 0) return;
    const { Animation } = Shared.core();
    this.kephri.performAnimation(new Animation(ANIMATION.THROW_EGGS));
    this.soundAt(SOUND.DUNG_THROW, CENTRE, SOUND_RANGE.DUNG_THROW);
    this.kephri.holdFaceTile(null);
    if (player.getHitpoints() <= 0 || !this.inChallenge(player)) return;
    const location = player.getLocation();
    const dx = location.getX() - CENTRE.x;
    const dy = location.getY() - CENTRE.y;
    const adx = Math.abs(dx);
    const ady = Math.abs(dy);
    let stepX = Math.sign(dx);
    let stepY = Math.sign(dy);
    if (Math.min(adx, ady) * 2 < Math.max(adx, ady)) {
      if (adx > ady) stepY = 0;
      else stepX = 0;
    }
    if (stepX === 0 && stepY === 0) stepX = 1;
    let end = location.clone();
    for (let i = 0; i < 8 - Math.max(adx, ady); i++) {
      const next = end.transform(stepX, stepY);
      if (!Shared.floorFree(this.area, next) || this.dung.has(`${next.getX()},${next.getY()}`)) break;
      end = next;
    }
    player.sendMessage(`${Shared.highlight("mag", "Kephri throws you back!")}</col>`);
    player.performAnimation(new Animation(ANIMATION.PLAYER_THROWN));
    Shared.sound(player, SOUND.THROWN);
    // The client is busy while the throw carries the player. Live sets it on the throw tick and clears
    // it the tick after at four of its six throws (rel 308->309, 387->388, 399->400, 442->443; 29->31
    // and 167->169 are the two that take two), so the room clears on the next tick.
    player.getPacketSender().sendVarbit(Shared.VARBIT.BUSY, 1);
    Shared.later(player, 1, () => player.isRegistered?.() && player.getPacketSender().sendVarbit(Shared.VARBIT.BUSY, 0));
    player.performGraphic(Shared.gfx(GRAPHIC.PLAYER_STUN, { height: 124 }));
    player.getCombat().reset();
    const distance = end.getDistance(location);
    Shared.knockback(player, end.getX() - location.getX(), end.getY() - location.getY(),
      { ticks: 2, delay: THROW_MOVE_DELAY, speed: distance >= 5 ? 60 : 30, direction: THROW_DIRECTION[`${stepX},${stepY}`] });
    const path = dungTrail({ x: location.getX(), y: location.getY() }, { x: end.getX(), y: end.getY() }, { x: dx, y: dy });
    this.later(2, () => path.forEach((tile, index) => {
      this.graphic(GRAPHIC.DUNG, tile, index * 10);
      // One dung-impact sound per tile, 17 client cycles out and ten apart (live's delays 17 to 67).
      this.soundAt(SOUND.DUNG_IMPACT, tile, SOUND_RANGE.DUNG_IMPACT,
        { delay: DUNG_IMPACT_SOUND_DELAY + index * 10 });
    }));
    this.later(4, () => path.slice(0, 3).forEach((tile) => this.addDung(tile)));
    this.later(5, () => path.slice(3).forEach((tile) => this.addDung(tile)));
  }

  addDung(tile) {
    const key = `${tile.x},${tile.y}`;
    if (this.dung.has(key)) return;
    this.dung.add(key);
    this.setObject(DUNG, { ...tile, z: 0 }, 10, Shared.random(0, 3));
  }

  /** Standing in dung hurts and slides you off it; agile scarabs drown in it. */
  dungDamage(players) {
    if (this.dung.size === 0) return;
    for (const player of players) {
      const location = player.getLocation();
      if (!this.dung.has(`${location.getX()},${location.getY()}`)) continue;
      Shared.bossHit(player, this.maxHit(DUNG_FLOOR_HIT));
      this.failPerfect(player, "dung");
      const free = this.freeTileNear(location);
      if (!free) continue;
      const { Animation } = Shared.core();
      player.forceChat?.("Ouch!");
      player.performAnimation(new Animation(ANIMATION.PLAYER_SLIDE));
      Shared.knockback(player, free.getX() - location.getX(), free.getY() - location.getY(), { ticks: 1, speed: 29 });
    }
    for (const scarab of this.agile) {
      const location = scarab.getLocation();
      if (this.dung.has(`${location.getX()},${location.getY()}`)) Shared.kill(scarab);
    }
  }

  freeTileNear(location) {
    for (let radius = 1; radius <= 10; radius++) {
      for (let x = -radius; x <= radius; x++) {
        for (let y = -radius; y <= radius; y++) {
          if (Math.abs(x) !== radius && Math.abs(y) !== radius) continue;
          const tile = location.transform(x, y);
          if (Shared.floorFree(this.area, tile) && !this.dung.has(`${tile.getX()},${tile.getY()}`)) return tile;
        }
      }
    }
    return null;
  }

  // -------------------------------------------------------------- swarms & overlords

  /** Every Nth swarm of an intermission, from path level 2 (more often from 4), is a trio. */
  trioDue() {
    const level = this.pathLevel();
    const rule = TRIO_EVERY.find((entry) => level >= entry.from);
    return rule ? this.swarmCount % rule.every === 0 : false;
  }

  spawnSwarm(medic) {
    for (const tile of this.swarmTiles(!medic && this.trioDue())) this.addSwarm(tile, medic);
    this.swarmPoint = (this.swarmPoint + Shared.random(1, 2)) % SWARM_POINTS.length;
  }

  /** A trio on three consecutive tiles of the band, a single swarm on any of its tiles. */
  swarmTiles(trio) {
    const band = SWARM_POINTS[this.swarmPoint];
    if (!trio || band.length < 3) return trio ? band.slice() : [Shared.randomOf(band)];
    const start = Shared.random(0, band.length - 3);
    return band.slice(start, start + 3);
  }

  addSwarm(tile, medic) {
    const { NpcIdentifiers, Animation } = Shared.core();
    const swarm = this.spawn(NpcIdentifiers.SCARAB_SWARM_6, { ...tile, z: 0 }, { scale: false, points: SCARAB_POINTS });
    if (!swarm) return;
    swarm.__toaScripted = true;
    swarm.__toaSwarm = { medic, delay: SWARM_MOVE_DELAY, fading: false, wait: false };
    swarm.setFlag("movement:walk-through-entities");
    swarm.performAnimation(new Animation(ANIMATION.SWARM_SPAWN));
    this.swarms.add(swarm);
  }

  /** Swarms crawl to her; reaching her heals her. Medic's move every other tick. */
  tickSwarms() {
    const { PathFinder } = Shared.core();
    const target = this.kephri.getLocation();
    for (const swarm of this.swarms) {
      const state = swarm.__toaSwarm;
      if (state.fading) continue;
      if (state.delay > 0) {
        state.delay--;
        continue;
      }
      const location = swarm.getLocation();
      if (location.getDistance(Shared.loc(CENTRE)) <= 3) {
        this.heal(SWARM_HEAL[0], SWARM_HEAL[1]);
        this.soundAt(SOUND.SWARM_HEAL, location, SOUND_RANGE.SWARM_HEAL);
        this.fadeSwarm(swarm, SWARM_ABSORB_TICKS);
        continue;
      }
      if (state.medic) {
        state.wait = !state.wait;
        if (!state.wait) {
          const next = { x: location.getX() + Math.sign(CENTRE.x - location.getX()), y: location.getY() + Math.sign(CENTRE.y - location.getY()), z: 0 };
          Shared.walkStraight(swarm, next);
        }
        continue;
      }
      if (swarm.getMovementQueue().size() === 0) PathFinder.calculateWalkRoute(swarm, target.getX() + 2, target.getY() + 2);
    }
  }

  fadeSwarm(swarm, ticks = SWARM_FADE_TICKS) {
    if (!this.alive(swarm) || swarm.__toaSwarm.fading) return;
    const { Animation } = Shared.core();
    swarm.__toaSwarm.fading = true;
    swarm.getMovementQueue().reset();
    swarm.performAnimation(new Animation(ANIMATION.SWARM_FADE));
    this.later(ticks, () => {
      this.swarms.delete(swarm);
      this.despawn(swarm);
    });
  }

  /** They hold their distance from one raider each, running, and spit every four ticks. */
  tickAgile() {
    for (const scarab of this.agile) {
      if (!this.alive(scarab)) continue;
      const state = scarab.__toaAgile;
      const players = this.challengePlayers((player) => player.getHitpoints() > 0);
      if (!players.includes(state.target)) state.target = players.length ? Shared.randomOf(players) : null;
      if (!state.target) continue;
      faceTarget(scarab, state.target);
      this.moveAgile(scarab, state.target);
      if (--state.attackTicks > 0) continue;
      state.attackTicks = AGILE_SPEED;
      this.agileSpit(scarab, state.target);
    }
  }

  /** Two tiles a tick towards the tile two away that stands closest to six from its target. */
  moveAgile(scarab, target) {
    const location = scarab.getLocation();
    const at = target.getLocation();
    const gap = (x, y) => Math.max(Math.abs(x - at.getX()), Math.abs(y - at.getY()));
    const distance = gap(location.getX(), location.getY());
    if (distance > AGILE_TOO_CLOSE && distance < AGILE_TOO_FAR) return;
    const score = (d) => Math.abs(d - AGILE_KEEP);
    let best = null;
    let bestScore = score(distance);
    for (let dx = -AGILE_RUN; dx <= AGILE_RUN; dx++) {
      for (let dy = -AGILE_RUN; dy <= AGILE_RUN; dy++) {
        if (Math.max(Math.abs(dx), Math.abs(dy)) !== AGILE_RUN) continue;
        const x = location.getX() + dx;
        const y = location.getY() + dy;
        if (this.dung.has(`${x},${y}`) || underKephri(x, y) || !Shared.floorFree(this.area, { x, y, z: location.getZ() })) continue;
        const found = score(gap(x, y));
        if (found < bestScore) {
          best = { x, y };
          bestScore = found;
        }
      }
    }
    if (!best) return;
    scarab.getMovementQueue().setScriptedRun?.(true);
    Shared.core().PathFinder.calculateWalkRoute(scarab, best.x, best.y);
  }

  /** Its spit lands with the flight: 50 client cycles and 5 a tile. */
  agileSpit(scarab, target) {
    const { Animation } = Shared.core();
    scarab.performAnimation(new Animation(ANIMATION.AGILE_ATTACK));
    const distance = scarab.getLocation().getDistance(target.getLocation());
    const ticks = Shared.tileProjectile(this.area, scarab, target, PROJECTILE.SPIT,
      { delay: 60, duration: Math.max(5, 5 * distance - 10), perTile: 0, startHeight: 10, endHeight: 31, progress: AGILE_PROGRESS });
    this.strike(scarab, target, null, "ranged", AGILE_MAX_HIT, ticks, { scale: false });
  }

  spawnOverlord(kind) {
    if (!this.isStarted() || this.dead) return;
    const { NpcIdentifiers, Animation } = Shared.core();
    const id = { soldier: NpcIdentifiers.SOLDIER_SCARAB, spitting: NpcIdentifiers.SPITTING_SCARAB, arcane: NpcIdentifiers.ARCANE_SCARAB }[kind];
    const tile = { soldier: SOLDIER_SPAWN, spitting: SPITTER_SPAWN, arcane: ARCANE_TILES[0] }[kind];
    // Wiki (25 June 2025): their Defence no longer scales with the raid level.
    const npc = this.spawn(id, { ...tile, z: 0 }, { points: SCARAB_POINTS, scaleDefence: false });
    if (!npc) return;
    Shared.setHealthBar(npc, Shared.HEALTH_BAR.KEPHRI_OVERLORD);
    npc.__toaOverlord = {
      kind, healTicks: countdown(SOLDIER_FIRST_HEAL), attackTicks: countdown(SPITTER_FIRST),
      chargeDelay: countdown(ARCANE_CHARGE_FIRST), charges: 0, tileIndex: 1, flying: 0, hits: 0,
    };
    npc.performAnimation(new Animation(kind === "arcane" ? ANIMATION.ARCANE_DOWN : ANIMATION.SCARAB_SPAWN));
    if (kind === "arcane") {
      // Only the arcane's movement is scripted: it relocates by teleporting.
      npc.__toaScripted = true;
      npc.getMovementQueue().setBlockMovement(true);
    } else if (kind === "spitting") {
      // The spitter walks up to its range and spits through the room's script, never in melee, so it
      // is scripted but not rooted.
      npc.__toaScripted = true;
    } else {
      // Live's soldier walks round her dung to the player (21 steps, never pausing) where the engine's
      // naive chase left it stuck behind the trail for 20 and 30 ticks and it never attacked.
      npc.setFlag("combat:smart-pathing");
      const target = Shared.randomOf(this.challengePlayers());
      if (target) npc.getCombat().attack(target);
    }
    this.overlords.add(npc);
  }

  tickOverlords(players) {
    for (const npc of this.overlords) {
      const state = npc.__toaOverlord;
      if (state.kind === "soldier") this.tickSoldier(npc, state, players);
      else if (state.kind === "spitting") this.tickSpitter(npc, state, players);
      else this.tickArcane(npc, state, players);
    }
  }

  /** The soldier fights in melee and keeps topping her up, by how healthy it is. */
  tickSoldier(npc, state, players) {
    const target = npc.getCombat().getTarget?.();
    if (!target || target.getHitpoints() <= 0 || !this.inChallenge(target)) {
      const next = Shared.randomOf(players);
      if (next) npc.getCombat().attack(next);
    }
    if (--state.healTicks > 0) return;
    state.healTicks = SOLDIER_HEAL_INTERVAL;
    // 14 heal projectiles against live's 14 heal splats: it sent 2150 for nothing above the 115% cap
    // and after she woke (five of its eighteen, three of them past the wake).
    if (this.shieldTicks <= 0 || this.healRoom() <= 0) return;
    Shared.tileProjectile(this.area, npc, this.kephri, PROJECTILE.HEAL, { duration: 30, perTile: 0, startHeight: 25, endHeight: 250 / 4, angle: 2, progress: HEAL_PROGRESS });
    this.soundAt(SOUND.SOLDIER_HEAL, npc.getLocation(), SOUND_RANGE.SOLDIER_HEAL);
    this.soundAt(SOUND.SWARM_HEAL, CENTRE, SOLDIER_HEAL_ECHO.range, { delay: SOLDIER_HEAL_ECHO.delay });
    this.later(1, () => {
      if (!this.alive(npc) || this.dead) return;
      const share = npc.getHitpoints() / npc.getMaxHitpoints();
      this.heal(SOLDIER_HEAL[0] * share, SOLDIER_HEAL[1] * share);
    });
  }

  /**
   * The spitter spits at everyone in reach every three ticks, poisoning them, and walks up to its
   * standoff the way the soldier walks into melee (live: 7 steps over its two lives, 26
   * `facing player=` on the way, each step taken 3 to 5 tiles out, well inside its spit's reach). It
   * walks whatever the distance: gating the step on its own reach is what left it rooted.
   */
  tickSpitter(npc, state, players) {
    const target = this.nearest(players, npc);
    faceTarget(npc, target);
    if (target && npc.getMovementQueue().size() === 0) {
      Shared.core().PathFinder.calculateEntityRoute(npc, target, SPITTER_STANDOFF);
    }
    if (--state.attackTicks > 0) return;
    state.attackTicks = SPITTER_SPEED;
    const { Animation, CombatFactory } = Shared.core();
    npc.performAnimation(new Animation(ANIMATION.SPIT));
    for (const player of players) {
      if (player.getLocation().getDistance(npc.getLocation()) > SPITTER_RANGE) continue;
      const ticks = Shared.tileProjectile(this.area, npc, player, PROJECTILE.SPIT, { delay: 36, duration: 9, perTile: 5, startHeight: 24, endHeight: 31 });
      this.later(ticks, () => {
        if (!this.inChallenge(player) || player.getHitpoints() <= 0) return;
        let damage = Shared.random(0, this.maxHit(SPIT_MAX_HIT));
        if (Shared.isProtected(player, "ranged")) damage = Math.floor(damage * this.throughPrayer(SPIT_PRAYER_FACTOR));
        Shared.bossHit(player, damage);
        if (damage > 0) this.failPerfect(player, "a bodyguard");
        CombatFactory.poisonEntity(player, SPITTER_POISON);
      });
    }
  }

  /**
   * The arcane scarab charges a blast at everyone, then relocates, as it does when hit enough. It
   * faces her centre and nothing else: live sends 8 `facing coord=(3551,5408)` for it and no
   * `facing player=` at all, so it holds that tile rather than an entity facing (which also carried an
   * interaction flag its behaviour has no use for).
   */
  tickArcane(npc, state, players) {
    const { Animation } = Shared.core();
    npc.holdFaceTile(Shared.loc(CENTRE));
    if (state.flying > 0) {
      if (--state.flying === 0) {
        npc.performAnimation(new Animation(ANIMATION.ARCANE_DOWN));
        // A telejump, not moveTo: moveTo drops the scarab out of view for the tick it moves, which
        // flickered it out and back in on every relocation.
        npc.telejump(Shared.loc(ARCANE_TILES[state.tileIndex++ % ARCANE_TILES.length], 0));
        npc.setVisible(true);
        this.soundAt(SOUND.TELEPORT, npc.getLocation(), SOUND_RANGE.TELEPORT);
        state.chargeDelay = countdown(ARCANE_CHARGE_FIRST);
      }
      return;
    }
    if (state.chargeDelay <= 0 || --state.chargeDelay > 0) return;
    state.chargeDelay = ARCANE_CHARGE_INTERVAL;
    state.charges++;
    if (state.charges >= ARCANE_STEPS) {
      const origin = npc.getLocation().transform(1, 1);
      for (const player of players) {
        const ticks = Shared.tileProjectile(this.area, origin, player, PROJECTILE.ARCANE, { duration: 115, perTile: 0, startHeight: 0, endHeight: 0, angle: 20 });
        this.later(ticks, () => {
          if (!this.inChallenge(player) || player.getHitpoints() <= 0) return;
          const top = this.maxHit(ARCANE_MAX_HIT);
          let damage = Shared.random(Math.floor(top / 2), top);
          if (Shared.isProtected(player, "magic")) damage = Math.floor(damage * this.throughPrayer(1 / PRAYER_THIRD));
          Shared.bossHit(player, damage);
          if (damage > 0) this.failPerfect(player, "a bodyguard");
        });
      }
      this.arcaneFlyAway(npc, state);
      return;
    }
    for (let i = 0; i < state.charges && i < ARCANE_CHARGE_OFFSETS.length; i++) {
      const [dx, dy] = ARCANE_CHARGE_OFFSETS[i];
      this.graphic(GRAPHIC.ARCANE_CHARGE, { x: npc.getLocation().getX() + dx, y: npc.getLocation().getY() + dy });
    }
  }

  arcaneFlyAway(npc, state) {
    const { Animation } = Shared.core();
    npc.performAnimation(new Animation(ANIMATION.ARCANE_UP));
    for (let i = 0; i < state.charges && i < ARCANE_CHARGE_OFFSETS.length; i++) {
      const [dx, dy] = ARCANE_CHARGE_OFFSETS[i];
      this.graphic(GRAPHIC.ARCANE_DISPERSE, { x: npc.getLocation().getX() + dx, y: npc.getLocation().getY() + dy });
    }
    state.charges = 0;
    state.flying = ARCANE_LAND_TICKS;
    state.hits = 0;
  }

  graphic(id, tile, delay = 0, height = 0) {
    const location = tile.getX ? tile : Shared.loc({ x: tile.x, y: tile.y, z: 0 });
    const viewer = this.roomPlayers()[0];
    if (viewer) Shared.graphicAt(viewer, id, location, { delay, height });
  }

  /** A synth every player in the room hears (her attack, a throw): live sends these on the player. */
  soundAll(id, delay = 0) {
    for (const player of this.roomPlayers()) Shared.sound(player, id, delay);
  }

  /** A positioned sound at a tile, within `range` (live's `sound_area_v2` for everything else). */
  soundAt(id, tile, range, options) {
    Shared.areaSound(this, id, tile, { range, ...options });
  }
}

/** Whether a tile is under her 5x5. */
function underKephri(x, y) {
  return x >= SPAWN.x && x < SPAWN.x + KEPHRI_SIZE && y >= SPAWN.y && y < SPAWN.y + KEPHRI_SIZE;
}

/**
 * Faces `target` as an entity, with the engine's `interaction:keep` flag: without it an NPC drops its
 * interaction past two tiles and the wire's facing block is change-deduped, so a scarab 10 tiles away
 * turns to nobody. The Sire, Zulrah and the Inferno's creatures take the same flag.
 */
function faceTarget(npc, target) {
  if (!npc || !target) return npc;
  npc.setFlag?.("interaction:keep", true);
  npc.setMobileInteraction?.(target);
  return npc;
}

/** Tiles from `from` (exclusive) to `to` (inclusive), as straight as the grid allows. */
function line(from, to) {
  const tiles = [];
  const steps = Math.max(Math.abs(to.x - from.x), Math.abs(to.y - from.y));
  for (let i = 1; i <= steps; i++) {
    tiles.push({ x: Math.round(from.x + ((to.x - from.x) * i) / steps), y: Math.round(from.y + ((to.y - from.y) * i) / steps) });
  }
  return tiles;
}

/**
 * The tiles her dung covers, from the tile the throw starts on to the one it lands on (`steps` tiles
 * on): the throw distance + 1 in every case. A cardinal throw and one that leaves her along a pure
 * diagonal (`rel`, the player's offset from her centre, with |x| == |y|) is the straight line from the
 * start tile, start included. Otherwise the trail starts one step along the axis the player is furthest
 * on the *other* side of and puts its one narrow-axis step last, so a (+5,+5) throw from rel (2,3) dungs
 * (3554,5411) (3555,5412) (3556,5413) (3557,5414) (3558,5415) (3558,5416) - the start tile itself is
 * not dunged.
 *
 * 23 of the 25 live throws the report measured fit (its two leftovers are another party member's trail
 * crossing the box); of this raid's own six, the (+5,-5) one puts that narrow step a tile earlier than
 * this, which nothing explains yet.
 */
function dungTrail(start, end, rel) {
  const sx = Math.sign(end.x - start.x);
  const sy = Math.sign(end.y - start.y);
  const steps = Math.max(Math.abs(end.x - start.x), Math.abs(end.y - start.y));
  if (sx === 0 || sy === 0 || Math.abs(rel.x) === Math.abs(rel.y)) {
    return Array.from({ length: steps + 1 }, (_, i) => ({ x: start.x + sx * i, y: start.y + sy * i }));
  }
  const alongX = Math.abs(rel.y) > Math.abs(rel.x);
  const tiles = [{ x: start.x + (alongX ? sx : 0), y: start.y + (alongX ? 0 : sy) }];
  for (let i = 1; i < steps; i++) {
    const last = tiles[tiles.length - 1];
    tiles.push({ x: last.x + sx, y: last.y + sy });
  }
  const last = tiles[tiles.length - 1];
  tiles.push({ x: last.x + (alongX ? 0 : sx), y: last.y + (alongX ? sy : 0) });
  return tiles;
}

function kephriRoomOf(npc) {
  const room = npc?.__toaRoom;
  return room instanceof KephriRoom && !room.destroyed ? room : null;
}

// ------------------------------------------------------------------ hooks

/** Her defence floor, an egg always taking a max hit, and the arcane scarab's relocating. */
function kephriHit(event) {
  const room = kephriRoomOf(event.npc);
  if (!room) return;
  const { npc, hit } = event;
  if (npc.__toaKephri) {
    room.soundAt(SOUND.DEFEND, npc.getLocation(), SOUND_RANGE.DEFEND);
    if (room.shieldTicks > 0) {
      for (const part of hit.getHits()) part.setDamage(0);
      hit.updateTotalDamage();
    } else if (room.phase < 3) {
      // Her shield takes its own splat while its forms are up: live sends 18 (44 on a max hit) on
      // every damaging hit of the two shield phases and the plain 16 once she is enraged. Zeros are
      // the ordinary blocker splat 12 either way.
      for (const part of hit.getHits()) {
        if (part.getDamage() > 0) part.setSplatTypes(SHIELD_SPLAT.mine, SHIELD_SPLAT.others);
      }
    }
    if (npc.getDefenceLevel() < MIN_DEFENCE) npc.setDefenceLevel(MIN_DEFENCE);
    return;
  }
  const attacker = hit.getAttacker?.();
  if (npc.__toaOverlord || npc.__toaAgile || npc.__toaSwarm) {
    room.soundAt(SOUND.SCARAB_DEFEND, npc.getLocation(), SOUND_RANGE.SCARAB_DEFEND);
  }
  const overlord = npc.__toaOverlord;
  // A killing hit kills it where it is: no relocation goes out with it.
  if (overlord?.kind === "arcane" && overlord.flying === 0 && attacker?.isPlayer?.()
    && hit.getTotalDamage() < npc.getHitpoints()) {
    overlord.hits++;
    if (hit.getTotalDamage() >= ARCANE_RELOCATE_DAMAGE || overlord.hits >= ARCANE_RELOCATE_HITS + room.teamSize) {
      room.arcaneFlyAway(npc, overlord);
    }
  }
}

/** "combat:damage-apply": a thrall's hit skips `kephriHit`, and takes her shield's splat too (live: 18, never 16). */
function thrallShieldSplat({ target, hit }) {
  if (hit.getOrigin?.() !== "thrall" || !target?.__toaKephri || hit.getDamage() <= 0) return;
  const room = kephriRoomOf(target);
  if (room && room.shieldTicks <= 0 && room.phase < 3) hit.setSplatTypes(SHIELD_SPLAT.mine, SHIELD_SPLAT.others);
}

/**
 * Wiki: "Players will deal their max hit on the eggs regardless of combat style." Her eggs take the
 * weapon's own maximum however the hit is rolled: the room's old rewrite used the *selected spell's*
 * maximum, so a powered staff (Eye of Ayak) hit an egg for 1 and the egg survived. The engine rolls the
 * maximum for every style here, as the Nightmare's sleepwalkers do. The healing swarms are the same:
 * live never misses a living one and every damaging hit on it is its full 10 (888 of 889).
 */
function eggHitRoll(roll) {
  if (!roll.target?.__toaEgg && !roll.target?.__toaSwarm) return;
  roll.forceAccurate = true;
  roll.forceMaxHit = true;
}

/** A bodyguard's own melee, the one attack that doesn't go through the room's scripts. */
function bodyguardHit(event) {
  const attacker = event.hit.getAttacker?.();
  if (!attacker?.__toaOverlord) return;
  const room = kephriRoomOf(attacker);
  if (room && event.hit.getTotalDamage() > 0) room.failPerfect(event.player, "a bodyguard");
}

function kephriDowned(event) {
  const { npc } = event;
  const room = kephriRoomOf(npc);
  if (!room) return;
  if (npc.__toaKephri) {
    // She stays where she fell, as a corpse, rather than despawning; the down itself is a tick later.
    event.preventDeath = true;
    room.downLater();
    return;
  }
  if (npc.__toaEgg) {
    // No death sequence: live deletes a killed egg the tick after the hit (3 of 3), where the engine's
    // death task keeps a body for three.
    event.preventDeath = true;
    room.eggBroken(npc);
    return;
  }
  if (npc.__toaAgile || npc.__toaSwarm || npc.__toaOverlord) {
    const killer = npc.getCombat().getKiller?.(false);
    if (killer) room.raid.tally(killer, "scarabsKilled");
  }
}

/** Actual combat forms; cinematic actors and projectile/scenery helpers stay excluded. */
function describeEncounters({ npcIds }) {
  const N = Shared.core().NpcIdentifiers;
  for (const id of [N.KEPHRI, N.KEPHRI_2, N.KEPHRI_3, N.AGILE_SCARAB, N.SCARAB_SWARM_6, N.SOLDIER_SCARAB, N.SPITTING_SCARAB, N.ARCANE_SCARAB]) npcIds.add(id);
}

module.exports = Object.assign(registerKephri, { FLIGHT, DUNG, EGG_FUSE });

function registerKephri(api) {
  Shared.bind(api);
  api.onCustomEvent("bestiary:encounters", describeEncounters);
  Raid.registerRoom("SCABARAS_BOSS", KephriRoom);
  api.onNpcHitModify(kephriHit);
  api.onCustomEvent("combat:damage-apply", thrallShieldSplat);
  api.onCombatHitRoll(eggHitRoll);
  api.onPlayerHitModify(bodyguardHit);
  api.onNpcBeforeDeath(kephriDowned);
  registerScarabCombat(api);
}

function registerScarabCombat(api) {
  const { CombatMethod, CombatType, Animation, NpcIdentifiers } = api.core;

  class SoldierScarabCombatMethod extends CombatMethod {
    type() {
      return CombatType.MELEE;
    }

    attackSpeed() {
      return SOLDIER_SPEED;
    }

    start(npc) {
      npc.performAnimation(new Animation(ANIMATION.SCARAB_ATTACK));
    }

    hits(npc, target) {
      const room = kephriRoomOf(npc);
      if (!room) return [];
      return [room.styledHit(npc, target, this, "melee", SOLDIER_MAX_HIT, 0)];
    }
  }

  api.registerNpcCombatMethodProvider(NpcIdentifiers.SOLDIER_SCARAB, SoldierScarabCombatMethod);
}
