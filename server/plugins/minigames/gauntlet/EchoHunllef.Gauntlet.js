"use strict";

/**
 * The Corrupted Hunllef (Echo), the Leagues VI Echo of the Corrupted Gauntlet (Wiki: Corrupted
 * Hunllef (Echo)), as live plays it. It is the normal Corrupted Hunllef (HunllefFight) with these
 * differences:
 *
 * - It is dressed as its Echo (EchoBosses: 1,100 hitpoints) and acts from the moment the player
 *   enters: 5 ticks in it prays against all three styles at once and the first orange tornado
 *   appears; the fight itself begins at the barrier, its first attack 3 ticks after.
 * - An attack every 4 ticks, Ranged first, 4 to a style. The switch shows its transition animation
 *   2 ticks after the 4th attack, and the next attack comes 5 ticks after it.
 * - Ranged and Magic attacks are two projectiles, from its tile nearest the player, and two hits,
 *   each up to 35 in perfected armour, or 7 against the right prayer, which a hit lands through
 *   only about as often as two accuracy rolls both succeed. The 4th Ranged attack is, about two
 *   times in three, the prayer inversion instead: with a protection prayer on it hits up to 35,
 *   drains as much prayer as it hit for and turns every prayer off; without one it does nothing. The
 *   prayer-disabling Magic attack (a single hit) is usually the first of a Magic run that follows a
 *   plain Ranged run, never after the inversion, and now and then later in a run.
 * - Against its triple prayer every hit does nothing, unless it ignores protection prayers. The
 *   perfected crystal dagger's special (Crystalline Severance) takes the prayer down with a
 *   lightning strike, and every hit lands until the player's next attack starts: it prays against
 *   that attack's style, and from there switches prayer every 6th off-prayer hit as normal. Once
 *   the player's hits take it to 75%, 50% and 25% of its hitpoints, at their next attack another
 *   orange tornado appears a tick later and it prays all three again, up or down (its next
 *   attack 6 ticks later); other damage (a thrall's) doesn't count until the
 *   player hits again.
 * - Orange tornadoes never leave: one walks a fixed 88-tile loop round the arena's edge and both
 *   diagonals, and each new one joins it a quarter or half of the loop away, so four end up
 *   evenly spaced. One on the player's tile hurts as a normal tornado does and disables prayer.
 * - Its summoned tornadoes are its own Echo ones: 2 / 3 / 4 by its hitpoints' thirds, 3 ticks
 *   after the summon, chasing the player for 20 ticks; one hurts as a normal Gauntlet tornado does.
 *   A summon comes 6-11 attacks in, then 9-14 attacks after the last, never as a style's last
 *   attack (that one passes to the next).
 * - The floor starts 7 ticks into the fight, each pattern as the last one clears: crimson for 7
 *   (the first 8) then orange for 10 (the first 14) above two thirds of its hitpoints; 5 then 10
 *   above a third; 3 then 6 below. The patterns are live's (PATTERNS below). Orange hurts by armour
 *   tier as the Corrupted Hunllef's tornadoes do (7-15 in perfected armour).
 * - Tornadoes and orange tiles hurt a player who ended the last tick on them, on the next tick.
 *
 * Graphics are the Leagues VI (`leagues_6_`) versions where live's Leagues VI plays them; the
 * prayer-disabling shot and the orange tornado's hit keep the normal Corrupted ones, as it does.
 *
 * Where the Wiki gives no value the Echo's recordings do: the perfected-armour caps, the two-roll
 * reading of the prayed hit rate, the inversion's 19 at least, the timings, patterns and tornado loop.
 *
 * Ours: hits roll the engine's accuracy against the Echo's levels and bonuses; the caps for basic
 * and attuned armour; the homing tornado and floor damage below perfected armour follow the normal
 * tables; the homing tornadoes and floor patterns pick their tiles at random.
 */

