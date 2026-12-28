"use strict";

/**
 * The Crystalline and Corrupted Hunllef (Wiki, both use the same mechanics):
 * - 600 / 1000 hitpoints, an attack every 5 ticks; Ranged first, switching between Ranged and
 *   Magic every 4 attacks (tornado and prayer-disabling attacks count, the stomp does not), with
 *   an animation as it switches;
 * - it protects against one style; every 6th off-prayer hit, zero hits included, it switches to
 *   protect against that hit's style. Hits it protects against do nothing;
 * - a stomp if the player stands under it when it attacks;
 * - tornadoes that chase the player for 20 ticks: Crystalline 1 / 2 / 3, Corrupted 2 / 3 / 4,
 *   above 66% / 33-66% / below 33% of its hitpoints, never as a style's last attack;
 * - floor tiles that turn blue (Corrupted: crimson) then orange; orange tiles hurt 10-20 a tick.
 *   Three sets of patterns by those thirds, turning orange faster each time.
 *
 * Max hits by full crystal armour tier (none / basic / attuned / perfected), Wiki:
 * - Crystalline, correct protection prayer: 12 / 10 / 8 / 6;
 * - Corrupted: 16 / 13 / 10 / 8 with it, 68 / 55 / 45 / 35 without; stomp up to 68.
 * The Wiki gives no Crystalline maxes without prayer: they are the Corrupted ratio per tier
 * (51 / 42 / 36 / 26), and its stomp the unprotected, unarmoured max.
 *
 * Where the Wiki gives no value live does: rsprox 3276 and 3285 (two Crystalline fights and a
 * Corrupted one, 15-16 October 2025) and the nine 5-tick fights of 1158 (April 2026), 12 fights in
 * all. All three are seasonal worlds; the Hunllef in these fights is the main game's (the Echo is
 * its own fight, EchoHunllef).
 * - Timing: its first attack 3 ticks after the barrier, and the floor 7 ticks after it. A hit lands
 *   as its shot does, which leaves from its tile nearest the player and takes 49 client cycles and 5
 *   more a tile; the stomp hurts 2 ticks after it.
 * - The style change: a growl 3 ticks after a style's third attack, naming the style to come
 *   (70 of 70), and the transition animation and growl 2 ticks after the fourth (66 of 66).
 * - Tornadoes appear 3 ticks after the summon. The first summon is 6-11 attacks in and each later
 *   one 9-14 attacks after the last; one due on a style's last attack waits for the next (22 of 22
 *   summons were off it, as the Wiki says). A tornado moves a tile a tick by in-view teleports,
 *   from the tick after it appears (566 of 566 moves in 3276 and 3285), and is gone 20 or 21
 *   ticks after it appeared (24 of 30 at 21; the first fight of 3276 had 6 of its 8 at 20); one
 *   that ended the last tick on the player's tile hurts them (15 of 16) and holds its tile that tick
 *   (15 of 15), as each step is toward where the player ended the last tick.
 * - The prayer-disabling attack: 24 of the 31 full Magic runs had exactly one and none had two, at
 *   any of the four attacks (3 / 9 / 6 / 7). Ours: four runs in five get one, at a random attack of
 *   the four, and one that falls on a summon is not used (4 of the 7 runs with a summon had one).
 * - The floor: each pattern starts as the last one clears. Blue (crimson) for 8 / 6 / 4 ticks
 *   (Corrupted 7 / 5 / 3) by its hitpoints' third, then orange for twice that, each read from its
 *   hitpoints as the tick comes; the fight's first pattern stays blue a tick longer. The patterns
 *   are live's sets, the ones the Echo uses too (EchoHunllef.PATTERNS). An orange tile hurts a
 *   player who ended the last tick on it, as recorded for the Echo; the three fights with the
 *   normal Hunllef hold two floor hits, too few to check it there.
 * - The protection prayer is the one up as the attack's tick ends, not as the shot lands
 *   (prayerAtFire). In rsprox 3276 and 3285, 7 shots whose right prayer went up the tick after the
 *   attack hit 29-38 five times (the prayed cap is 13) and 0 and 1 once each; 7 of 7 shots whose
 *   prayer went up on the attack's own tick hit 0-9 (3285 ticks 2294, 3228, 3238; 3276 ticks 10903,
 *   10918, 12100, 12170). The Echo's fights in 1158 agree (EchoHunllef).
 * - Its death: the death form 3 ticks after its death animation, there for 3 ticks (Run.Gauntlet).
 * - The sounds and graphics below.
 */

