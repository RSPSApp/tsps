
import { ItemIdentifiers } from "../../../util/ItemIdentifiers";
import { Task } from "../Task";
import { Mobile } from "../../entity/impl/Mobile";
import { Item } from "../../model/Item";
import { HitDamage } from "../../content/combat/hit/HitDamage";
import { HitMask } from "../../content/combat/hit/HitMask";
import { TaskManager } from "../TaskManager";
import { PoisonClock } from "../../content/combat/PoisonClock";
import type { Player } from "../../entity/impl/player/Player";

/** RuneLite `HitsplatID.VENOM`: the dark green venom hitsplat. */
const VENOM_HITSPLAT_TYPE = 5;

/** clock_tick_1 (three loops) and light_creature_down: a poison or venom resistance about to end, and ended. */
const RESISTANCE_ENDING_SOUND = 3120;
const RESISTANCE_ENDED_SOUND = 1792;

export class CombatPoisonEffect extends Task {
  private static readonly active = new WeakMap<Mobile, CombatPoisonEffect>();
  private entity: Mobile;
  private ticksUntilHit: number;

  constructor(entity: Mobile) {
    // Activity cancellation must not stop an actor's ongoing affliction.
    super(1, {}, false);
    this.entity = entity;
    this.ticksUntilHit = 30;
    CombatPoisonEffect.active.get(entity)?.stop();
    CombatPoisonEffect.active.set(entity, this);
  }

  /** Resume saved affliction without reapplying or changing its damage. */
  public static resume(entity: Mobile): void {
    if (!entity.isRegistered() || entity.getHitpoints() <= 0) return;
    if (!entity.isPoisoned() && !(entity.isPlayer() && (entity.getCombat().getPoisonClock().hasCounter()
        || entity.getCombat().getPoisonClock().hasPendingReduction()))) return;
    if (this.active.get(entity)?.isRunning()) return;
    TaskManager.submit(new CombatPoisonEffect(entity));
  }

  /** Stop callbacks before saving/removing an actor, retaining saved affliction. */
  public static suspend(entity: Mobile): void {
    this.active.get(entity)?.stop();
  }

  public execute() {
    if (CombatPoisonEffect.active.get(this.entity) !== this) {
      super.stop();
      return;
    }
    if (!this.entity.isRegistered()) {
      this.stop();
      return;
    }

    if (this.entity.getHitpoints() <= 0) {
      this.entity.setPoisonDamage(0);
      this.entity.setVenomed(false);
      if (this.entity.isPlayer()) this.entity.getCombat().getPoisonClock().stop();
      this.stop();
      return;
    }

    const player = this.entity.isPlayer() ? this.entity.getAsPlayer() : null;
    const clock = player?.getCombat().getPoisonClock();
    const afflicted = this.entity.isPoisoned();
    // osrs-docs (Timers, Delays): a normal timer like a toxin's halts at 0 while a modal is open or
    // the player is delayed, and runs when that ends.
    const modal = (player?.hasBlockingInterface() || player?.isDelayed()) ?? false;
    if (clock && (!modal || afflicted)) {
      const reduction = clock.takeReduction();
      if (reduction && !afflicted && player) {
        CombatPoisonEffect.sendReductionLines(player, reduction.before, reduction.after);
      }
    }
    if (!afflicted && !clock?.hasCounter() && !clock?.hasPendingReduction()) {
      this.entity.setVenomed(false);
      this.stop();
      return;
    }

    // Immunity prevents new afflictions in CombatFactory.poisonEntity; it does
    // not cure an existing one (for example when equipping a serpentine helm).
    // Explicit cures clear the affliction fields, handled by isPoisoned above.
    if (clock) {
      const before = clock.getCounter();
      const pulse = clock.tickPulse(modal);
      // Explicit duration reductions can put protection transitions between status pulses.
      if (!afflicted && player && before > clock.getCounter()) {
        CombatPoisonEffect.sendResistanceLine(player, clock.getCounter());
      }
      if (!afflicted && !clock.hasCounter() && !clock.hasPendingReduction()) this.stop();
      if (!pulse || !afflicted) return;
    }

    if (!clock && --this.ticksUntilHit > 0) {
      return;
    }

    const currentValue = this.entity.getPoisonDamage();
    if (currentValue <= 0) {
      this.stop();
      return;
    }

    if (this.entity.isVenomed()) {
      // OSRS venom: the stored value IS the damage dealt (no severity->damage
      // formula), escalates by 2 each hit up to a cap of 20, and does not
      // decay or expire on its own - only a cure ends it.
      const generation = this.entity.getVenomGeneration();
      // The venom hitsplat is its own type, not the poison one the green mask maps
      // to (65). The id is RuneLite's own (HitsplatID.VENOM); no capture of ours
      // shows a venom tick, so it is not checked against live's wire.
      const hit = new HitDamage(currentValue, HitMask.GREEN).setSplatTypes(VENOM_HITSPLAT_TYPE, VENOM_HITSPLAT_TYPE).onApplied(damageTaken => {
        if (damageTaken > 0 && this.entity.isRegistered() && this.entity.isVenomed() &&
            this.entity.getVenomGeneration() === generation) {
          this.entity.setLastVenomDamage(damageTaken);
        }
      });
      this.entity.getCombat().getHitQueue().addPendingDamage([hit]);
      this.entity.setPoisonDamage(Math.min(20, currentValue + 2));
      this.ticksUntilHit = 30;
      return;
    }

    const poisonDamage = CombatPoisonEffect.damageFromSeverity(currentValue);
    this.entity
      .getCombat()
      .getHitQueue()
      .addPendingDamage([new HitDamage(poisonDamage, HitMask.GREEN)]);

    this.entity.setPoisonDamage(currentValue - 1);
    this.ticksUntilHit = 30;

    if (currentValue <= 1) {
      if (!clock?.hasCounter()) this.stop();
      return;
    }
  }