const Shared = require("./Shared.Gauntlet");
const GauntletMap = require("./Map.Gauntlet");
const Resources = require("./Resources.Gauntlet");
const Hunllef = require("./Hunllef.Gauntlet");
const { HunllefFight, square, rectangle, randomInt, protects, damage, styleOf, walkToward } = Hunllef;

const BOSS = "corrupted-hunllef";
/** Live's names, resolved against the cache once. */
const NAMES = {
  npcs: { tornado: "crystal_hunllef_crystals_echo_crystals", orange: "crystal_hunllef_crystals", death: "crystal_hunllef_death_hm" },
  seqs: {
    spawn: "hunllef_spawn", attack: "hunllef_attack_ranged", summon: "hunllef_attack_special",
    toMagic: "hunllef_attack_transition_magic_lowprio", toRanged: "hunllef_attack_transition_ranged_lowprio",
    dying: "hunllef_death_part_a", dead: "hunllef_death_part_b",
  },
  spotanims: {
    ranged: "leagues_6_crystal_hunleff_range_travel", magic: "leagues_6_crystal_hunleff_magic_travel",
    magicImpact: "leagues_6_crystal_hunleff_magic_impact", inversion: "leagues_6_hunleff_antiprayer_travel",
    inversionImpact: "leagues_6_hunleff_antiprayer_impact", disable: "crystal_hunllef_prayer_travel_hm",
    orangeHit: "crystal_hunllef_crystals_hit", tornadoHit: "leagues_6_crystal_hunleff_crystals_hit",
    severance: "fx_khopesh_lightning_special",
  },
};
let resolved = null;
function ids() {
  if (resolved) return resolved;
  const { CacheDefinitions } = Shared.core();
  const lookup = { npcs: "getNpcId", seqs: "getSeqId", spotanims: "getSpotanimId" };
  const out = {};
  for (const [kind, names] of Object.entries(NAMES)) {
    out[kind] = {};
    for (const [key, name] of Object.entries(names)) {
      const id = CacheDefinitions[lookup[kind]](name);
      if (!Number.isInteger(id)) throw new Error(`Echo Hunllef: no ${name} in the cache`);
      out[kind][key] = id;
    }
  }
  resolved = out;
  return out;
}

/** Its overhead against all three styles (headicons_prayer). */
const HEAD_ICON_ALL = 9;
const NO_HEAD_ICON = -1;
const TRIPLE_PRAYER_TICK = 5;
const FIRST_ATTACK_TICKS = 3;
const ATTACK_SPEED = 4;
const ATTACKS_PER_STYLE = 4;
const SWITCH_ANIMATION_TICKS = 2;
const SWITCH_ATTACK_TICKS = 5;
const REPRAY_ATTACK_TICKS = 6;
const THRESHOLDS = [0.75, 0.5, 0.25];
/** Recorded in Leagues VI: 178 of 269 four-attack Ranged runs (237/01158); the Wiki says ~50%. */
const INVERSION_CHANCE = 0.66;
/** The prayer-disabling attack as a Magic run's first attack after a plain Ranged run, and later in a run. */
const DISABLE_FIRST_CHANCE = 0.77;
const DISABLE_LATER_CHANCE = 0.12;
const INVERSION_DAMAGE = [19, 35];
const HOMING_COUNT = [2, 3, 4];
const HOMING_DELAY = 3;
const HOMING_TICKS = 20;
const FIRST_SUMMON = [6, 11];
const SUMMON_EVERY = [9, 14];
const FIRST_PATTERN_TICKS = 7;
/** Crimson then orange ticks by hitpoint third; the fight's first pattern is longer. */
const WARN_TICKS = [7, 5, 3];
const ORANGE_TICKS = [10, 10, 6];
const FIRST_WARN_TICKS = 8;
const FIRST_ORANGE_TICKS = 14;
/**
 * Each hit's cap by armour tier (none / basic / attuned / perfected): the Wiki's 85 unarmoured and
 * unprayed; 7 against the right prayer and 35 without in perfected armour (recorded); the tiers
 * between are ours.
 */