const Shared = require("./Shared.Gauntlet");
const PrayerPenetration = require("../../combat/PrayerPenetration");
const Items = require("./Items.Gauntlet");
const GauntletMap = require("./Map.Gauntlet");
const Resources = require("./Resources.Gauntlet");

const IDS = {
  regular: { melee: 9021, ranged: 9022, magic: 9023, death: 9024, tornado: 9025, floor: 36149 },
  corrupted: { melee: 9035, ranged: 9036, magic: 9037, death: 9038, tornado: 9039, floor: 36046 },
};
const STYLES = ["melee", "ranged", "magic"];
// Its overhead prayer: an index in the headicons_prayer sprites.
const HEAD_ICON = { melee: 0, ranged: 1, magic: 2 };
const NO_HEAD_ICON = -1;
const HITPOINTS = { regular: 600, corrupted: 1000 };
const MAX_HIT = {
  regular: { prayed: [12, 10, 8, 6], unprayed: [51, 42, 36, 26], stomp: 51 },
  corrupted: { prayed: [16, 13, 10, 8], unprayed: [68, 55, 45, 35], stomp: 68 },
};
const TORNADO_DAMAGE = {
  regular: [[10, 20], [10, 16], [7, 13], [5, 10]],
  corrupted: [[15, 30], [15, 25], [10, 20], [7, 15]],
};
const TORNADOES = { regular: [1, 2, 3], corrupted: [2, 3, 4] };

const ATTACK_SPEED = 5;
const ATTACKS_PER_STYLE = 4;
const OFF_PRAYER_HITS_PER_SWITCH = 6;
const FIRST_ATTACK_TICKS = 3;
/** The growl comes this long after a style's third attack, the transition this long after its fourth. */
const GROWL_TICKS = 3;
const SWITCH_ANIMATION_TICKS = 2;
/** The first summon is this many attacks in, each later one this many after the last. */
const FIRST_SUMMON = [6, 11];
const SUMMON_EVERY = [9, 14];
const TORNADO_DELAY = 3;
const TORNADO_TICKS = 20;
const STOMP_DELAY = 2;
const FIRST_PATTERN_TICKS = 7;
/** Ticks a pattern stays blue (crimson) by hitpoint third; orange lasts twice as long. */
const WARN_TICKS = { regular: [8, 6, 4], corrupted: [7, 5, 3] };
const FIRST_WARN_EXTRA = 1;
const ORANGE_FACTOR = 2;
const FLOOR_DAMAGE = [10, 20];
/** The share of Magic runs that hold a prayer-disabling attack (see the header). */
const DISABLE_RUN_CHANCE = 0.8;

const ANIMATION = { ATTACK: 8419, TORNADO: 8418, STOMP: 8420, TO_MAGIC: 8754, TO_RANGED: 8755, DEATH_FORM: 8422 };
/** Its shots, and what they leave on the player as they land. */
const SPOTANIM = {
  regular: { ranged: 1711, magic: 1707, magicImpact: 1709, disable: 1713, disableImpact: 1715, tornadoHit: 1717 },
  corrupted: { ranged: 1712, magic: 1708, magicImpact: 1710, disable: 1714, disableImpact: 1716, tornadoHit: 1718 },
};
/** A shot's launch and landing cycles (5 more a tile from its nearest tile), heights and slope. */
const SHOT = { start: 19, landBase: 49, perTile: 5, startHeight: 53.5, endHeight: 31, angle: 18 };
const IMPACT_HEIGHT = 124;
const CYCLES_PER_TICK = 30;
/**
 * synth_sound ids with their delay in client cycles. Its own hit sound (4166) and death sound
 * (4167) are its definition's (npc-combat-sounds.json, npc-combat-defs.json).
 */
