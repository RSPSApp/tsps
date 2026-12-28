import type { Mobile } from "../../entity/impl/Mobile";
import type { HitDamage } from "./hit/HitDamage";
import type { CombatType } from "./CombatType";

export type HitModifier = (entity: Mobile, baseHit: number) => number;
/** Magic damage bonus in permille; `spell` is the spell whose max hit is being worked out, if any. */
export type MagicDamageBonusModifier = (entity: Mobile, permille: number, spell?: unknown) => number;
/**
 * Percentage points the Wiki DPS calculator adds together before they scale the magic attack
 * roll once (salve amulet (i)/(ei), smoke staves); `spell` is the spell being cast, if any.
 */
export type MagicAccuracyPercentModifier = (entity: Mobile, percent: number, spell?: unknown) => number;
export interface CombatEffectiveLevelContext {
  combatType: CombatType;
  purpose: "accuracy" | "damage";
}
export type CombatEffectiveLevelModifier = (entity: Mobile, level: number, context: CombatEffectiveLevelContext) => number;
export type MeleeStrengthPercentModifier = (entity: Mobile, percent: number) => number;
export type MeleeStrengthBonusModifier = (entity: Mobile, strengthBonus: number) => number;
/** Returns the energy units regained this tick (graceful raises them). */
export type RunEnergyRestoreModifier = (entity: Mobile, units: number) => number;
export type RunEnergyDrainModifier = (entity: Mobile, amount: number) => number;
/** Fills in the run-energy status the client needs beyond the energy value itself. */
export type RunEnergyStatusModifier = (entity: Mobile, status: RunEnergyStatus) => void;
export interface RunEnergyStatus {
    /** Ticks of stamina effect left, 0 when none. */
    staminaTicks: number;
    /** 1 while the stamina potion's effect is active (the client marks it active). */
    staminaMultiplier: number;
}
export type SpecialEnergyRestoreModifier = (entity: Mobile, delayTicks: number) => number;
export type SpecialEnergyCostModifier = (entity: Mobile, cost: number) => number;
export interface IncomingDamageContext {
  type?: unknown;
  attacker?: Mobile;
  /** The style a protection prayer is checked against (a Voidwaker special: magic on a melee attack). */
  protectionType?: unknown;
  /** Melee attack bonus index (0 stab, 1 slash, 2 crush) when the hit is melee. */
  meleeAttackBonusIndex?: number;
  /** The hitpoints the splats before this one of the same hit leave; absent when the hit has not landed. */
  hitpointsLeft?: number;
  /**
   * The splat lands as 0, as the ones before it took the last hitpoints: `hitDamage` is what it rolled, reduced only
   * for what is worked out from the whole hit (Vengeance's return). Nothing may show or be spent for it.
   */
  landsAsNothing?: boolean;
}
export type IncomingDamageModifier = (entity: Mobile, hitDamage: HitDamage, context: IncomingDamageContext) => void;
export interface IncomingDamageModifierOptions {
  /** It changes the damage and does nothing else, so it is asked about a splat that `landsAsNothing` too. */
  reducesRoll?: boolean;
}
export interface PrayerDrainContext {
  /** The NPC whose attack drains Prayer, or a named environmental source. */
  attacker?: Mobile;
  source?: string;
}
export type PrayerDrainModifier = (entity: Mobile, amount: number, context: PrayerDrainContext) => number;
export type PrayerDrainRateModifier = (entity: Mobile, drainEffect: number) => number;