const MAX_HIT = {
  prayed: { ranged: [14, 11, 8, 7], magic: [14, 11, 8, 7] },
  unprayed: [85, 68, 56, 35],
};
/** Its projectiles: launch and landing cycles (the second 5 later; 5 more a tile from its nearest tile), heights, slope. */
const SHOT = { starts: [19, 29], landBase: 49, secondLater: 5, perTile: 5, startHeight: 53, endHeight: 31, angle: 18 };
const INVERSION_LANDS = 92;
const CYCLES_PER_TICK = 30;
const SOUNDS = {
  ranged: [[4161, 2], [4030, 6], [4161, 10]],
  magic: [[4154, 2], [222, 6], [4154, 10]],
  magicImpact: 223,
  disable: [[4154, 2], [134, 6]],
  inversion: [[4161, 2], [134, 6]],
  prayerImpact: 135,
};
const DISABLED_MESSAGE = "<col=ef1020>Your prayers have been disabled!</col>";
const INVERSION_MESSAGE = "<col=ef1020>Your sacred connection is painfully severed!</col>";

/**
 * The orange tornadoes' loop, as arena offsets: up the west edge, the diagonal to the south-east
 * corner, along the south edge, the diagonal to the north-east, down the east edge, the diagonal
 * to the north-west, along the north edge and the diagonal back to the south-west.
 */
const LOOP = (() => {
  const legs = [[[0, 0], [0, 1]], [[0, 11], [1, -1]], [[11, 0], [-1, 0]], [[0, 0], [1, 1]],
    [[11, 11], [0, -1]], [[11, 0], [-1, 1]], [[0, 11], [1, 0]], [[11, 11], [-1, -1]]];
  const tiles = [];
  for (const [[x, y], [dx, dy]] of legs) for (let i = 0; i < 11; i++) tiles.push([x + dx * i, y + dy * i]);
  return tiles;
})();
const FIRST_ORANGE_STEP = 1;
/** Where each later orange tornado joins, in loop steps ahead of the first. */
const ORANGE_SPACING = [44, 66, 22];

/** Live's floor patterns by hitpoint third, as arena offsets. */
const PATTERNS = [
  [square(6, 2, 2), square(6, 4, 4), square(6, 0, 6), square(6, 6, 6), square(6, 0, 0), square(6, 6, 0), square(6, 4, 2), square(6, 2, 4)],
  [square(6, 2, 2), square(6, 2, 4), square(6, 4, 2), square(6, 4, 4),
    rectangle(12, 4, 0, 8), rectangle(4, 12, 8, 0), rectangle(12, 4, 0, 0), rectangle(4, 12, 0, 0),
    [...rectangle(3, 12, 0, 0), ...rectangle(3, 12, 9, 0)], [...rectangle(12, 3, 0, 0), ...rectangle(12, 3, 0, 9)]],
  [[...square(4, 0, 0), ...square(4, 8, 0), ...square(4, 0, 8), ...square(4, 8, 8)],
    [...square(4, 1, 1), ...square(4, 7, 1), ...square(4, 1, 7), ...square(4, 7, 7)],
    [...square(3, 0, 0), ...square(3, 9, 0), ...square(3, 0, 9), ...square(3, 9, 9), ...square(4, 4, 4)],
    [...rectangle(12, 2, 0, 0), ...rectangle(12, 2, 0, 10), ...rectangle(2, 8, 0, 2), ...rectangle(2, 8, 10, 2)],
    square(6, 3, 3)],
];

let rangedMethod = null;
let magicMethod = null;
/** The engine's ranged and magic hit styles, for its accuracy rolls (they are not combat-engine attacks). */
function methodFor(style) {
  const { CombatMethod, CombatType } = Shared.core();
  const make = (type) => new (class extends CombatMethod { type() { return type; } hits() { return []; } })();
  if (style === "magic") return (magicMethod ??= make(CombatType.MAGIC));
  return (rangedMethod ??= make(CombatType.RANGED));
}