  public stop() {
    // Cancelling a callback (notably before the logout save) is not a cure.
    if (CombatPoisonEffect.active.get(this.entity) === this) {
      CombatPoisonEffect.active.delete(this.entity);
      if (this.entity.isPlayer() && !this.entity.isPoisoned() &&
          !this.entity.getCombat().getPoisonClock().hasCounter()) {
        this.entity.getCombat().getPoisonClock().resetPhase();
      }
    }
    super.stop();
  }

  /** varp `poison`: what the hitpoints orb and its "Cure" option read. */
  public static readonly ORB_VARP = 102;
  private static readonly ORB_VENOM_BASE = 1_000_000;
  /** Antipoison immunity counts down in steps of 30 ticks (18 seconds). */
  private static readonly ORB_IMMUNITY_STEP_SECONDS = 18;
  /** Shorter immunity is a serpentine helm's refresh, not a dose: the orb leaves it out. */
  private static readonly ORB_IMMUNITY_MIN_SECONDS = 2;

  /**
   * The orb's value, as rsprox captures show it: venom is 1,000,000 plus the hits it has
   * dealt (dark green), poison its severity, dropping a step each hit (green), and antipoison
   * immunity minus the 18-second steps left (-5 for 90 seconds, -20 for 6 minutes); 0 is none.
   */
  public static orbValue(entity: Mobile): number {
    if (entity.isVenomed()) {
      return CombatPoisonEffect.ORB_VENOM_BASE + Math.max(0, Math.round((entity.getPoisonDamage() - 6) / 2));
    }
    if (entity.isPoisoned()) {
      return entity.getPoisonDamage();
    }
    if (entity.isPlayer()) {
      const counter = entity.getCombat().getPoisonClock().getCounter();
      return counter > 0 ? -counter : 0;
    }
    const immunity = entity.getCombat().getPoisonImmunityTimer().secondsRemaining();
    if (immunity > CombatPoisonEffect.ORB_IMMUNITY_MIN_SECONDS) {
      return -Math.ceil(immunity / CombatPoisonEffect.ORB_IMMUNITY_STEP_SECONDS);
    }
    return 0;
  }

  /**
   * The resistance lines, one pulse (30 ticks) before and at each end (rsprox_transcripts/223/00014.txt ticks
   * 1748/1778 for poison, 224/01443.txt ticks 151/181 for venom): purple, as recorded. A warning ticks (sound 3120,
   * three loops) and an end plays 1792, in every one of the 1,065 lines in the rsprox recordings.
   */
  private static sendResistanceLine(player: Player, counter: number): void {
    const line = counter === 1 ? "Your poison resistance is about to wear off."
      : counter === 0 ? "Your poison resistance has worn off."
      : counter === PoisonClock.VENOM_CUTOFF + 1 ? "Your venom resistance is about to wear off."
      : counter === PoisonClock.VENOM_CUTOFF ? "Your venom resistance has worn off, but you are still resistant to poison."
      : null;
    if (!line) return;
    player.sendMessage(`<col=7f007f>${line}</col>`);
    const ends = counter === 0 || counter === PoisonClock.VENOM_CUTOFF;
    player.getPacketSender().sendSoundEffect(ends ? RESISTANCE_ENDED_SOUND : RESISTANCE_ENDING_SOUND, ends ? 1 : 3, 0, 1);
  }

  private static sendReductionLines(player: Player, before: number, after: number): void {
    // An exhausted tier gets its end line even when subtraction skipped its counter.
    // A warning only describes a tier that still exists at the warning boundary.
    if (before > PoisonClock.VENOM_CUTOFF && after <= PoisonClock.VENOM_CUTOFF) {
      CombatPoisonEffect.sendResistanceLine(player, PoisonClock.VENOM_CUTOFF);
    } else if (before > PoisonClock.VENOM_CUTOFF + 1 && after === PoisonClock.VENOM_CUTOFF + 1) {
      CombatPoisonEffect.sendResistanceLine(player, after);
    }
    if (before > 0 && after === 0) CombatPoisonEffect.sendResistanceLine(player, 0);
    else if (before > 1 && after === 1) CombatPoisonEffect.sendResistanceLine(player, 1);
  }

  public static damageFromSeverity(severity: number): number {
    return Math.floor((severity + 4) / 5);
  }
}

export enum PoisonType {
  VERY_WEAK = 2,
  WEAK = 3,
  MILD = 4,
  EXTRA = 5,
  SUPER = 6,
  VENOM = 12,
}

export class CombatPoisonData {
  public static types = new Map<number, PoisonType>();

