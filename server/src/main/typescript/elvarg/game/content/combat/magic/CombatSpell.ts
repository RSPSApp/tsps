import { PluginManager } from "../../../../plugins/PluginManager";

import { Spell, SpellCastContext } from "./Spell";
import { Mobile } from "../../../entity/impl/Mobile";
import { NPC } from "../../../entity/impl/npc/NPC";
import { Animation } from "../../../model/Animation";
import { Graphic } from "../../../model/Graphic";
import { Sound } from "../../../Sound";
import { Projectile } from "../../../model/Projectile";
import { PendingHit } from "../hit/PendingHit";
import { MagicSpellbook } from "../../../model/MagicSpellbook";

const PROJECTILE_VISUAL_CONTEXT = "magic:projectile-visual";
type ProjectileVisual = { target: Mobile; endCycleOffset: number; queued: boolean; soundQueued?: boolean; impact?: Graphic };
const WAITING_PROJECTILE_CONTEXT = "magic:waiting-projectile";


/**
 * OSRS casts these with a staff variant while a staff is wielded (human_cast*_staff), which hides
 * the staff instead of waving the unarmed animation around it: entangle, strike, confuse, weaken,
 * curse, crumble undead, wave, enfeeble, stun and Tele Block.
 */
const STAFF_CAST_ANIMATIONS: Readonly<Record<number, number>> = {
  710: 1161, 711: 1162, 716: 1163, 717: 1164, 718: 1165,
  724: 1166, 727: 1167, 728: 1168, 729: 1169, 1819: 1820,
};

export abstract class CombatSpell extends Spell {
  protected usesSharedCastDelay(): boolean {
    return true;
  }

  /**
   * Allows spells with a restricted target type to reject a cast before the
   * combat cycle consumes runes. Most combat spells may target anything that
   * the normal combat rules allow.
   */
  public canCastOnTarget(cast: Mobile, target: Mobile): boolean {
    return true;
  }

  /** The cast animation this caster plays: the staff variant while a player wields a staff. */
  public castAnimationFor(cast: Mobile): Animation | undefined {
    const castAnim = this.castAnimation();
    const staffAnim = castAnim ? STAFF_CAST_ANIMATIONS[castAnim.getId()] : undefined;
    if (staffAnim !== undefined && cast.isPlayer() && cast.getAsPlayer().getEquipment().hasStaffEquipped()) {
      return new Animation(staffAnim);
    }
    return castAnim;
  }

  public startCast(cast: Mobile, castOn: Mobile): void {
    let castAnimation = -1;

    const npc = cast.isNpc() ? (cast as NPC) : null;
    const castAnim = this.castAnimationFor(cast);
    if (castAnim !== null && castAnim !== undefined && castAnimation == -1) {
      cast.performAnimation(castAnim);
    } else {
      cast.performAnimation(new Animation(castAnimation));
    }

    if (npc !== null) {
      if (
        npc.getId() !== 2000 &&
        npc.getId() !== 109 &&
        npc.getId() !== 3580 &&
        npc.getId() !== 2007
      ) {
        const startGraphic = this.startGraphic();
        if (startGraphic != null) {
          cast.performGraphic(startGraphic);
        }
      }
    } else {
      const startGraphic = this.startGraphic();
      if (startGraphic != null) {
        cast.performGraphic(startGraphic);
      }
    }

    const projectile = this.castProjectile(cast, castOn);

    if (projectile) {
      const timing = typeof projectile.getTiming === "function" ? projectile.getTiming() : null;
      const context = Spell.getCastContext(cast, this);
      // A spell whose projectile looks different on a splash waits for the roll, later this tick (launchProjectile).
      if (context && this.projectileFollowsRoll()) context.data.set(WAITING_PROJECTILE_CONTEXT, projectile);
      else projectile.sendProjectile();
      // Queue a standard cast's impact graphic for the end of its projectile on either target kind.
      // Other projectile profiles and independently timed/no-projectile spells keep their existing path.
      if (context && cast.isPlayer() && timing?.legacyMagic
          && timing.endCycleOffset > timing.startCycleOffset
          && this.getSpellbook() === MagicSpellbook.NORMAL && this.hitDelay() == null) {
        const radius = typeof (this as any).spellRadius === "function" ? (this as any).spellRadius() : 0;
        if (radius === 0) this.setProjectileVisual(context, castOn, timing.endCycleOffset);
      }
    }
  }

  /** Whether the projectile's look depends on the accuracy roll, so it's sent with the hit. */
  protected projectileFollowsRoll(): boolean {
    return false;
  }