function sounds(player, list) {
  const sender = player.getPacketSender?.();
  for (const [id, delay] of list) sender?.sendSoundEffect?.(id, 1, delay);
}

class EchoHunllefFight extends HunllefFight {
  constructor(run) {
    super(run);
    this.triple = false;
    this.fighting = false;
    this.dead = false;
    this.thresholds = 0;
    this.pendingReprayers = 0;
    this.orange = [];
    this.pendingOranges = [];
    this.nextSummon = randomInt(this.random, ...FIRST_SUMMON);
    this.firstPattern = true;
    this.patternEnds = 0;
    this.npc?.performAnimation(new (Shared.core().Animation)(ids().seqs.spawn));
    // It acts from the player's arrival: its prayer, the orange tornadoes, its death.
    this.task = Shared.repeat(this, 1, () => this.tick());
  }

  spawn() {
    const npc = super.spawn();
    if (!npc) return null;
    // Its three style forms share one model, so the Echo appearance holds through every change.
    // The Echo's time starts here, with the run's own (live shows one time for both).
    const configure = { player: this.run.player, boss: BOSS, role: "boss", npc, token: this.run.echo.token, configured: false, timeFromNow: true };
    Shared.api().emitCustomEvent("echo-boss:configure", configure);
    if (!configure.configured) throw new Error("Echo Hunllef could not be configured");
    return npc;
  }

  /** Through the barrier: it starts attacking and the floor starts. */
  start() {
    if (this.fighting || !this.npc || this.dead) return;
    this.fighting = true;
    this.nextAttack = this.ticks + FIRST_ATTACK_TICKS;
    this.nextPattern = this.ticks + FIRST_PATTERN_TICKS;
    this.npc.getMovementQueue().setBlockMovement(false);
    this.npc.setMobileInteraction?.(this.run.player);
  }

  stop() {
    super.stop();
    for (const tornado of this.orange) Shared.api().removeNpc(tornado.npc);
    this.orange = [];
  }

  tick() {
    const player = this.run.player;
    // The orange tornadoes walk on while the kill fades out; leaving takes them away.
    if (!this.npc || (this.run.stage === "ended" && !this.run.finishLeave)) {
      this.stop();
      return false;
    }
    this.ticks++;
    // The orange tornadoes step first; one added this tick starts walking the next.
    this.tickOrange(player);
    if (this.ticks === TRIPLE_PRAYER_TICK) {
      this.prayAll();
      this.addOrange();
    }
    if (this.pendingOranges.length && this.pendingOranges[0] <= this.ticks) {
      this.pendingOranges.shift();
      this.addOrange();
    }
    if (this.dead || !this.fighting || player.getHitpoints?.() <= 0) return true;
    if (this.npc.getHitpoints() <= 0) {
      this.die();
      return true;
    }
    if (this.npc.getInteractingMobile?.() !== player) this.npc.setMobileInteraction?.(player);
    this.approach(player);
    this.tickTornadoes(player);
    this.tickFloor(player);
    if (this.ticks >= this.nextPattern) this.startPattern();
    if (this.ticks === this.switchAt) this.npc.performAnimation(new (Shared.core().Animation)(this.style === "magic" ? ids().seqs.toMagic : ids().seqs.toRanged));
    if (this.ticks >= this.nextAttack) this.attack(player);
    return true;
  }

  // -------------------------------------------------------------- its prayer

  /** Prays against all three styles. */
  prayAll() {
    this.triple = true;
    this.npc.setHeadIcon(HEAD_ICON_ALL);
  }

  /** Crystalline Severance: the lightning takes its prayer down. */
  sever() {
    if (this.dead) return;
    this.triple = false;
    this.protecting = null;
    this.offPrayerHits = 0;
    this.npc.setHeadIcon(NO_HEAD_ICON);
    this.npc.performGraphic?.(new (Shared.core().Graphic)(ids().spotanims.severance));
  }