const meleeHitModifiers: HitModifier[] = [];
const combatEffectiveLevelModifiers: CombatEffectiveLevelModifier[] = [];
const meleeStrengthPercentModifiers: MeleeStrengthPercentModifier[] = [];
const meleeStrengthBonusModifiers: MeleeStrengthBonusModifier[] = [];
const rangedHitModifiers: HitModifier[] = [];
const magicHitModifiers: HitModifier[] = [];
const magicDamageBonusModifiers: MagicDamageBonusModifier[] = [];
const magicAccuracyPercentModifiers: MagicAccuracyPercentModifier[] = [];
const meleeAttackAccuracyModifiers: HitModifier[] = [];
const meleeDefenseModifiers: HitModifier[] = [];
const rangedAttackAccuracyModifiers: HitModifier[] = [];
const rangedDefenseModifiers: HitModifier[] = [];
const magicAttackAccuracyModifiers: HitModifier[] = [];
const magicDefenseModifiers: HitModifier[] = [];
const runEnergyRestoreModifiers: RunEnergyRestoreModifier[] = [];
const runEnergyDrainModifiers: RunEnergyDrainModifier[] = [];
const runEnergyStatusModifiers: RunEnergyStatusModifier[] = [];
const specialEnergyRestoreModifiers: SpecialEnergyRestoreModifier[] = [];
const specialEnergyCostModifiers: SpecialEnergyCostModifier[] = [];
const incomingDamageModifiers: { modifier: IncomingDamageModifier; reducesRoll: boolean }[] = [];
const prayerDrainModifiers: PrayerDrainModifier[] = [];
const prayerDrainRateModifiers: PrayerDrainRateModifier[] = [];

let hitVictimScope: { attacker: Mobile; victim: Mobile } | null = null;

/**
 * Runs `build` with `victim` as the target of `attacker`'s hit, so target-sensitive modifiers see the
 * real victim of an area hit (Dinh's bulwark sweep) and not the attacker's primary combat target.
 */
export function withHitVictim<T>(attacker: Mobile, victim: Mobile | null | undefined, build: () => T): T {
  if (!victim) return build();
  const previous = hitVictimScope;
  hitVictimScope = { attacker, victim };
  try {
    return build();
  } finally {
    hitVictimScope = previous;
  }
}

/** The victim of the hit being computed for `attacker`, or null outside a hit (use the combat target then). */
export function hitVictimOf(attacker: Mobile): Mobile | null {
  return hitVictimScope?.attacker === attacker ? hitVictimScope.victim : null;
}

/** Who `attacker`'s hit is judged against: the victim of the hit being computed, else its combat target. */
export function hitTargetOf(attacker: Mobile): Mobile | null {
  return hitVictimOf(attacker) ?? attacker?.getCombat?.()?.getTarget?.() ?? null;
}

const applyModifiers = (modifiers: HitModifier[], entity: Mobile, baseHit: number): number =>
  modifiers.reduce((damage, modifier) => {
    const next = modifier(entity, damage);
    return Number.isFinite(next) ? next : damage;
  }, baseHit);

const registerModifier = (modifiers: HitModifier[], modifier: HitModifier): void => {
  if (typeof modifier !== "function") {
    return;
  }
  modifiers.push(modifier);
};

export function registerMeleeHitModifier(modifier: HitModifier): void {
  registerModifier(meleeHitModifiers, modifier);
}

/** Runs after prayers/stance bonuses, before multiplying equipment bonuses. */
export function registerCombatEffectiveLevelModifier(modifier: CombatEffectiveLevelModifier): void {
  if (typeof modifier === "function") combatEffectiveLevelModifiers.push(modifier);
}

/** Adds to the Strength prayer's percentage, so the boost stacks additively with Piety. */
export function registerMeleeStrengthPercentModifier(modifier: MeleeStrengthPercentModifier): void {
  if (typeof modifier === "function") meleeStrengthPercentModifiers.push(modifier);
}

export function applyMeleeStrengthPercentModifiers(entity: Mobile, percent: number): number {
  return meleeStrengthPercentModifiers.reduce((value, modifier) => {
    const next = modifier(entity, value);
    return Number.isFinite(next) ? next : value;
  }, percent);
}

/**
 * Adds to the worn melee strength bonus as a max hit is worked out, before the max-hit formula
 * (so special attacks' multipliers and the melee hit modifiers scale it, as they scale the worn
 * bonus): for boosts the Wiki words as "melee strength is increased by".
 */
export function registerMeleeStrengthBonusModifier(modifier: MeleeStrengthBonusModifier): void {
  if (typeof modifier === "function") meleeStrengthBonusModifiers.push(modifier);
}

export function applyMeleeStrengthBonusModifiers(entity: Mobile, strengthBonus: number): number {
  return meleeStrengthBonusModifiers.reduce((value, modifier) => {
    const next = modifier(entity, value);
    return Number.isFinite(next) ? next : value;
  }, strengthBonus);
}