  static init() {
    CombatPoisonData.types.clear();
    CombatPoisonData.types.set(ItemIdentifiers.BRONZE_DART_P_, PoisonType.VERY_WEAK);
    CombatPoisonData.types.set(ItemIdentifiers.IRON_DART_P_, PoisonType.VERY_WEAK);
    CombatPoisonData.types.set(ItemIdentifiers.STEEL_DART_P_, PoisonType.VERY_WEAK);
    CombatPoisonData.types.set(ItemIdentifiers.MITHRIL_DART_P_, PoisonType.VERY_WEAK);
    CombatPoisonData.types.set(ItemIdentifiers.ADAMANT_DART_P_, PoisonType.VERY_WEAK);
    CombatPoisonData.types.set(ItemIdentifiers.RUNE_DART_P_, PoisonType.VERY_WEAK);
    CombatPoisonData.types.set(ItemIdentifiers.BRONZE_JAVELIN_P_, PoisonType.VERY_WEAK);
    CombatPoisonData.types.set(ItemIdentifiers.IRON_JAVELIN_P_, PoisonType.VERY_WEAK);
    CombatPoisonData.types.set(ItemIdentifiers.STEEL_JAVELIN_P_, PoisonType.VERY_WEAK);
    CombatPoisonData.types.set(ItemIdentifiers.MITHRIL_JAVELIN_P_, PoisonType.VERY_WEAK);
    CombatPoisonData.types.set(ItemIdentifiers.ADAMANT_JAVELIN_P_, PoisonType.VERY_WEAK);
    CombatPoisonData.types.set(ItemIdentifiers.RUNE_JAVELIN_P_, PoisonType.VERY_WEAK);
    CombatPoisonData.types.set(ItemIdentifiers.BRONZE_KNIFE_P_, PoisonType.VERY_WEAK);
    CombatPoisonData.types.set(ItemIdentifiers.IRON_KNIFE_P_, PoisonType.VERY_WEAK);
    CombatPoisonData.types.set(ItemIdentifiers.STEEL_KNIFE_P_, PoisonType.VERY_WEAK);
    CombatPoisonData.types.set(ItemIdentifiers.MITHRIL_KNIFE_P_, PoisonType.VERY_WEAK);
    CombatPoisonData.types.set(ItemIdentifiers.BLACK_KNIFE_P_, PoisonType.VERY_WEAK);
    CombatPoisonData.types.set(ItemIdentifiers.ADAMANT_KNIFE_P_, PoisonType.VERY_WEAK);
    CombatPoisonData.types.set(ItemIdentifiers.RUNE_KNIFE_P_, PoisonType.VERY_WEAK);
    CombatPoisonData.types.set(ItemIdentifiers.BRONZE_BOLTS_P_, PoisonType.VERY_WEAK);
    CombatPoisonData.types.set(ItemIdentifiers.BRONZE_ARROW_P_, PoisonType.VERY_WEAK);
    CombatPoisonData.types.set(ItemIdentifiers.IRON_ARROW_P_, PoisonType.VERY_WEAK);
    CombatPoisonData.types.set(ItemIdentifiers.STEEL_ARROW_P_, PoisonType.VERY_WEAK);
    CombatPoisonData.types.set(ItemIdentifiers.MITHRIL_ARROW_P_, PoisonType.VERY_WEAK);
    CombatPoisonData.types.set(ItemIdentifiers.ADAMANT_ARROW_P_, PoisonType.VERY_WEAK);
    CombatPoisonData.types.set(ItemIdentifiers.RUNE_ARROW_P_, PoisonType.VERY_WEAK);
    CombatPoisonData.types.set(ItemIdentifiers.IRON_DAGGER_P_, PoisonType.MILD);
    CombatPoisonData.types.set(ItemIdentifiers.BRONZE_DAGGER_P_, PoisonType.MILD);
    CombatPoisonData.types.set(ItemIdentifiers.STEEL_DAGGER_P_, PoisonType.MILD);
    CombatPoisonData.types.set(ItemIdentifiers.MITHRIL_DAGGER_P_, PoisonType.MILD);
    CombatPoisonData.types.set(ItemIdentifiers.ADAMANT_DAGGER_P_, PoisonType.MILD);
    CombatPoisonData.types.set(ItemIdentifiers.RUNE_DAGGER_P_, PoisonType.MILD);
    CombatPoisonData.types.set(ItemIdentifiers.DRAGON_DAGGER_P_, PoisonType.MILD);
    CombatPoisonData.types.set(ItemIdentifiers.DRAGON_DAGGER_P_CR_, PoisonType.MILD);
    CombatPoisonData.types.set(ItemIdentifiers.BLACK_DAGGER_P_, PoisonType.MILD);
    CombatPoisonData.types.set(ItemIdentifiers.POISONED_DAGGER_P_, PoisonType.MILD);
    CombatPoisonData.types.set(ItemIdentifiers.BRONZE_SPEAR_P_, PoisonType.MILD);
    CombatPoisonData.types.set(ItemIdentifiers.IRON_SPEAR_P_, PoisonType.MILD);
    CombatPoisonData.types.set(ItemIdentifiers.STEEL_SPEAR_P_, PoisonType.MILD);
    CombatPoisonData.types.set(ItemIdentifiers.MITHRIL_SPEAR_P_, PoisonType.MILD);
    CombatPoisonData.types.set(ItemIdentifiers.ADAMANT_SPEAR_P_, PoisonType.MILD);
    CombatPoisonData.types.set(ItemIdentifiers.RUNE_SPEAR_P_, PoisonType.MILD);
    CombatPoisonData.types.set(ItemIdentifiers.DRAGON_SPEAR_P_, PoisonType.MILD);
    CombatPoisonData.types.set(ItemIdentifiers.DRAGON_SPEAR_P_CR_, PoisonType.MILD);
    CombatPoisonData.types.set(ItemIdentifiers.BLACK_DART_P_, PoisonType.VERY_WEAK);
    CombatPoisonData.types.set(ItemIdentifiers.BLACK_SPEAR_P_, PoisonType.MILD);
    CombatPoisonData.types.set(ItemIdentifiers.BRONZE_ARROW_P_PLUS_, PoisonType.WEAK);
    CombatPoisonData.types.set(ItemIdentifiers.IRON_ARROW_P_PLUS_, PoisonType.WEAK);
    CombatPoisonData.types.set(ItemIdentifiers.STEEL_ARROW_P_PLUS_, PoisonType.WEAK);
    CombatPoisonData.types.set(ItemIdentifiers.MITHRIL_ARROW_P_PLUS_, PoisonType.WEAK);
    CombatPoisonData.types.set(ItemIdentifiers.ADAMANT_ARROW_P_PLUS_, PoisonType.WEAK);
    CombatPoisonData.types.set(ItemIdentifiers.RUNE_ARROW_P_PLUS_, PoisonType.WEAK);
    CombatPoisonData.types.set(ItemIdentifiers.BRONZE_ARROW_P_PLUS_PLUS_, PoisonType.MILD);
    CombatPoisonData.types.set(ItemIdentifiers.IRON_ARROW_P_PLUS_PLUS_, PoisonType.MILD);
    CombatPoisonData.types.set(ItemIdentifiers.STEEL_ARROW_P_PLUS_PLUS_, PoisonType.MILD);
    CombatPoisonData.types.set(ItemIdentifiers.MITHRIL_ARROW_P_PLUS_PLUS_, PoisonType.MILD);
    CombatPoisonData.types.set(ItemIdentifiers.ADAMANT_ARROW_P_PLUS_PLUS_, PoisonType.MILD);
    CombatPoisonData.types.set(ItemIdentifiers.RUNE_ARROW_P_PLUS_PLUS_, PoisonType.MILD);
    CombatPoisonData.types.set(ItemIdentifiers.BRONZE_DART_P_PLUS_, PoisonType.WEAK);
    CombatPoisonData.types.set(ItemIdentifiers.IRON_DART_P_PLUS_, PoisonType.WEAK);
    CombatPoisonData.types.set(ItemIdentifiers.STEEL_DART_P_PLUS_, PoisonType.WEAK);
    CombatPoisonData.types.set(ItemIdentifiers.BLACK_DART_P_PLUS_, PoisonType.WEAK);
    CombatPoisonData.types.set(ItemIdentifiers.MITHRIL_DART_P_PLUS_, PoisonType.WEAK);
    CombatPoisonData.types.set(ItemIdentifiers.ADAMANT_DART_P_PLUS_, PoisonType.WEAK);
    CombatPoisonData.types.set(ItemIdentifiers.RUNE_DART_P_PLUS_, PoisonType.WEAK);
    CombatPoisonData.types.set(ItemIdentifiers.BRONZE_DART_P_PLUS_PLUS_, PoisonType.MILD);
    CombatPoisonData.types.set(ItemIdentifiers.IRON_DART_P_PLUS_PLUS_, PoisonType.MILD);
    CombatPoisonData.types.set(ItemIdentifiers.STEEL_DART_P_PLUS_PLUS_, PoisonType.MILD);
    CombatPoisonData.types.set(ItemIdentifiers.BLACK_DART_P_PLUS_PLUS_, PoisonType.MILD);
    CombatPoisonData.types.set(ItemIdentifiers.MITHRIL_DART_P_PLUS_PLUS_, PoisonType.MILD);
    CombatPoisonData.types.set(ItemIdentifiers.ADAMANT_DART_P_PLUS_PLUS_, PoisonType.MILD);
    CombatPoisonData.types.set(ItemIdentifiers.RUNE_DART_P_PLUS_PLUS_, PoisonType.MILD);
    CombatPoisonData.types.set(ItemIdentifiers.BRONZE_JAVELIN_P_PLUS_, PoisonType.WEAK);
    CombatPoisonData.types.set(ItemIdentifiers.IRON_JAVELIN_P_PLUS_, PoisonType.WEAK);
    CombatPoisonData.types.set(ItemIdentifiers.STEEL_JAVELIN_P_PLUS_, PoisonType.WEAK);
    CombatPoisonData.types.set(ItemIdentifiers.MITHRIL_JAVELIN_P_PLUS_, PoisonType.WEAK);
    CombatPoisonData.types.set(ItemIdentifiers.ADAMANT_JAVELIN_P_PLUS_, PoisonType.WEAK);
    CombatPoisonData.types.set(ItemIdentifiers.RUNE_JAVELIN_P_PLUS_, PoisonType.WEAK);
    CombatPoisonData.types.set(ItemIdentifiers.BRONZE_JAVELIN_P_PLUS_PLUS_, PoisonType.MILD);
    CombatPoisonData.types.set(ItemIdentifiers.IRON_JAVELIN_P_PLUS_PLUS_, PoisonType.MILD);
    CombatPoisonData.types.set(ItemIdentifiers.STEEL_JAVELIN_P_PLUS_PLUS_, PoisonType.MILD);
    CombatPoisonData.types.set(ItemIdentifiers.MITHRIL_JAVELIN_P_PLUS_PLUS_, PoisonType.MILD);
    CombatPoisonData.types.set(ItemIdentifiers.ADAMANT_JAVELIN_P_PLUS_PLUS_, PoisonType.MILD);
    CombatPoisonData.types.set(ItemIdentifiers.RUNE_JAVELIN_P_PLUS_PLUS_, PoisonType.MILD);
    CombatPoisonData.types.set(ItemIdentifiers.BRONZE_KNIFE_P_PLUS_, PoisonType.WEAK);
    CombatPoisonData.types.set(ItemIdentifiers.IRON_KNIFE_P_PLUS_, PoisonType.WEAK);
    CombatPoisonData.types.set(ItemIdentifiers.STEEL_KNIFE_P_PLUS_, PoisonType.WEAK);
    CombatPoisonData.types.set(ItemIdentifiers.MITHRIL_KNIFE_P_PLUS_, PoisonType.WEAK);
    CombatPoisonData.types.set(ItemIdentifiers.BLACK_KNIFE_P_PLUS_, PoisonType.WEAK);
    CombatPoisonData.types.set(ItemIdentifiers.ADAMANT_KNIFE_P_PLUS_, PoisonType.WEAK);
    CombatPoisonData.types.set(ItemIdentifiers.RUNE_KNIFE_P_PLUS_, PoisonType.WEAK);
    CombatPoisonData.types.set(ItemIdentifiers.BRONZE_KNIFE_P_PLUS_PLUS_, PoisonType.MILD);
    CombatPoisonData.types.set(ItemIdentifiers.IRON_KNIFE_P_PLUS_PLUS_, PoisonType.MILD);
    CombatPoisonData.types.set(ItemIdentifiers.STEEL_KNIFE_P_PLUS_PLUS_, PoisonType.MILD);
    CombatPoisonData.types.set(ItemIdentifiers.MITHRIL_KNIFE_P_PLUS_PLUS_, PoisonType.MILD);
    CombatPoisonData.types.set(ItemIdentifiers.BLACK_KNIFE_P_PLUS_PLUS_, PoisonType.MILD);
    CombatPoisonData.types.set(ItemIdentifiers.ADAMANT_KNIFE_P_PLUS_PLUS_, PoisonType.MILD);
    CombatPoisonData.types.set(ItemIdentifiers.RUNE_KNIFE_P_PLUS_PLUS_, PoisonType.MILD);
    CombatPoisonData.types.set(ItemIdentifiers.IRON_DAGGER_P_PLUS_, PoisonType.EXTRA);
    CombatPoisonData.types.set(ItemIdentifiers.BRONZE_DAGGER_P_PLUS_, PoisonType.EXTRA);
    CombatPoisonData.types.set(ItemIdentifiers.STEEL_DAGGER_P_PLUS_, PoisonType.EXTRA);
    CombatPoisonData.types.set(ItemIdentifiers.MITHRIL_DAGGER_P_PLUS_, PoisonType.EXTRA);
    CombatPoisonData.types.set(ItemIdentifiers.ADAMANT_DAGGER_P_PLUS_, PoisonType.EXTRA);
    CombatPoisonData.types.set(ItemIdentifiers.RUNE_DAGGER_P_PLUS_, PoisonType.EXTRA);
    CombatPoisonData.types.set(ItemIdentifiers.DRAGON_DAGGER_P_PLUS_, PoisonType.EXTRA);
    CombatPoisonData.types.set(ItemIdentifiers.DRAGON_DAGGER_P_CR__3, PoisonType.EXTRA);
    CombatPoisonData.types.set(ItemIdentifiers.BLACK_DAGGER_P_PLUS_, PoisonType.EXTRA);
    CombatPoisonData.types.set(ItemIdentifiers.POISON_DAGGER_P_PLUS_, PoisonType.EXTRA);
    CombatPoisonData.types.set(ItemIdentifiers.IRON_DAGGER_P_PLUS_PLUS_, PoisonType.SUPER);
    CombatPoisonData.types.set(ItemIdentifiers.BRONZE_DAGGER_P_PLUS_PLUS_, PoisonType.SUPER);
    CombatPoisonData.types.set(ItemIdentifiers.STEEL_DAGGER_P_PLUS_PLUS_, PoisonType.SUPER);
    CombatPoisonData.types.set(ItemIdentifiers.MITHRIL_DAGGER_P_PLUS_PLUS_, PoisonType.SUPER);
    CombatPoisonData.types.set(ItemIdentifiers.ADAMANT_DAGGER_P_PLUS_PLUS_, PoisonType.SUPER);
    CombatPoisonData.types.set(ItemIdentifiers.RUNE_DAGGER_P_PLUS_PLUS_, PoisonType.SUPER);
    CombatPoisonData.types.set(ItemIdentifiers.DRAGON_DAGGER_P_PLUS_PLUS_, PoisonType.SUPER);
    CombatPoisonData.types.set(ItemIdentifiers.DRAGON_DAGGER_P_CR__5, PoisonType.SUPER);
    CombatPoisonData.types.set(ItemIdentifiers.BLACK_DAGGER_P_PLUS_PLUS_, PoisonType.SUPER);
    CombatPoisonData.types.set(ItemIdentifiers.POISON_DAGGER_P_PLUS_PLUS_, PoisonType.SUPER);
    CombatPoisonData.types.set(ItemIdentifiers.BRONZE_SPEAR_P_PLUS_, PoisonType.EXTRA);
    CombatPoisonData.types.set(ItemIdentifiers.IRON_SPEAR_P_PLUS_, PoisonType.EXTRA);
    CombatPoisonData.types.set(ItemIdentifiers.STEEL_SPEAR_P_PLUS_, PoisonType.EXTRA);
    CombatPoisonData.types.set(ItemIdentifiers.MITHRIL_SPEAR_P_PLUS_, PoisonType.EXTRA);
    CombatPoisonData.types.set(ItemIdentifiers.ADAMANT_SPEAR_P_PLUS_, PoisonType.EXTRA);
    CombatPoisonData.types.set(ItemIdentifiers.RUNE_SPEAR_P_PLUS_, PoisonType.EXTRA);
    CombatPoisonData.types.set(ItemIdentifiers.DRAGON_SPEAR_P_PLUS_, PoisonType.EXTRA);
    CombatPoisonData.types.set(ItemIdentifiers.DRAGON_SPEAR_P_CR__3, PoisonType.EXTRA);
    CombatPoisonData.types.set(ItemIdentifiers.BRONZE_SPEAR_P_PLUS_PLUS_, PoisonType.SUPER);
    CombatPoisonData.types.set(ItemIdentifiers.IRON_SPEAR_P_PLUS_PLUS_, PoisonType.SUPER);
    CombatPoisonData.types.set(ItemIdentifiers.STEEL_SPEAR_P_PLUS_PLUS_, PoisonType.SUPER);
    CombatPoisonData.types.set(ItemIdentifiers.MITHRIL_SPEAR_P_PLUS_PLUS_, PoisonType.SUPER);
    CombatPoisonData.types.set(ItemIdentifiers.ADAMANT_SPEAR_P_PLUS_PLUS_, PoisonType.SUPER);
    CombatPoisonData.types.set(ItemIdentifiers.RUNE_SPEAR_P_PLUS_PLUS_, PoisonType.SUPER);
    CombatPoisonData.types.set(ItemIdentifiers.DRAGON_SPEAR_P_PLUS_PLUS_, PoisonType.SUPER);
    CombatPoisonData.types.set(ItemIdentifiers.DRAGON_SPEAR_P_CR__5, PoisonType.SUPER);
    CombatPoisonData.types.set(ItemIdentifiers.BLACK_SPEAR_P_PLUS_, PoisonType.EXTRA);
    CombatPoisonData.types.set(ItemIdentifiers.BLACK_SPEAR_P_PLUS_PLUS_, PoisonType.SUPER);
    CombatPoisonData.types.set(ItemIdentifiers.BRONZE_BOLTS_P_PLUS_, PoisonType.WEAK);
    CombatPoisonData.types.set(ItemIdentifiers.BRONZE_BOLTS_P_PLUS_PLUS_, PoisonType.MILD);
    CombatPoisonData.types.set(ItemIdentifiers.WHITE_DAGGER_P_, PoisonType.MILD);
    CombatPoisonData.types.set(ItemIdentifiers.WHITE_DAGGER_P_PLUS_, PoisonType.EXTRA);
    CombatPoisonData.types.set(ItemIdentifiers.WHITE_DAGGER_P_PLUS_PLUS_, PoisonType.SUPER);
    CombatPoisonData.types.set(ItemIdentifiers.BONE_DAGGER_P_, PoisonType.MILD);
    CombatPoisonData.types.set(ItemIdentifiers.BONE_DAGGER_P_PLUS_, PoisonType.EXTRA);
    CombatPoisonData.types.set(ItemIdentifiers.BONE_DAGGER_P_PLUS_PLUS_, PoisonType.SUPER);
    CombatPoisonData.types.set(ItemIdentifiers.BLURITE_BOLTS_P_, PoisonType.VERY_WEAK);
    CombatPoisonData.types.set(ItemIdentifiers.IRON_BOLTS_P_, PoisonType.VERY_WEAK);
    CombatPoisonData.types.set(ItemIdentifiers.STEEL_BOLTS_P_, PoisonType.VERY_WEAK);
    CombatPoisonData.types.set(ItemIdentifiers.MITHRIL_BOLTS_P_, PoisonType.VERY_WEAK);
    CombatPoisonData.types.set(ItemIdentifiers.ADAMANT_BOLTS_P_, PoisonType.VERY_WEAK);
    CombatPoisonData.types.set(ItemIdentifiers.RUNITE_BOLTS_P_, PoisonType.VERY_WEAK);
    CombatPoisonData.types.set(ItemIdentifiers.SILVER_BOLTS_P_, PoisonType.VERY_WEAK);
    CombatPoisonData.types.set(ItemIdentifiers.BLURITE_BOLTS_P_PLUS_, PoisonType.WEAK);
    CombatPoisonData.types.set(ItemIdentifiers.IRON_BOLTS_P_PLUS_, PoisonType.WEAK);
    CombatPoisonData.types.set(ItemIdentifiers.STEEL_BOLTS_P_PLUS_, PoisonType.WEAK);
    CombatPoisonData.types.set(ItemIdentifiers.MITHRIL_BOLTS_P_PLUS_, PoisonType.WEAK);
    CombatPoisonData.types.set(ItemIdentifiers.ADAMANT_BOLTS_P_PLUS_, PoisonType.WEAK);
    CombatPoisonData.types.set(ItemIdentifiers.RUNITE_BOLTS_P_PLUS_, PoisonType.WEAK);
    CombatPoisonData.types.set(ItemIdentifiers.SILVER_BOLTS_P_PLUS_, PoisonType.WEAK);
    CombatPoisonData.types.set(ItemIdentifiers.BLURITE_BOLTS_P_PLUS_PLUS_, PoisonType.MILD);
    CombatPoisonData.types.set(ItemIdentifiers.IRON_BOLTS_P_PLUS_PLUS_, PoisonType.MILD);
    CombatPoisonData.types.set(ItemIdentifiers.STEEL_BOLTS_P_PLUS_PLUS_, PoisonType.MILD);
    CombatPoisonData.types.set(ItemIdentifiers.MITHRIL_BOLTS_P_PLUS_PLUS_, PoisonType.MILD);
    CombatPoisonData.types.set(ItemIdentifiers.ADAMANT_BOLTS_P_PLUS_PLUS_, PoisonType.MILD);
    CombatPoisonData.types.set(ItemIdentifiers.RUNITE_BOLTS_P_PLUS_PLUS_, PoisonType.MILD);
    CombatPoisonData.types.set(ItemIdentifiers.SILVER_BOLTS_P_PLUS_PLUS_, PoisonType.MILD);
    CombatPoisonData.types.set(ItemIdentifiers.KERIS_P_, PoisonType.MILD);
    CombatPoisonData.types.set(ItemIdentifiers.KERIS_P_PLUS_, PoisonType.EXTRA);
    CombatPoisonData.types.set(ItemIdentifiers.KERIS_P_PLUS_PLUS_, PoisonType.SUPER);
    CombatPoisonData.types.set(ItemIdentifiers.DRAGON_ARROW_P_, PoisonType.VERY_WEAK);
    CombatPoisonData.types.set(ItemIdentifiers.DRAGON_ARROW_P_PLUS_, PoisonType.WEAK);
    CombatPoisonData.types.set(ItemIdentifiers.DRAGON_ARROW_P_PLUS_PLUS_, PoisonType.MILD);
    CombatPoisonData.types.set(ItemIdentifiers.DRAGON_DART_P_, PoisonType.VERY_WEAK);
    CombatPoisonData.types.set(ItemIdentifiers.DRAGON_DART_P_PLUS_, PoisonType.WEAK);
    CombatPoisonData.types.set(ItemIdentifiers.DRAGON_DART_P_PLUS_PLUS_, PoisonType.MILD);
    CombatPoisonData.types.set(ItemIdentifiers.BRONZE_HASTA_P_, PoisonType.MILD);
    CombatPoisonData.types.set(ItemIdentifiers.BRONZE_HASTA_P_PLUS_, PoisonType.EXTRA);
    CombatPoisonData.types.set(ItemIdentifiers.BRONZE_HASTA_P_PLUS_PLUS_, PoisonType.SUPER);
    CombatPoisonData.types.set(ItemIdentifiers.IRON_HASTA_P_, PoisonType.MILD);
    CombatPoisonData.types.set(ItemIdentifiers.IRON_HASTA_P_PLUS_, PoisonType.EXTRA);
    CombatPoisonData.types.set(ItemIdentifiers.IRON_HASTA_P_PLUS_PLUS_, PoisonType.SUPER);
    CombatPoisonData.types.set(ItemIdentifiers.STEEL_HASTA_P_, PoisonType.MILD);
    CombatPoisonData.types.set(ItemIdentifiers.STEEL_HASTA_P_PLUS_, PoisonType.EXTRA);
    CombatPoisonData.types.set(ItemIdentifiers.STEEL_HASTA_P_PLUS_PLUS_, PoisonType.SUPER);
    CombatPoisonData.types.set(ItemIdentifiers.MITHRIL_HASTA_P_, PoisonType.MILD);
    CombatPoisonData.types.set(ItemIdentifiers.MITHRIL_HASTA_P_PLUS_, PoisonType.EXTRA);
    CombatPoisonData.types.set(ItemIdentifiers.MITHRIL_HASTA_P_PLUS_PLUS_, PoisonType.SUPER);
    CombatPoisonData.types.set(ItemIdentifiers.ADAMANT_HASTA_P_, PoisonType.MILD);
    CombatPoisonData.types.set(ItemIdentifiers.ADAMANT_HASTA_P_PLUS_, PoisonType.EXTRA);
    CombatPoisonData.types.set(ItemIdentifiers.ADAMANT_HASTA_P_PLUS_PLUS_, PoisonType.SUPER);
    CombatPoisonData.types.set(ItemIdentifiers.RUNE_HASTA_P_, PoisonType.MILD);
    CombatPoisonData.types.set(ItemIdentifiers.RUNE_HASTA_P_PLUS_, PoisonType.EXTRA);
    CombatPoisonData.types.set(ItemIdentifiers.RUNE_HASTA_P_PLUS_PLUS_, PoisonType.SUPER);
    CombatPoisonData.types.set(ItemIdentifiers.ABYSSAL_DAGGER_P_, PoisonType.MILD);
    CombatPoisonData.types.set(ItemIdentifiers.ABYSSAL_DAGGER_P_PLUS_, PoisonType.EXTRA);
    CombatPoisonData.types.set(ItemIdentifiers.ABYSSAL_DAGGER_P_PLUS_PLUS_, PoisonType.SUPER);
    // Wiki (Poison, Karambwan paste): the dragon knife and hasta, the abyssal dagger (bh) and every (kp)
    // spear and hasta, at their tiers; (kp) equals (p++), "the same damage as poison(++)".
    CombatPoisonData.types.set(ItemIdentifiers.DRAGON_KNIFE_P_, PoisonType.VERY_WEAK);
    CombatPoisonData.types.set(ItemIdentifiers.DRAGON_KNIFE_P__2, PoisonType.VERY_WEAK);
    CombatPoisonData.types.set(ItemIdentifiers.DRAGON_KNIFE_P_PLUS_, PoisonType.WEAK);
    CombatPoisonData.types.set(ItemIdentifiers.DRAGON_KNIFE_P_PLUS__2, PoisonType.WEAK);
    CombatPoisonData.types.set(ItemIdentifiers.DRAGON_KNIFE_P_PLUS_PLUS_, PoisonType.MILD);
    CombatPoisonData.types.set(ItemIdentifiers.DRAGON_KNIFE_P_PLUS_PLUS__2, PoisonType.MILD);
    CombatPoisonData.types.set(ItemIdentifiers.DRAGON_HASTA_P_, PoisonType.MILD);
    CombatPoisonData.types.set(ItemIdentifiers.DRAGON_HASTA_P__2, PoisonType.MILD);
    CombatPoisonData.types.set(ItemIdentifiers.DRAGON_HASTA_P__3, PoisonType.MILD);
    CombatPoisonData.types.set(ItemIdentifiers.DRAGON_HASTA_P_PLUS_, PoisonType.EXTRA);
    CombatPoisonData.types.set(ItemIdentifiers.DRAGON_HASTA_P_PLUS__2, PoisonType.EXTRA);
    CombatPoisonData.types.set(ItemIdentifiers.DRAGON_HASTA_P_PLUS__3, PoisonType.EXTRA);
    CombatPoisonData.types.set(ItemIdentifiers.DRAGON_HASTA_P_PLUS_PLUS_, PoisonType.SUPER);
    CombatPoisonData.types.set(ItemIdentifiers.DRAGON_HASTA_P_PLUS_PLUS__2, PoisonType.SUPER);
    CombatPoisonData.types.set(ItemIdentifiers.DRAGON_HASTA_P_PLUS_PLUS__3, PoisonType.SUPER);
    CombatPoisonData.types.set(ItemIdentifiers.ABYSSAL_DAGGER_BH_P_, PoisonType.MILD);
    CombatPoisonData.types.set(ItemIdentifiers.ABYSSAL_DAGGER_BH_P__2, PoisonType.MILD);
    CombatPoisonData.types.set(ItemIdentifiers.ABYSSAL_DAGGER_BH_P_PLUS_, PoisonType.EXTRA);
    CombatPoisonData.types.set(ItemIdentifiers.ABYSSAL_DAGGER_BH_P_PLUS__2, PoisonType.EXTRA);
    CombatPoisonData.types.set(ItemIdentifiers.ABYSSAL_DAGGER_BH_P_PLUS_PLUS_, PoisonType.SUPER);
    CombatPoisonData.types.set(ItemIdentifiers.ABYSSAL_DAGGER_BH_P_PLUS_PLUS__2, PoisonType.SUPER);
    CombatPoisonData.types.set(ItemIdentifiers.BRONZE_SPEAR_KP_, PoisonType.SUPER);
    CombatPoisonData.types.set(ItemIdentifiers.IRON_SPEAR_KP_, PoisonType.SUPER);
    CombatPoisonData.types.set(ItemIdentifiers.STEEL_SPEAR_KP_, PoisonType.SUPER);
    CombatPoisonData.types.set(ItemIdentifiers.MITHRIL_SPEAR_KP_, PoisonType.SUPER);
    CombatPoisonData.types.set(ItemIdentifiers.ADAMANT_SPEAR_KP_, PoisonType.SUPER);
    CombatPoisonData.types.set(ItemIdentifiers.RUNE_SPEAR_KP_, PoisonType.SUPER);
    CombatPoisonData.types.set(ItemIdentifiers.DRAGON_SPEAR_KP_, PoisonType.SUPER);
    CombatPoisonData.types.set(ItemIdentifiers.BLACK_SPEAR_KP_, PoisonType.SUPER);
    CombatPoisonData.types.set(ItemIdentifiers.BRONZE_SPEAR_KP__2, PoisonType.SUPER);
    CombatPoisonData.types.set(ItemIdentifiers.IRON_SPEAR_KP__2, PoisonType.SUPER);
    CombatPoisonData.types.set(ItemIdentifiers.STEEL_SPEAR_KP__2, PoisonType.SUPER);
    CombatPoisonData.types.set(ItemIdentifiers.MITHRIL_SPEAR_KP__2, PoisonType.SUPER);
    CombatPoisonData.types.set(ItemIdentifiers.ADAMANT_SPEAR_KP__2, PoisonType.SUPER);
    CombatPoisonData.types.set(ItemIdentifiers.RUNE_SPEAR_KP__2, PoisonType.SUPER);
    CombatPoisonData.types.set(ItemIdentifiers.DRAGON_SPEAR_KP__2, PoisonType.SUPER);
    CombatPoisonData.types.set(ItemIdentifiers.BLACK_SPEAR_KP__2, PoisonType.SUPER);
    CombatPoisonData.types.set(ItemIdentifiers.BRONZE_HASTA_KP_, PoisonType.SUPER);
    CombatPoisonData.types.set(ItemIdentifiers.IRON_HASTA_KP_, PoisonType.SUPER);
    CombatPoisonData.types.set(ItemIdentifiers.STEEL_HASTA_KP_, PoisonType.SUPER);
    CombatPoisonData.types.set(ItemIdentifiers.MITHRIL_HASTA_KP_, PoisonType.SUPER);
    CombatPoisonData.types.set(ItemIdentifiers.ADAMANT_HASTA_KP_, PoisonType.SUPER);
    CombatPoisonData.types.set(ItemIdentifiers.RUNE_HASTA_KP_, PoisonType.SUPER);
    CombatPoisonData.types.set(ItemIdentifiers.DRAGON_HASTA_KP_, PoisonType.SUPER);
    CombatPoisonData.types.set(ItemIdentifiers.BRONZE_HASTA_KP__2, PoisonType.SUPER);
    CombatPoisonData.types.set(ItemIdentifiers.IRON_HASTA_KP__2, PoisonType.SUPER);
    CombatPoisonData.types.set(ItemIdentifiers.STEEL_HASTA_KP__2, PoisonType.SUPER);
    CombatPoisonData.types.set(ItemIdentifiers.MITHRIL_HASTA_KP__2, PoisonType.SUPER);
    CombatPoisonData.types.set(ItemIdentifiers.ADAMANT_HASTA_KP__2, PoisonType.SUPER);
    CombatPoisonData.types.set(ItemIdentifiers.RUNE_HASTA_KP__2, PoisonType.SUPER);
    CombatPoisonData.types.set(ItemIdentifiers.DRAGON_HASTA_KP__2, PoisonType.SUPER);
    CombatPoisonData.types.set(ItemIdentifiers.DRAGON_JAVELIN_P_, PoisonType.VERY_WEAK);
    CombatPoisonData.types.set(ItemIdentifiers.DRAGON_JAVELIN_P_PLUS_, PoisonType.WEAK);
    CombatPoisonData.types.set(ItemIdentifiers.DRAGON_JAVELIN_P_PLUS_PLUS_, PoisonType.MILD);
    CombatPoisonData.types.set(ItemIdentifiers.AMETHYST_JAVELIN_P_, PoisonType.VERY_WEAK);
    CombatPoisonData.types.set(ItemIdentifiers.AMETHYST_JAVELIN_P_PLUS_, PoisonType.WEAK);
    CombatPoisonData.types.set(ItemIdentifiers.AMETHYST_JAVELIN_P_PLUS_PLUS_, PoisonType.MILD);
    CombatPoisonData.types.set(ItemIdentifiers.AMETHYST_ARROW_P_, PoisonType.VERY_WEAK);
    CombatPoisonData.types.set(ItemIdentifiers.AMETHYST_ARROW_P_PLUS_, PoisonType.WEAK);
    CombatPoisonData.types.set(ItemIdentifiers.AMETHYST_ARROW_P_PLUS_PLUS_, PoisonType.MILD);
    CombatPoisonData.types.set(ItemIdentifiers.DRAGON_BOLTS_P_, PoisonType.VERY_WEAK);
    CombatPoisonData.types.set(ItemIdentifiers.DRAGON_BOLTS_P_PLUS_, PoisonType.WEAK);
    CombatPoisonData.types.set(ItemIdentifiers.DRAGON_BOLTS_P_PLUS_PLUS_, PoisonType.MILD);
    CombatPoisonData.types.set(ItemIdentifiers.AMETHYST_DART_P_, PoisonType.VERY_WEAK);
    CombatPoisonData.types.set(ItemIdentifiers.AMETHYST_DART_P_PLUS_, PoisonType.WEAK);
    CombatPoisonData.types.set(ItemIdentifiers.AMETHYST_DART_P_PLUS_PLUS_, PoisonType.MILD);

    CombatPoisonData.types.set(ItemIdentifiers.TOXIC_BLOWPIPE, PoisonType.VENOM);
    // Wiki (Noxious halberd, Venom): melee attacks envenom 33% of the time. The wieldable halberd and
    // its br_ copy; 29797/29798 are its note and placeholder.
    CombatPoisonData.types.set(ItemIdentifiers.NOXIOUS_HALBERD, PoisonType.VENOM);
    CombatPoisonData.types.set(ItemIdentifiers.NOXIOUS_HALBERD_4, PoisonType.VENOM);
    // Note: Abyssal tentacle has no poison/venom effect in OSRS - do not add it here.
  }