const SOUNDS = {
  ranged: [[4161, 2], [1965, 6]],
  magic: [[4154, 2], [222, 6]],
  magicImpact: 223,
  disable: [[4154, 2], [134, 6]],
  disableImpact: 135,
  summon: [[4180, 0], [3752, 60], [975, 65]],
  stomp: [[4180, 0], [3752, 60]],
  /** By the style it is about to change to. */
  growl: { ranged: 6996, magic: 6997 },
  /** Live sends the transition's growl twice in the one tick. */
  transition: [[6994, 0], [6994, 0]],
};
/** sound_area ids, each heard 16 tiles off: a tornado's hit at the player, the floor changing at the arena's middle. */
const AREA_SOUND = { tornadoHit: 4114, floor: 1315, radius: 16 };
const STOMP_MESSAGE = "You're trampled beneath the Hunllef.";
const DISABLED_MESSAGE = "<col=ef1020>Your prayers have been disabled!</col>";
// From the boss room's corner: the arena floor, where the Hunllef stands, and where the floor sounds from.
const ARENA = { min: 2, size: 12 };
const SPAWN = { x: 6, y: 7 };
/**
 * Before the fight it walks about its whole room (rsprox 3276 ticks 10071-10635: 212 steps over every tile of the
 * arena its 5x5 body can stand on; 3285: 253 steps Crystalline, 309 Corrupted). The south-western tile ranges over
 * the arena less its width, so the arena's floor is the bound and the radius only the room's.
 */
const WANDER_RADIUS = 8;
const FLOOR_SOUND_TILE = { x: 8, y: 8 };
const SIZE = 5;
// Near-Reality's: it closes in until the player is within 5 tiles of it, then holds.
const ATTACK_DISTANCE = 5;

function square(size, x, y) {
  const tiles = [];
  for (let i = 0; i < size; i++) for (let j = 0; j < size; j++) tiles.push([x + i, y + j]);
  return tiles;
}

function rectangle(width, height, x, y) {
  const tiles = [];
  for (let i = 0; i < width; i++) for (let j = 0; j < height; j++) tiles.push([x + i, y + j]);
  return tiles;
}

/**
 * Live's floor patterns by hitpoint third, as arena offsets: 6x6 squares; then the inner squares,
 * a 4-wide band along a wall or a 3-wide band along two facing walls; then four 4x4 squares in
 * the corners or a tile in from them, 3x3 corners with a 4x4 middle, a 2-wide ring, or the middle
 * 6x6.
 */
const PATTERNS = [
  [square(6, 0, 0), square(6, 6, 0), square(6, 0, 6), square(6, 6, 6),
    square(6, 2, 2), square(6, 4, 2), square(6, 2, 4), square(6, 4, 4)],
  [square(6, 2, 2), square(6, 4, 2), square(6, 2, 4), square(6, 4, 4),
    rectangle(4, 12, 0, 0), rectangle(4, 12, 8, 0), rectangle(12, 4, 0, 0), rectangle(12, 4, 0, 8),
    [...rectangle(3, 12, 0, 0), ...rectangle(3, 12, 9, 0)], [...rectangle(12, 3, 0, 0), ...rectangle(12, 3, 0, 9)]],
  [[...square(4, 0, 0), ...square(4, 8, 0), ...square(4, 0, 8), ...square(4, 8, 8)],
    [...square(4, 1, 1), ...square(4, 7, 1), ...square(4, 1, 7), ...square(4, 7, 7)],
    [...square(3, 0, 0), ...square(3, 9, 0), ...square(3, 0, 9), ...square(3, 9, 9), ...square(4, 4, 4)],
    [...rectangle(2, 12, 0, 0), ...rectangle(2, 12, 10, 0), ...rectangle(8, 2, 2, 0), ...rectangle(8, 2, 2, 10)],
    square(6, 3, 3)],
];

function randomInt(random, min, max) {
  return min + Math.floor(random() * (max - min + 1));
}

/**
 * The armour tier for damage: the sum of the tiers worn (basic 1, attuned 2, perfected 3) over three
 * pieces. Wiki, The Gauntlet: two perfected pieces or one of each tier (6) equal a full attuned set; only the
 * sums 0, 3, 6 and 9 are documented, the others round down.
 */
function armourTier(player, mode) {
  const items = Items.itemsFor(mode);
  let sum = 0;
  for (const piece of ["helm", "body", "legs"]) {
    sum += items[piece].findIndex((id) => player.getEquipment().contains(id)) + 1;
  }
  return Math.floor(sum / 3);
}

function protects(player, style) {
  const { PrayerHandler } = Shared.core();
  const prayer = style === "magic" ? PrayerHandler.PROTECT_FROM_MAGIC : PrayerHandler.PROTECT_FROM_MISSILES;
  return PrayerHandler.isActivated(player, prayer);
}

/** A Hunllef's hit that no prayer or armour stops: its stomp, tornadoes and floor. */
function damage(target, amount) {
  const { HitDamage, HitMask } = Shared.core();
  if (!target || target.getHitpoints() <= 0) return;
  const hit = new HitDamage(Math.max(0, Math.trunc(amount)), amount > 0 ? HitMask.RED : HitMask.BLUE).markMonsterHit();
  target.getCombat().getHitQueue().addPendingDamage([hit]);
}