export function applyCombatEffectiveLevelModifiers(entity: Mobile, level: number, context: CombatEffectiveLevelContext): number {
  return combatEffectiveLevelModifiers.reduce((value, modifier) => {
    const next = modifier(entity, value, context);
    return Number.isFinite(next) ? next : value;
  }, level);
}

export function registerRangedHitModifier(modifier: HitModifier): void {
  registerModifier(rangedHitModifiers, modifier);
}

export function registerMagicHitModifier(modifier: HitModifier): void {
  registerModifier(magicHitModifiers, modifier);
}

export function registerMagicDamageBonusModifier(modifier: MagicDamageBonusModifier): void {
  if (typeof modifier === "function") {
    magicDamageBonusModifiers.push(modifier);
  }
}

export function registerMagicAccuracyPercentModifier(modifier: MagicAccuracyPercentModifier): void {
  if (typeof modifier === "function") {
    magicAccuracyPercentModifiers.push(modifier);
  }
}

export function registerMeleeAttackAccuracyModifier(modifier: HitModifier): void {
  registerModifier(meleeAttackAccuracyModifiers, modifier);
}

export function registerMeleeDefenseModifier(modifier: HitModifier): void {
  registerModifier(meleeDefenseModifiers, modifier);
}

export function registerRangedAttackAccuracyModifier(modifier: HitModifier): void {
  registerModifier(rangedAttackAccuracyModifiers, modifier);
}

export function registerRangedDefenseModifier(modifier: HitModifier): void {
  registerModifier(rangedDefenseModifiers, modifier);
}

export function registerMagicAttackAccuracyModifier(modifier: HitModifier): void {
  registerModifier(magicAttackAccuracyModifiers, modifier);
}

export function registerMagicDefenseModifier(modifier: HitModifier): void {
  registerModifier(magicDefenseModifiers, modifier);
}

export function registerRunEnergyRestoreModifier(modifier: RunEnergyRestoreModifier): void {
  if (typeof modifier !== "function") {
    return;
  }
  runEnergyRestoreModifiers.push(modifier);
}

export function registerRunEnergyDrainModifier(modifier: RunEnergyDrainModifier): void {
  if (typeof modifier === "function") {
    runEnergyDrainModifiers.push(modifier);
  }
}

export function registerRunEnergyStatusModifier(modifier: RunEnergyStatusModifier): void {
  if (typeof modifier === "function") {
    runEnergyStatusModifiers.push(modifier);
  }
}

export function registerSpecialEnergyRestoreModifier(modifier: SpecialEnergyRestoreModifier): void {
  if (typeof modifier !== "function") {
    return;
  }
  specialEnergyRestoreModifiers.push(modifier);
}

export function registerSpecialEnergyCostModifier(modifier: SpecialEnergyCostModifier): void {
  if (typeof modifier === "function") {
    specialEnergyCostModifiers.push(modifier);
  }
}

export function registerIncomingDamageModifier(modifier: IncomingDamageModifier, options: IncomingDamageModifierOptions = {}): void {
  if (typeof modifier !== "function") {
    return;
  }
  incomingDamageModifiers.push({ modifier, reducesRoll: options.reducesRoll === true });
}

export function registerPrayerDrainModifier(modifier: PrayerDrainModifier): void {
  if (typeof modifier === "function") {
    prayerDrainModifiers.push(modifier);
  }
}

export function registerPrayerDrainRateModifier(modifier: PrayerDrainRateModifier): void {
  if (typeof modifier === "function") {
    prayerDrainRateModifiers.push(modifier);
  }
}

export function applyMeleeHitModifiers(entity: Mobile, baseHit: number): number {
  return applyModifiers(meleeHitModifiers, entity, baseHit);
}

export function applyRangedHitModifiers(entity: Mobile, baseHit: number): number {
  return applyModifiers(rangedHitModifiers, entity, baseHit);
}

export function applyMagicHitModifiers(entity: Mobile, baseHit: number): number {
  return applyModifiers(magicHitModifiers, entity, baseHit);
}

/** The magic damage bonus in permille, after effects that add to it. */
export function applyMagicDamageBonusModifiers(entity: Mobile, permille: number, spell?: unknown): number {
  return magicDamageBonusModifiers.reduce((value, modifier) => {
    const next = modifier(entity, value, spell);
    return Number.isFinite(next) ? next : value;
  }, permille);
}