  /**
   * A hit of the player's that takes it to or below 75%, 50% or 25% sets that threshold pending;
   * other damage (a thrall's) takes it there without, and the player's next hit then counts.
   */
  noteThresholds(hit) {
    const attacker = hit.getAttacker?.();
    if (attacker && attacker !== this.run.player) return;
    const max = this.npc.getMaxHitpoints?.() ?? 1;
    const after = this.npc.getHitpoints() - (hit.getTotalDamage?.() ?? 0);
    while (this.thresholds < THRESHOLDS.length && after <= max * THRESHOLDS[this.thresholds]) {
      this.thresholds++;
      this.pendingReprayers++;
    }
  }

  /**
   * At the player's next attack after a threshold: another orange tornado a tick after for each
   * threshold, and the prayer again with `hunllef_spawn` and its next attack 6 ticks later, whether
   * or not its triple prayer was down (Wiki: "if this prayer has been disabled"; recorded: every
   * threshold in 237/01158, 333 of 333, with the prayer up).
   */
  reprays() {
    const crossed = this.pendingReprayers;
    this.pendingReprayers = 0;
    for (let i = 1; i <= crossed; i++) this.pendingOranges.push(this.ticks + i);
    this.prayAll();
    this.npc.performAnimation(new (Shared.core().Animation)(ids().seqs.spawn));
    this.nextAttack = this.ticks + REPRAY_ATTACK_TICKS;
  }

  onHit(hit) {
    if (this.triple) {
      // Prayer penetration goes through all three prayers; nothing else does.
      if (!hit.bypassesProtectionPrayer?.()) {
        for (const part of hit.getHits()) part.setDamage(0);
        hit.updateTotalDamage();
      }
    } else if (this.protecting !== null) {
      // With its prayer down every hit lands, the special's own two included.
      super.onHit(hit);
    }
    this.noteThresholds(hit);
  }

  /**
   * The player's attack as it starts: a pending threshold re-prays now; after the special the
   * Hunllef prays against this attack's style.
   */
  playerAttacks(combatType) {
    if (this.dead) return;
    if (this.pendingReprayers > 0) {
      this.reprays();
      return;
    }
    if (this.triple || this.protecting !== null) return;
    const style = styleOf(combatType);
    this.protecting = style;
    this.npc.setNpcTransformationId(this.ids[style]);
    this.npc.setHeadIcon(Hunllef.HEAD_ICON[style]);
  }

  // -------------------------------------------------------------- attacks

  attack(player) {
    this.nextAttack = this.ticks + ATTACK_SPEED;
    if (this.underneath(player)) {
      super.attack(player);
      this.nextAttack = this.ticks + ATTACK_SPEED;
      return;
    }
    const position = this.attacks % ATTACKS_PER_STYLE;
    const last = position === ATTACKS_PER_STYLE - 1;
    if (this.attacks + 1 >= this.nextSummon && !last) {
      this.summonTornadoes(player);
      this.nextSummon = this.attacks + 1 + randomInt(this.random, ...SUMMON_EVERY);
    } else if (this.style === "ranged" && last && this.random() < INVERSION_CHANCE) {
      this.inversion(player);
      this.inverted = true;
    } else if (this.style === "magic" && this.random() < this.disableChance(position)) {
      this.disablingAttack(player);
    } else {
      this.standardAttack(player);
    }
    this.attacks++;
    if (this.attacks % ATTACKS_PER_STYLE === 0) {
      // A Magic run remembers whether the Ranged run before it ended in the inversion.
      if (this.style === "ranged") this.lastRunInverted = this.inverted === true;
      this.inverted = false;
      this.style = this.style === "ranged" ? "magic" : "ranged";
      this.switchAt = this.ticks + SWITCH_ANIMATION_TICKS;
      this.nextAttack = this.ticks + SWITCH_ATTACK_TICKS;
    }
  }

  /**
   * The prayer-disabling attack's chance: the first Magic attack is it most of the time after a
   * Ranged run that ended in a plain shot, never after one that ended in the inversion.
   */
  disableChance(position) {
    if (position !== 0) return DISABLE_LATER_CHANCE;
    return this.lastRunInverted ? 0 : DISABLE_FIRST_CHANCE;
  }