/** A combat style key for a hit's combat type. */
function styleOf(combatType) {
  const { CombatType } = Shared.core();
  if (combatType === CombatType.MAGIC) return "magic";
  if (combatType === CombatType.RANGED) return "ranged";
  return "melee";
}

/** Plays `[id, delay]` synths to the player alone, as live sends the fight's sounds. */
function sounds(player, list) {
  const sender = player.getPacketSender?.();
  for (const [id, delay] of list) sender?.sendSoundEffect?.(id, 1, delay);
}

class HunllefFight {
  constructor(run) {
    this.run = run;
    this.mode = run.mode;
    this.random = run.random;
    this.ids = IDS[this.mode];
    this.protecting = STYLES[Math.floor(this.random() * STYLES.length)];
    this.style = "ranged";
    this.attacks = 0;
    this.offPrayerHits = 0;
    // For the Combat Achievements: damage taken off prayer, from tornadoes, the floor and the
    // stomp, and the player's hits with a style it protects against.
    this.taken = { offPrayer: 0, avoidable: 0 };
    this.wrongStyleHits = 0;
    this.ticks = 0;
    this.nextAttack = 0;
    this.nextSummon = randomInt(this.random, ...FIRST_SUMMON);
    this.nextPattern = FIRST_PATTERN_TICKS;
    // Which of a Magic run's four attacks disables prayers; the fight opens with a Ranged run.
    this.disableAt = -1;
    this.tornadoes = [];
    // Shots whose prayer is still to be read (prayerAtFire), read first thing in the next tick.
    this.unread = [];
    this.floor = new Map();
    this.pattern = null;
    this.patterned = false;
    this.task = null;
    this.npc = this.spawn();
  }

  room() {
    return this.run.map.room(GauntletMap.CENTRE, GauntletMap.CENTRE);
  }

  arenaTile(x, y) {
    return this.run.map.roomTile(this.room(), ARENA.min + x, ARENA.min + y);
  }

  spawn() {
    const tile = this.run.map.roomTile(this.room(), SPAWN.x, SPAWN.y);
    const npc = Shared.api().spawnNpc({ id: this.ids[this.protecting], x: tile.getX(), y: tile.getY(), z: tile.getZ(), wanderRadius: 0 });
    if (!npc) return null;
    npc.__skipDefaultRespawn = true;
    npc.__gauntletRun = this.run;
    npc.__gauntletScripted = true;
    npc.__gauntletHunllef = this;
    npc.setFlag("combat:no-retaliate");
    npc.setFlag("interaction:keep");
    npc.setHeadIcon(HEAD_ICON[this.protecting]);
    // The Echo's fight has no preparation: it stands. The others walk about the arena until the fight begins.
    if (this.run.echo) {
      npc.getMovementQueue().setBlockMovement(true);
    } else {
      const coordinator = npc.getMovementCoordinator?.();
      const min = this.arenaTile(0, 0);
      const max = this.arenaTile(ARENA.size - SIZE, ARENA.size - SIZE);
      coordinator?.setWanderBounds({ minX: min.getX(), minY: min.getY(), maxX: max.getX(), maxY: max.getY() });
      coordinator?.setRadius(WANDER_RADIUS);
    }
    this.run.map.add(npc);
    return npc;
  }

  /** The fight begins: the Hunllef starts attacking and the floor starts. */
  start() {
    if (this.task || !this.npc) return;
    this.nextAttack = this.ticks + FIRST_ATTACK_TICKS;
    this.nextPattern = this.ticks + FIRST_PATTERN_TICKS;
    // It stops walking about (spawn), wherever it stands: the fight is from there.
    const coordinator = this.npc.getMovementCoordinator?.();
    coordinator?.setRadius(0);
    coordinator?.setWanderBounds(null);
    this.npc.getMovementQueue().reset();
    this.npc.getMovementQueue().setBlockMovement(false);
    this.npc.setMobileInteraction?.(this.run.player);
    this.task = Shared.repeat(this, 1, () => this.tick());
  }

  stop() {
    this.task?.stop?.();
    this.task = null;
    for (const tornado of this.tornadoes) Shared.api().removeNpc(tornado.npc);
    this.tornadoes = [];
    this.floor.clear();
    this.pattern = null;
  }