  /** Melee hits poison on Misc.getRandom(range) === 0: 1 in 4, or 1 in 3 for the noxious halberd. */
  public static getMeleeRollRange(item?: Item): number {
    const id = item?.getId();
    return id === ItemIdentifiers.NOXIOUS_HALBERD || id === ItemIdentifiers.NOXIOUS_HALBERD_4 ? 2 : 3;
  }

  public static getPoisonType(item?: Item): PoisonType | undefined {
    if (!item || item.getId() < 1 || item.getAmount() < 1) {
      return undefined;
    }

    return CombatPoisonData.types.get(item.getId());
  }

  public static getMeleeSeverity(poisonType: PoisonType): number {
    switch (poisonType) {
      case PoisonType.EXTRA:
        return 25;
      case PoisonType.SUPER:
        return 30;
      // Venom doesn't use the severity/decay model - this is its fixed
      // starting damage (see CombatPoisonEffect.execute and CombatFactory.poisonEntity).
      case PoisonType.VENOM:
        return 6;
      default:
        return 20;
    }
  }

  public static getRangedSeverity(poisonType: PoisonType): number {
    switch (poisonType) {
      case PoisonType.WEAK:
        return 11;
      case PoisonType.MILD:
        return 16;
      case PoisonType.VENOM:
        return 6;
      default:
        return 6;
    }
  }
}