  /** Its tile nearest the player: its shots leave from there. */
  shotSource(player) {
    const corner = this.npc.getLocation(), at = player.getLocation();
    const clamp = (value, low) => Math.min(low + Hunllef.SIZE - 1, Math.max(low, value));
    return corner.transform(clamp(at.getX(), corner.getX()) - corner.getX(), clamp(at.getY(), corner.getY()) - corner.getY());
  }

  /** Tiles from that source to the player, which sets how long its shots fly. */
  shotDistance(player) {
    const from = this.shotSource(player), at = player.getLocation();
    return Math.max(Math.abs(at.getX() - from.getX()), Math.abs(at.getY() - from.getY()));
  }

  shoot(player, spotanim, start, end) {
    const { Projectile } = Shared.core();
    const from = this.shotSource(player);
    new Projectile(from, player.getLocation(), player, spotanim, start, end, SHOT.startHeight, SHOT.endHeight, this.run.map)
      .withAngle(SHOT.angle).withProgress(0).sendProjectile();
  }

  /** Two shots, two hits on the tick the first lands. */
  standardAttack(player) {
    const { Animation, Graphic } = Shared.core();
    const style = this.style;
    this.npc.performAnimation(new Animation(ids().seqs.attack));
    const tiles = this.shotDistance(player);
    const ends = SHOT.starts.map((start, i) => SHOT.landBase + SHOT.secondLater * i + SHOT.perTile * tiles);
    SHOT.starts.forEach((start, i) => this.shoot(player, ids().spotanims[style], start, ends[i]));
    sounds(player, SOUNDS[style]);
    if (style === "magic") {
      for (const end of ends) {
        player.performGraphic?.(new Graphic(ids().spotanims.magicImpact, end));
        sounds(player, [[SOUNDS.magicImpact, end]]);
      }
    }
    const tier = Hunllef.armourTier(player, this.mode);
    this.later(Math.floor(ends[0] / CYCLES_PER_TICK), () => {
      const prayed = protects(player, style);
      for (let i = 0; i < 2; i++) this.hitPlayer(player, style, prayed, tier);
    });
  }

  /** The prayer-disabling magic attack: one shot, one hit, and every prayer off. */
  disablingAttack(player) {
    const { Animation } = Shared.core();
    this.npc.performAnimation(new Animation(ids().seqs.attack));
    const end = SHOT.landBase + SHOT.perTile * this.shotDistance(player);
    this.shoot(player, ids().spotanims.disable, SHOT.starts[0], end);
    sounds(player, [...SOUNDS.disable, [SOUNDS.prayerImpact, end]]);
    const tier = Hunllef.armourTier(player, this.mode);
    this.later(Math.floor(end / CYCLES_PER_TICK), () => {
      this.hitPlayer(player, "magic", protects(player, "magic"), tier);
      this.turnOffPrayers(player);
      player.sendMessage(DISABLED_MESSAGE);
    });
  }

  /** The prayer inversion: it only hurts a player praying, and then turns their prayers off. */
  inversion(player) {
    const { Animation, Graphic, Skill } = Shared.core();
    this.npc.performAnimation(new Animation(ids().seqs.attack));
    this.shoot(player, ids().spotanims.inversion, SHOT.starts[0], INVERSION_LANDS);
    sounds(player, [...SOUNDS.inversion, [SOUNDS.prayerImpact, INVERSION_LANDS]]);
    if (this.praying(player)) player.performGraphic?.(new Graphic(ids().spotanims.inversionImpact, INVERSION_LANDS));
    this.later(Math.floor(INVERSION_LANDS / CYCLES_PER_TICK), () => {
      if (!this.praying(player) || !this.accurate(player, "ranged")) {
        damage(player, 0);
        return;
      }
      const amount = randomInt(this.random, ...INVERSION_DAMAGE);
      this.taken.offPrayer += amount;
      damage(player, amount);
      this.turnOffPrayers(player);
      // The Prayer drained equals the damage (recorded: 109 of 113; the Wiki says 25-30).
      player.getSkillManager?.()?.decreaseCurrentLevel?.(Skill.PRAYER, amount, 0);
      player.sendMessage(INVERSION_MESSAGE);
    });
  }