  /**
   * Its death form (crystal_hunllef_death, hunllef_death_part_b), with no prayer overhead: live
   * shows it 3 ticks after its death animation starts (rsprox 3285 ticks 2351 and 3416).
   */
  deathForm() {
    this.npc.setNpcTransformationId(this.ids.death);
    this.npc.setHeadIcon(NO_HEAD_ICON);
    this.npc.performAnimation(new (Shared.core().Animation)(ANIMATION.DEATH_FORM));
  }

  phase() {
    const left = this.npc.getHitpoints() / (this.npc.getMaxHitpoints?.() ?? HITPOINTS[this.mode]);
    return left > 2 / 3 ? 0 : left > 1 / 3 ? 1 : 2;
  }

  tick() {
    const player = this.run.player;
    if (this.run.stage !== "boss" || !this.npc || this.npc.getHitpoints() <= 0 || player.getHitpoints?.() <= 0) {
      this.stop();
      return false;
    }
    this.readShots();
    this.ticks++;
    if (this.npc.getInteractingMobile?.() !== player) this.npc.setMobileInteraction?.(player);
    this.approach(player);
    this.tickTornadoes(player);
    this.tickFloor(player);
    this.tickSwitch(player);
    if (this.ticks >= this.nextAttack) this.attack(player);
    return true;
  }

  /** Something of the fight's a few ticks on, dropped if the fight is over by then: as tick() stops it. */
  later(ticks, action) {
    Shared.later(this, Math.max(1, ticks), () => {
      if (this.dead || this.run.stage !== "boss" || this.npc.getHitpoints() <= 0) return;
      if (this.run.player.getHitpoints?.() <= 0) return;
      action();
    });
  }

  // -------------------------------------------------------------- attacks

  /** Tiles between the player and the Hunllef's 5x5 body (0 under it). */
  distanceTo(player) {
    const npcTile = this.npc.getLocation();
    const here = player.getLocation();
    const gap = (value, from) => Math.max(0, from - value, value - (from + SIZE - 1));
    return Math.max(gap(here.getX(), npcTile.getX()), gap(here.getY(), npcTile.getY()));
  }

  /** One step closer while the player is out of its reach, around the arena's walls. */
  approach(player) {
    if (this.distanceTo(player) <= ATTACK_DISTANCE) return;
    const { RegionManager } = Shared.core();
    const from = this.npc.getLocation();
    const centre = (axis) => axis + Math.floor(SIZE / 2);
    const dx = Math.sign(player.getLocation().getX() - centre(from.getX()));
    const dy = Math.sign(player.getLocation().getY() - centre(from.getY()));
    for (const [x, y] of [[dx, dy], [dx, 0], [0, dy]]) {
      if (x === 0 && y === 0) continue;
      if (!RegionManager.canMove(from.getX(), from.getY(), from.getX() + x, from.getY() + y, from.getZ(), SIZE, SIZE, this.run.map)) continue;
      const movement = this.npc.getMovementQueue();
      movement.reset();
      movement.addSteps(from.transform(x, y));
      return;
    }
  }

  underneath(player) {
    const npcTile = this.npc.getLocation();
    const x = player.getLocation().getX() - npcTile.getX();
    const y = player.getLocation().getY() - npcTile.getY();
    return x >= 0 && y >= 0 && x < SIZE && y < SIZE;
  }

  attack(player) {
    this.nextAttack = this.ticks + ATTACK_SPEED;
    if (this.underneath(player)) {
      this.stomp(player);
      return;
    }
    if (this.summonDue()) this.summon(player);
    else this.standardAttack(player);
    if (this.countAttack() && this.style === "magic") {
      this.disableAt = this.random() < DISABLE_RUN_CHANCE ? randomInt(this.random, 0, ATTACKS_PER_STYLE - 1) : -1;
    }
  }

  /** The stomp is not one of the four attacks before a switch. */
  stomp(player) {
    this.npc.performAnimation(new (Shared.core().Animation)(ANIMATION.STOMP));
    sounds(player, SOUNDS.stomp);
    player.sendMessage(STOMP_MESSAGE);
    this.later(STOMP_DELAY, () => {
      const amount = randomInt(this.random, 0, MAX_HIT[this.mode].stomp);
      this.taken.avoidable += amount;
      this.taken.offPrayer += amount;
      damage(player, amount);
    });
  }

  /** Whether this attack is the summon: one due on a style's last attack waits for the next. */
  summonDue() {
    const last = this.attacks % ATTACKS_PER_STYLE === ATTACKS_PER_STYLE - 1;
    return this.attacks + 1 >= this.nextSummon && !last;
  }