  /**
   * Sends a projectile that waited for the roll. "magic:projectile-look" lets content swap the travel graphic
   * and the impact of this cast: `{ attacker, target, spell, accurate, projectileId, impact }`.
   */
  public launchProjectile(hit: PendingHit): void {
    const context = hit.getSpellContext();
    if (context?.spell !== this) return;
    const projectile = context.data.get(WAITING_PROJECTILE_CONTEXT) as Projectile | undefined;
    if (!projectile) return;
    context.data.delete(WAITING_PROJECTILE_CONTEXT);
    const look: { attacker: Mobile; target: Mobile; spell: CombatSpell; accurate: boolean; projectileId: number | null; impact: Graphic | null } =
      { attacker: hit.getAttacker(), target: hit.getTarget(), spell: this, accurate: hit.isAccurate(), projectileId: null, impact: null };
    PluginManager.emitCustomEvent("magic:projectile-look", look);
    (look.projectileId == null ? projectile : projectile.withProjectileId(look.projectileId)).sendProjectile();
    const visual = this.getProjectileVisual(context, hit.getTarget());
    if (visual && look.impact) visual.impact = look.impact;
  }

  /** Sends a waiting projectile as it is: a scripted cast (`consumeRunes`) never rolls a hit. */
  public launchUnrolledProjectile(caster: Mobile): void {
    const data = Spell.getCastContext(caster, this)?.data;
    (data?.get(WAITING_PROJECTILE_CONTEXT) as Projectile | undefined)?.sendProjectile();
    data?.delete(WAITING_PROJECTILE_CONTEXT);
  }

  /** Has this cast's impact (or splash) graphic and sound queued for a projectile ending at `endCycleOffset`. */
  protected setProjectileVisual(context: SpellCastContext, target: Mobile, endCycleOffset: number): void {
    context.data.set(PROJECTILE_VISUAL_CONTEXT, { target, endCycleOffset, queued: false } satisfies ProjectileVisual);
  }

  public getProjectileVisual(context: SpellCastContext | null, target: Mobile): ProjectileVisual | null {
    if (context?.spell !== this) return null;
    const visual = context.data.get(PROJECTILE_VISUAL_CONTEXT) as ProjectileVisual | undefined;
    return visual?.target === target ? visual : null;
  }


  /** XP a splash pays instead of the base XP; most spells pay the same either way. */
  public splashExperience(): number {
    return this.baseExperience();
  }

  public getAttackSpeed(): number {
    return 5;
  }

  abstract spellId(): number;
  abstract maximumHit(): number;
  abstract castAnimation(): Animation | undefined;
  abstract startGraphic(): Graphic | undefined;
  abstract castProjectile(cast: Mobile, castOn: Mobile): Projectile | undefined;
  abstract endGraphic(): Graphic | undefined;
  abstract finishCast(cast: Mobile, castOn: Mobile, accurate: boolean, damage: number, context?: SpellCastContext | null): void;
  abstract levelRequired(): number;
  abstract getSpell(): CombatSpell;

  /**
   * The damage a spell's effects work from: what the hit rolled before PendingHit cut each splat to the
   * health its target had left (HitDamage.getUncappedDamage). The Wiki's Blood spells page bases a Blood
   * spell's heal on the "damage the spell would have done", so a target with little health left still
   * heals the caster in full (Blood Barrage). A hit without splats falls back to its total.
   */
  public static wouldHaveDealt(hit: PendingHit): number {
    const splats = hit.getHits?.();
    if (!Array.isArray(splats) || splats.length === 0) return hit.getTotalDamage();
    return splats.reduce((sum, splat) => sum + (splat?.getUncappedDamage?.() ?? splat?.getDamage?.() ?? 0), 0);
  }

  public onHitCalc(hit: PendingHit): void {
    if (!hit.isAccurate()) {
      return;
    }
    // `damage` is the roll before the health cap (wouldHaveDealt), for the effect and its listeners alike:
    // the bloodbark top-up and the blood ancient sceptre's overheal scale the same base heal.
    const effect = { attacker: hit.getAttacker(), target: hit.getTarget(), spell: this, hit, damage: CombatSpell.wouldHaveDealt(hit), allowed: true, effectMultiplier: 1 };
    PluginManager.emitCustomEvent("magic:hit-effects", effect);
    if (!effect.allowed) {
      hit.setSpellEffectApplied(false);
      return;
    }
    this.spellEffectOnHitCalc(effect.attacker, effect.target, effect.damage, effect.effectMultiplier);
    PluginManager.emitCustomEvent("magic:hit-effects-applied", effect);
  }

  public spellEffectOnHitCalc(cast: Mobile, castOn: Mobile, damage: number, effectMultiplier = 1): void { }

  public impactSound(): Sound {
    return null;
  }

  /** The splash graphic, when the spell has its own (null: MagicCombatMethod.SPLASH_GRAPHIC). */
  public splashGraphic(): Graphic | null {
    return null;
  }

  /** The sound played as it's cast, when the spell has its own (null: by spell id, MagicCombatMethod). */
  public castSound(): Sound | null {
    return null;
  }

  /** Ticks until the hit lands, when the spell has its own (null: the usual magic delay). */
  public hitDelay(): number | null {
    return null;
  }
}