  turnOffPrayers(player) {
    Shared.core().PrayerHandler.deactivatePrayers(player);
  }

  praying(player) {
    const { PrayerHandler } = Shared.core();
    return PrayerHandler.PROTECTION_PRAYERS.some((prayer) => PrayerHandler.isActivated(player, prayer));
  }

  /**
   * One hit of an attack: the engine's accuracy roll, then up to the cap. Against the right
   * prayer it has to land two rolls.
   */
  hitPlayer(player, style, prayed, tier) {
    const lands = this.accurate(player, style) && (!prayed || this.accurate(player, style));
    const amount = lands ? randomInt(this.random, 0, this.attackCap(prayed, tier, style)) : 0;
    if (!prayed) this.taken.offPrayer += amount;
    damage(player, amount);
  }

  attackCap(prayed, tier, style = this.style) {
    return prayed ? MAX_HIT.prayed[style === "magic" ? "magic" : "ranged"][tier] : MAX_HIT.unprayed[tier];
  }

  accurate(player, style) {
    const { PendingHit } = Shared.core();
    return new PendingHit(this.npc, player, methodFor(style), { delay: 0 }).isAccurate();
  }

  later(ticks, action) {
    Shared.later(this, Math.max(1, ticks), () => {
      if (this.run.stage !== "boss" || this.dead) return;
      action();
    });
  }

  // -------------------------------------------------------------- tornadoes