  summon(player) {
    this.summonTornadoes(player);
    this.nextSummon = this.attacks + 1 + randomInt(this.random, ...SUMMON_EVERY);
  }

  /**
   * One more of a style's four attacks is done: it growls ahead of the fourth, and after the
   * fourth changes style. Returns whether the style changed.
   */
  countAttack() {
    this.attacks++;
    const done = this.attacks % ATTACKS_PER_STYLE;
    if (done === ATTACKS_PER_STYLE - 1) this.growlAt = this.ticks + GROWL_TICKS;
    if (done !== 0) return false;
    this.style = this.style === "ranged" ? "magic" : "ranged";
    this.switchAt = this.ticks + SWITCH_ANIMATION_TICKS;
    return true;
  }

  /** The cues of a style change: the growl naming the style to come, then the transition. */
  tickSwitch(player) {
    if (this.ticks === this.growlAt) sounds(player, [[SOUNDS.growl[this.style === "ranged" ? "magic" : "ranged"], 0]]);
    if (this.ticks !== this.switchAt) return;
    this.npc.performAnimation(new (Shared.core().Animation)(this.switchAnimation()));
    sounds(player, this.switchSounds());
  }

  switchAnimation() {
    return this.style === "magic" ? ANIMATION.TO_MAGIC : ANIMATION.TO_RANGED;
  }

  switchSounds() {
    return SOUNDS.transition;
  }

  /** Its tile nearest the player: its shots leave from there. */
  shotSource(player) {
    const corner = this.npc.getLocation(), at = player.getLocation();
    const clamp = (value, low) => Math.min(low + SIZE - 1, Math.max(low, value));
    return corner.transform(clamp(at.getX(), corner.getX()) - corner.getX(), clamp(at.getY(), corner.getY()) - corner.getY());
  }

  /** Tiles from that source to the player, which sets how long its shots fly. */
  shotDistance(player) {
    const from = this.shotSource(player), at = player.getLocation();
    return Math.max(Math.abs(at.getX() - from.getX()), Math.abs(at.getY() - from.getY()));
  }

  /**
   * Whether `style`'s protection prayer is up as this tick ends: what protects against an attack
   * made now (see the header). The fight acts before the players' turns (TaskManager runs first), so
   * it is read at the start of the next tick, before that tick's clicks, as core reads an NPC's
   * attack in the victim's turn (CombatFactory.addPendingHit). The fight's tick reads it first of
   * all (readShots), before anything of the fight's can turn prayers off (the Echo's orange
   * tornadoes); the queued read only covers a tick the fight doesn't run. A shot lands a tick on at
   * the earliest, after both, so `prayed` is set by then.
   */
  prayerAtFire(player, style) {
    let read = false;
    const shot = {
      prayed: false,
      read: () => {
        if (read) return;
        read = true;
        shot.prayed = protects(player, style);
      },
    };
    this.unread.push(shot);
    this.later(1, shot.read);
    return shot;
  }

  /** Reads the prayer of the shots fired last tick (prayerAtFire). */
  readShots() {
    const shots = this.unread;
    this.unread = [];
    for (const shot of shots) shot.read();
  }

  shoot(player, spotanim, start, end) {
    const { Projectile } = Shared.core();
    new Projectile(this.shotSource(player), player.getLocation(), player, spotanim, start, end, SHOT.startHeight, SHOT.endHeight, this.run.map)
      .withAngle(SHOT.angle).withProgress(0).sendProjectile();
  }

  /**
   * A Ranged or Magic shot, or the Magic run's prayer-disabling one: the hit lands with the shot,
   * and the disabling one then turns every prayer off.
   */
  standardAttack(player) {
    const { Animation, Graphic } = Shared.core();
    const style = this.style;
    const disable = style === "magic" && this.attacks % ATTACKS_PER_STYLE === this.disableAt;
    const kind = disable ? "disable" : style;
    const spotanims = SPOTANIM[this.mode];
    this.npc.performAnimation(new Animation(ANIMATION.ATTACK));
    const end = SHOT.landBase + SHOT.perTile * this.shotDistance(player);
    this.shoot(player, spotanims[kind], SHOT.start, end);
    sounds(player, SOUNDS[kind]);
    if (style === "magic") {
      player.performGraphic?.(Graphic.delayed(spotanims[disable ? "disableImpact" : "magicImpact"], end, IMPACT_HEIGHT));
      sounds(player, [[disable ? SOUNDS.disableImpact : SOUNDS.magicImpact, end]]);
    }
    const tier = armourTier(player, this.mode);
    const shot = this.prayerAtFire(player, style);
    this.later(Math.floor(end / CYCLES_PER_TICK), () => {
      const prayed = shot.prayed;
      const amount = randomInt(this.random, 0, this.attackCap(prayed, tier));
      if (!prayed) this.taken.offPrayer += amount;
      damage(player, amount);
      if (disable) {
        this.turnOffPrayers(player);
        player.sendMessage(DISABLED_MESSAGE);
      }
    });
  }

