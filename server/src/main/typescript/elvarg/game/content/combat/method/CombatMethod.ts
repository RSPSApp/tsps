import { PendingHit } from "../hit/PendingHit";
import { HitDamage } from "../hit/HitDamage";
import { Mobile } from "../../../entity/impl/Mobile";
import { CombatType } from "../CombatType";

/** A multi-hit roll's earlier splats, for methods that project a later hit against changed stats. */
export interface ProjectedDefenceContext {
    readonly hitIndex: number;
    readonly priorHits: readonly HitDamage[];
    readonly combatType: CombatType;
}

export abstract class CombatMethod {

    public start(character: Mobile, target: Mobile): void {
    }

    public finished(character: Mobile, target: Mobile): void {
    }

    public onCombatBegan(character: Mobile, target: Mobile): void {
    }

    public onCombatEnded(character: Mobile, target: Mobile): void {
    }

    /** False when the attack gives the target its own animation instead of a block (a knockback). */
    public playsBlockAnimation(): boolean {
        return true;
    }

    /** True when the attack sends its own sounds, so the NPC's captured attack sound is not added to them. */
    public playsOwnAttackSound(): boolean {
        return false;
    }

    public handleAfterHitEffects(hit: PendingHit): void {
    }

    /** False when a Defensive magic hit pays Magic only (a salamander's Blaze), not Magic + Defence. */
    public splitsDefensiveMagicExperience(): boolean {
        return true;
    }

    /**
     * The style whose experience the damage pays, or null for the hit's own. The Voidwaker's special is a melee blow
     * in everything else, but pays Magic (Wiki).
     */
    public experienceType(): CombatType | null {
        return null;
    }

    public canAttack(character: Mobile, target: Mobile): boolean {
        return true;
    }

    /**
     * Non-consuming eligibility used before pursuit. This must NOT delegate to
     * canAttack(): overrides of that consume/validate ammo and runes and reset
     * combat as a side effect, and pursuit runs every cycle while walking in.
     * Override only when a method can cheaply decide it will never be usable.
     */
    public canPursue(character: Mobile, target: Mobile): boolean {
        return true;
    }

    public shouldRenew(character: Mobile): boolean {
        return true;
    }

    /** Whether an NPC may step off an overlapping target while using this method. */
    public canStepOffOverlappingTarget(_character: Mobile): boolean {
        return true;
    }

    /**
     * Whether an NPC with this method swings from where it stands although the target is outside its normal reach:
     * on top of it, or diagonally off a corner, where only an open edge counts, or for an attack that is a scripted
     * event of its own (a phase change). Asked only while the attack is ready; when it answers false the NPC steps
     * off an overlapping target and chases one out of reach as usual. For attacks that are an area around the NPC
     * (Sol Heredit's).
     */
    public canAttackInPlace(_character: Mobile, _target: Mobile): boolean {
        return false;
    }

    /**
     * Whether an NPC with this method may attack on the tick it stepped. By default it does (the step brings it into
     * reach and the swing follows); a method answering false swings on a later tick, once it has stopped (Sol Heredit's
     * spear and shield).
     */
    public canAttackAfterStepping(_character: Mobile): boolean {
        return true;
    }

    /**
     * Whether an NPC that swings in place (canAttackInPlace) still moves that tick: it steps off a target it stands over,
     * or in from a corner, and swings as well (default: it stands still and swings). For an attack that doesn't hold the
     * NPC (Sol Heredit's triple).
     */
    public canMoveWhileAttackingInPlace(_character: Mobile): boolean {
        return false;
    }

    public attackSpeed(character: Mobile): number {
        return character.getBaseAttackSpeed();
    }

    public attackDistance(character: Mobile): number {
        return 1;
    }

    /**
     * The reach an NPC's aggression range is measured with (its max range plus this, from its spawn): the attack's
     * own, unless the NPC also has attacks that reach further and this one makes it walk in.
     */
    public aggressionReach(character: Mobile): number {
        return this.attackDistance(character);
    }

    /**
     * Defence the accuracy roll is taken against. Override for attacks that roll
     * one style's accuracy against another style's defence - e.g. Kree'arra's
     * "ranged magic" rolls Magic accuracy against the target's Ranged defence.
     * Damage still uses `type()`; only the defence side of the roll changes.
     */
    public accuracyDefenceType(type: CombatType): CombatType {
        return type;
    }

    /**
     * Style whose accuracy the attacker rolls. Override for attacks that roll another style's
     * accuracy than their damage - e.g. a Demonic Pacts melee-triggered Ranged echo rolls Ranged
     * accuracy with a melee max hit. Damage still uses `type()`.
     */
    public accuracyAttackType(type: CombatType): CombatType {
        return type;
    }

    /**
     * The effective Defence level a later splat should roll against when an earlier splat is
     * expected to change the target's stats (Tonalztics' Division). Read-only: it must not
     * mutate the target; the actual drain still happens on impact. Undefined keeps the usual
     * cached roll.
     */
    public projectedDefenceLevel(_character: Mobile, _target: Mobile, _context: ProjectedDefenceContext): number | undefined {
        return undefined;
    }

    public abstract type(): CombatType;
    public abstract hits(character: Mobile, target: Mobile): PendingHit[];
}