  summonTornadoes(player) {
    const { Animation } = Shared.core();
    this.npc.performAnimation(new Animation(ids().seqs.summon));
    const count = HOMING_COUNT[this.phase()];
    this.later(HOMING_DELAY, () => {
      for (let i = 0; i < count; i++) {
        let tile;
        do {
          tile = this.arenaTile(randomInt(this.random, 0, Hunllef.ARENA.size - 1), randomInt(this.random, 0, Hunllef.ARENA.size - 1));
        } while (tile.equals(player.getLocation()));
        const npc = this.spawnTornado(ids().npcs.tornado, tile);
        if (npc) this.tornadoes.push({ npc, left: HOMING_TICKS });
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

  /**
   * Its own tornadoes chase the player. One on the player's tile as the last tick ended (both
   * positions as this tick begins) hurts them now, as a normal Gauntlet tornado does.
   */
  tickTornadoes(player) {
    const { Graphic } = Shared.core();
    for (const tornado of [...this.tornadoes]) {
      if (--tornado.left < 0) {
        this.tornadoes.splice(this.tornadoes.indexOf(tornado), 1);
        this.run.map.detach(tornado.npc);
        Shared.api().removeNpc(tornado.npc);
        continue;
      }
      if (tornado.npc.getLocation().equals(player.getLocation())) {
        const [min, max] = Hunllef.TORNADO_DAMAGE.regular[Hunllef.armourTier(player, this.mode)];
        const amount = randomInt(this.random, min, max);
        this.taken.avoidable += amount;
        damage(player, amount);
        player.performGraphic(new Graphic(ids().spotanims.tornadoHit));
      }
      walkToward(tornado.npc, player.getLocation());
    }
  }

  /** The first orange tornado starts on the loop; each later one joins it at its spacing. */
  addOrange() {
    const count = this.orange.length;
    if (count > ORANGE_SPACING.length) return;
    const step = count === 0 ? FIRST_ORANGE_STEP : (this.orange[0].step + ORANGE_SPACING[count - 1]) % LOOP.length;
    const [x, y] = LOOP[step];
    const npc = this.spawnTornado(ids().npcs.orange, this.arenaTile(x, y));
    if (npc) this.orange.push({ npc, step });
  }

  /**
   * One step along the loop each tick. One on the player's tile as the last tick ended (both
   * positions as this tick begins) hurts as a normal Corrupted tornado does and turns prayers off.
   */
  tickOrange(player) {
    const { Graphic } = Shared.core();
    for (const tornado of this.orange) {
      if (!this.dead && player.getHitpoints?.() > 0 && tornado.npc.getLocation().equals(player.getLocation())) {
        const [min, max] = Hunllef.TORNADO_DAMAGE.corrupted[Hunllef.armourTier(player, this.mode)];
        const amount = randomInt(this.random, min, max);
        this.taken.avoidable += amount;
        damage(player, amount);
        player.performGraphic(new Graphic(ids().spotanims.orangeHit));
        this.turnOffPrayers(player);
      }
      tornado.step = (tornado.step + 1) % LOOP.length;
      const movement = tornado.npc.getMovementQueue();
      movement.setBlockMovement?.(false);
      movement.reset();
      movement.addSteps(this.arenaTile(...LOOP[tornado.step]));
    }
  }

  // -------------------------------------------------------------- floor

  /**
   * An orange tile hurts a player who ended the last tick on it, the tick after: the check comes
   * before this tick's tiles change, so a tile turning orange under them hurts them next tick.
   */
  tickFloor(player) {
    const here = player.getLocation();
    for (const tile of this.floor.values()) {
      if (tile.state !== "orange" || !this.arenaTile(tile.x, tile.y).equals(here)) continue;
      const [min, max] = Hunllef.TORNADO_DAMAGE.corrupted[Hunllef.armourTier(player, this.mode)];
      const amount = randomInt(this.random, min, max);
      this.taken.avoidable += amount;
      damage(player, amount);
      break;
    }
    for (const [key, tile] of [...this.floor]) {
      if (this.ticks >= tile.clearAt) {
        this.floor.delete(key);
        this.setFloor(tile.x, tile.y, 0);
        continue;
      }
      if (tile.state === "blue" && this.ticks >= tile.orangeAt) {
        tile.state = "orange";
        this.setFloor(tile.x, tile.y, 2);
      }
    }
  }

  /** The next pattern, as the last one clears: crimson, then orange, by its hitpoints' third. */
  startPattern() {
    const phase = this.phase();
    const patterns = PATTERNS[phase];
    const pattern = patterns[Math.floor(this.random() * patterns.length)];
    const warn = this.firstPattern ? FIRST_WARN_TICKS : WARN_TICKS[phase];
    const orange = this.firstPattern ? FIRST_ORANGE_TICKS : ORANGE_TICKS[phase];
    this.firstPattern = false;
    const orangeAt = this.ticks + warn;
    this.nextPattern = orangeAt + orange;
    for (const [x, y] of pattern) {
      const key = `${x},${y}`;
      if (this.floor.has(key)) continue;
      this.floor.set(key, { x, y, orangeAt, clearAt: this.nextPattern, state: "blue" });
      this.setFloor(x, y, 1);
    }
  }

  // -------------------------------------------------------------- death

  /** Its death: the first part on the killing hit, the death form 3 ticks later (Echo.Gauntlet). */
  die() {
    if (this.dead) return;
    this.dead = true;
    this.npc.performAnimation(new (Shared.core().Animation)(ids().seqs.dying));
    this.floor.clear();
  }

  /** The death form, as the engine's death delay ends. */
  deathForm() {
    const { Animation } = Shared.core();
    this.npc.setNpcTransformationId(ids().npcs.death);
    const configure = { player: this.run.player, boss: BOSS, role: "death", npc: this.npc, token: this.run.echo.token, configured: false };
    Shared.api().emitCustomEvent("echo-boss:configure", configure);
    this.npc.performAnimation(new Animation(ids().seqs.dead));
  }
}

module.exports = { EchoHunllefFight, LOOP, PATTERNS, ORANGE_SPACING, MAX_HIT, THRESHOLDS, ids, HEAD_ICON_ALL };