  turnOffPrayers(player) {
    Shared.core().PrayerHandler.deactivatePrayers(player);
  }

  attackCap(prayed, tier) {
    return MAX_HIT[this.mode][prayed ? "prayed" : "unprayed"][tier];
  }

  // -------------------------------------------------------------- tornadoes

  tornadoId() {
    return this.ids.tornado;
  }

  /** The summon: the tornadoes appear 3 ticks after it, as many as its hitpoints called for. */
  summonTornadoes(player) {
    this.npc.performAnimation(new (Shared.core().Animation)(ANIMATION.TORNADO));
    sounds(player, SOUNDS.summon);
    const count = TORNADOES[this.mode][this.phase()];
    this.later(TORNADO_DELAY, () => {
      for (let i = 0; i < count; i++) {
        let tile;
        do {
          tile = this.arenaTile(randomInt(this.random, 0, ARENA.size - 1), randomInt(this.random, 0, ARENA.size - 1));
        } while (tile.equals(player.getLocation()));
        const npc = this.spawnTornado(this.tornadoId(), tile);
        if (npc) this.tornadoes.push({ npc, left: TORNADO_TICKS });
      }
    });
  }

  spawnTornado(id, tile) {
    const npc = Shared.api().spawnNpc({ id, x: tile.getX(), y: tile.getY(), z: tile.getZ(), wanderRadius: 0 });
    if (!npc) return null;
    npc.__skipDefaultRespawn = true;
    npc.__gauntletRun = this.run;
    npc.__gauntletScripted = true;
    npc.setFlag("combat:no-retaliate");
    npc.setFlag("movement:ignore-clipping");
    this.run.map.add(npc);
    return npc;
  }

  tickTornadoes(player) {
    const { Graphic, Sounds } = Shared.core();
    const [min, max] = TORNADO_DAMAGE[this.mode][armourTier(player, this.mode)];
    for (const tornado of [...this.tornadoes]) {
      if (--tornado.left < 0) {
        this.tornadoes.splice(this.tornadoes.indexOf(tornado), 1);
        this.run.map.detach(tornado.npc);
        Shared.api().removeNpc(tornado.npc);
        continue;
      }
      const here = player.getLocation();
      if (tornado.npc.getLocation().equals(here)) {
        const amount = randomInt(this.random, min, max);
        this.taken.avoidable += amount;
        damage(player, amount);
        player.performGraphic(new Graphic(SPOTANIM[this.mode].tornadoHit));
        Sounds.playAreaSound({ soundId: AREA_SOUND.tornadoHit, x: here.getX(), y: here.getY(), level: here.getZ(), radius: AREA_SOUND.radius, source: player });
      }
      // Toward where the player ended the last tick: so one that just hurt them holds its tile.
      walkToward(tornado.npc, here);
    }
  }

  // -------------------------------------------------------------- floor

  /** The next pattern, from the set its hitpoints call for now. */
  startPattern() {
    const patterns = PATTERNS[this.phase()];
    const tiles = patterns[Math.floor(this.random() * patterns.length)];
    this.pattern = { state: "blue", since: this.ticks, first: !this.patterned };
    this.patterned = true;
    for (const [x, y] of tiles) {
      this.floor.set(`${x},${y}`, { x, y, state: "blue" });
      this.setFloor(x, y, 1);
    }
    this.floorSound();
  }