/** The additive magic accuracy percentage for this cast (0 when nothing adds to it). */
export function applyMagicAccuracyPercentModifiers(entity: Mobile, spell?: unknown): number {
  return magicAccuracyPercentModifiers.reduce((value, modifier) => {
    const next = modifier(entity, value, spell);
    return Number.isFinite(next) ? next : value;
  }, 0);
}

export function applyMeleeAttackAccuracyModifiers(entity: Mobile, value: number): number {
  return applyModifiers(meleeAttackAccuracyModifiers, entity, value);
}

export function applyMeleeDefenseModifiers(entity: Mobile, value: number): number {
  return applyModifiers(meleeDefenseModifiers, entity, value);
}

export function applyRangedAttackAccuracyModifiers(entity: Mobile, value: number): number {
  return applyModifiers(rangedAttackAccuracyModifiers, entity, value);
}

export function applyRangedDefenseModifiers(entity: Mobile, value: number): number {
  return applyModifiers(rangedDefenseModifiers, entity, value);
}

export function applyMagicAttackAccuracyModifiers(entity: Mobile, value: number): number {
  return applyModifiers(magicAttackAccuracyModifiers, entity, value);
}

export function applyMagicDefenseModifiers(entity: Mobile, value: number): number {
  return applyModifiers(magicDefenseModifiers, entity, value);
}

/** Energy units regained per tick, after restore-rate modifiers (the graceful set raises it). */
export function applyRunEnergyRestoreModifiers(entity: Mobile, units: number): number {
  return runEnergyRestoreModifiers.reduce((value, modifier) => {
    const next = modifier(entity, value);
    return Number.isFinite(next) && next >= 0 ? next : value;
  }, units);
}

/** Run-energy status besides the value itself (the stamina effect's remaining time). */
export function applyRunEnergyStatusModifiers(entity: Mobile, status: RunEnergyStatus): RunEnergyStatus {
  for (const modifier of runEnergyStatusModifiers) {
    modifier(entity, status);
  }
  return status;
}

/** Run energy spent for one running tick, after drain modifiers (the endurance ring scales it to 85%). */
export function applyRunEnergyDrainModifiers(entity: Mobile, amount: number): number {
  return runEnergyDrainModifiers.reduce((value, modifier) => {
    const next = modifier(entity, value);
    return Number.isFinite(next) && next >= 0 ? next : value;
  }, amount);
}

/** Ticks between special-attack energy restores, after rate modifiers (the lightbearer halves it). */
export function applySpecialEnergyRestoreModifiers(entity: Mobile, delayTicks: number): number {
  return specialEnergyRestoreModifiers.reduce((delay, modifier) => {
    const next = modifier(entity, delay);
    return Number.isFinite(next) && next > 0 ? next : delay;
  }, delayTicks);
}

/** Special attack energy a special costs, after cost modifiers (a league fragment caps it). */
export function applySpecialEnergyCostModifiers(entity: Mobile, cost: number): number {
  return specialEnergyCostModifiers.reduce((value, modifier) => {
    const next = modifier(entity, value);
    return Number.isFinite(next) && next >= 0 ? next : value;
  }, cost);
}

/** Notifies listeners of a landed hit so they can reduce it or react (charges, set effects). */
export function applyIncomingDamageModifiers(entity: Mobile, hitDamage: HitDamage, context: IncomingDamageContext = {}): void {
  for (const { modifier, reducesRoll } of incomingDamageModifiers) {
    if (context.landsAsNothing && !reducesRoll) continue;
    modifier(entity, hitDamage, context);
  }
}

/** Runs Prayer-drain modifiers (the Spectral shield halves NPC drains outside PvP). */
export function applyPrayerDrainModifiers(entity: Mobile, amount: number, context: PrayerDrainContext = {}): number {
  return prayerDrainModifiers.reduce((value, modifier) => {
    const next = modifier(entity, value, context);
    return Number.isFinite(next) && next >= 0 ? next : value;
  }, amount);
}

/** The drain effect the active prayers add to the drain counter this tick, after rate modifiers. */
export function applyPrayerDrainRateModifiers(entity: Mobile, drainEffect: number): number {
  return prayerDrainRateModifiers.reduce((value, modifier) => {
    const next = modifier(entity, value);
    return Number.isFinite(next) && next >= 0 ? next : value;
  }, drainEffect);
}