  /**
   * The floor's cycle: blue, orange for twice as long, then the next pattern at once. Each length
   * is read from its hitpoints as the tick comes, so a pattern speeds up part-way as it loses a third.
   * An orange tile hurts a player who ended the last tick on it, so the check comes before this
   * tick's tiles change, as recorded for the Echo's floor (docs/echo-corrupted-hunllef.md).
   */
  tickFloor(player) {
    const here = player.getLocation();
    for (const tile of this.floor.values()) {
      if (tile.state !== "orange" || !this.arenaTile(tile.x, tile.y).equals(here)) continue;
      const amount = randomInt(this.random, ...FLOOR_DAMAGE);
      this.taken.avoidable += amount;
      damage(player, amount);
      break;
    }
    const pattern = this.pattern;
    if (!pattern) {
      if (this.ticks >= this.nextPattern) this.startPattern();
    } else {
      const warn = WARN_TICKS[this.mode][this.phase()];
      const lit = this.ticks - pattern.since;
      if (pattern.state === "blue" && lit >= warn + (pattern.first ? FIRST_WARN_EXTRA : 0)) {
        pattern.state = "orange";
        pattern.since = this.ticks;
        for (const tile of this.floor.values()) {
          tile.state = "orange";
          this.setFloor(tile.x, tile.y, 2);
        }
        this.floorSound();
      } else if (pattern.state === "orange" && lit >= warn * ORANGE_FACTOR) {
        for (const tile of this.floor.values()) this.setFloor(tile.x, tile.y, 0);
        this.floor.clear();
        this.startPattern();
      }
    }
  }

  floorSound() {
    const at = this.run.map.roomTile(this.room(), FLOOR_SOUND_TILE.x, FLOOR_SOUND_TILE.y);
    Shared.core().Sounds.playAreaSound({ soundId: AREA_SOUND.floor, x: at.getX(), y: at.getY(), level: at.getZ(), radius: AREA_SOUND.radius, source: this.run.player });
  }

  /** Floor tile look: 0 plain, 1 blue (crimson), 2 orange - the floor loc and the next two ids. */
  setFloor(x, y, look) {
    const map = this.run.map;
    const tile = this.arenaTile(x, y);
    const current = map.getObjects().find((object) => object.getType() === 22 && object.getLocation().equals(tile))
      ?? map.getTemplateObject(tile, 22);
    if (!current) return;
    const id = this.ids.floor + look;
    if (current.getId() !== id) Resources.replaceObject(map, current, id);
  }

  // -------------------------------------------------------------- the player's hits

  /** Whether its prayer is up against this hit. */
  prays(hit) {
    return styleOf(hit.getCombatType?.()) === this.protecting;
  }

  /**
   * Hits it protects against do nothing, unless the hit bypasses protection prayers (prayer
   * penetration); every 6th other hit changes what it protects against.
   */
  onHit(hit) {
    const style = styleOf(hit.getCombatType?.());
    if (style === this.protecting) {
      this.wrongStyleHits++;
      // Ours: a penetrating hit on its prayer (a league's share of one too) still counts as a wrong-style hit and does not
      // switch its prayer. The share itself is live's: 90% makes a 32 a 28 (rsprox 237/1158).
      if (hit.bypassesProtectionPrayer?.() || PrayerPenetration.cut(Shared.api(), this.npc, hit)) return;
      for (const part of hit.getHits()) part.setDamage(0);
      hit.updateTotalDamage();
      return;
    }
    this.offPrayerHits++;
    if (this.offPrayerHits >= OFF_PRAYER_HITS_PER_SWITCH) {
      this.offPrayerHits = 0;
      this.protecting = style;
      this.npc.setNpcTransformationId(this.ids[style]);
      this.npc.setHeadIcon(HEAD_ICON[style]);
    }
  }
}

/**
 * One tile toward a tile, ignoring collision (tornadoes cross the arena freely). Live moves its
 * tornadoes by in-view teleports, never walks: rsprox 3276 and 3285, 566 of 566 tornado moves;
 * 1158, 7963 of 7963 of the Echo's chasing ones (only its orange loop walks).
 */
function walkToward(npc, target) {
  const from = npc.getLocation();
  const dx = Math.sign(target.getX() - from.getX());
  const dy = Math.sign(target.getY() - from.getY());
  if (dx === 0 && dy === 0) return;
  npc.getMovementQueue().reset();
  npc.teleportInView(from.transform(dx, dy));
}

module.exports = {
  HunllefFight, IDS, HEAD_ICON, MAX_HIT, TORNADO_DAMAGE, TORNADOES, PATTERNS, armourTier, HITPOINTS,
  ANIMATION, SPOTANIM, SOUNDS, AREA_SOUND, SHOT, ARENA, SIZE, FLOOR_DAMAGE, WARN_TICKS, DISABLE_RUN_CHANCE,
  ATTACKS_PER_STYLE, FIRST_SUMMON, SUMMON_EVERY, TORNADO_DELAY, TORNADO_TICKS,
  square, rectangle, randomInt, protects, damage, styleOf, walkToward, sounds,
};
