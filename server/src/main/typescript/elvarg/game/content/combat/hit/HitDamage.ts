import { ActorPresentation } from '../../../model/ActorPresentation';
import { HitMask } from './HitMask';
import type { Mobile } from '../../../entity/impl/Mobile';

/** A hit queued past the NPC hit-modify hooks: see `HitDamage.setOrigin`. */
export type HitDamageOrigin = "thrall" | "recoil" | "vengeance";

export type BonusHitsplat = { damage: number; mine: number; others: number };

export class HitDamage {
    private damage: number;
    private hitmask: HitMask;
    private startHitmask: HitMask;
    private appliedObservers: Array<(damageTaken: number) => void> = [];
    private healthLost = 0;

    /** Recorded before setHitpoints can invoke reactive healing or a death-phase transition. */
    public setHealthLost(amount: number): void {
        this.healthLost = Math.max(0, amount);
    }

    public getHealthLost(): number {
        return this.healthLost;
    }

    /** Observes health actually lost when this hit lands, before reactive healing. */
    public onApplied(observer: (damageTaken: number) => void): this {
        this.appliedObservers.push(ActorPresentation.bind(observer));
        return this;
    }

    /** Called by the hit queue; observers are consumed even if one throws. */
    public notifyApplied(damageTaken: number): void {
        const observers = this.appliedObservers;
        this.appliedObservers = [];
        for (const observer of observers) {
            try {
                observer(damageTaken);
            } catch (error) {
                console.error('[HitDamage] Applied observer failed', error);
            }
        }
    }

    constructor(damage: number, hitmask: HitMask) {
        this.damage = damage;
        this.hitmask = hitmask;
        this.startHitmask = hitmask;
        this.update();
    }

    public getDamage(): number {
        return this.damage;
    }

    public setDamage(damage: number): void {
        const previousDamage = this.damage;
        const previousBonus = this.visibleBonusDamage();
        this.damage = damage;
        this.uncapped = undefined;
        this.update();
        if (this.bonusHitsplat) {
            const bonus = previousDamage > 0 ? Math.round(previousBonus * this.damage / previousDamage) : 0;
            this.setBonusHitsplat({ ...this.bonusHitsplat, damage: bonus });
        }
    }

    public incrementDamage(damage: number): void {
        const bonus = this.bonusHitsplat;
        const previousBonus = this.visibleBonusDamage();
        this.damage += damage;
        this.uncapped = undefined;
        this.update();
        if (bonus) this.setBonusHitsplat({ ...bonus, damage: previousBonus });
    }

    /**
     * What this splat held before capTo cut it to the health its target had left; undefined when
     * it was not cut, or was set to something else since.
     */
    private uncapped: number | undefined;

    /**
     * Caps the damage to the health the target has left for this splat, keeping the larger roll: a
     * reduction that follows (a protection prayer between players, the Elysian spirit shield) takes
     * its share of that roll, not of the capped amount. Scaling the capped amount left a player on
     * 1 health untouched by every hit through their prayer (40% off 1, rounded down, is 0).
     */
    public capTo(limit: number): void {
        if (!Number.isFinite(limit)) return; // no limit to cap to
        const cap = Math.max(0, Math.floor(limit));
        if (this.damage <= cap) return;
        const rolled = this.uncapped ?? this.damage;
        this.damage = cap;
        this.update();
        this.uncapped = rolled;
    }

    /** The damage before capTo cut it to the target's health; the damage itself when it was not cut. */
    public getUncappedDamage(): number {
        return this.uncapped ?? this.damage;
    }

    /**
     * Scales the damage, rounding down as OSRS does (a 17 into a protection prayer in PvP is 10).
     * A splat capTo cut scales its uncapped roll and is capped again: to `limit` when given (the
     * health a multi-splat hit has left for this splat), else to what it was cut to.
     */
    public multiplyDamage(mod: number, limit?: number): void {
        const rolled = this.getUncappedDamage();
        const scaled = rolled * mod;
        const bonus = this.bonusHitsplat;
        const scaledBase = bonus ? Math.floor((rolled - bonus.damage) * mod) : 0;
        const cap = limit ?? (this.uncapped !== undefined ? this.damage : undefined);
        this.uncapped = undefined;
        this.damage = scaled;
        this.update();
        if (bonus) this.setBonusHitsplat({ ...bonus, damage: this.damage - scaledBase });
        if (cap !== undefined) this.capTo(cap);
    }

    /** Damage is always whole: anything scaled (prayer, the Elysian, bolt effects) rounds down. */
    public update(): void {
        this.damage = Number.isFinite(this.damage) ? Math.floor(this.damage) : 0;
        if (this.damage > 0) {
            this.hitmask = this.startHitmask == HitMask.BLUE ? HitMask.RED : this.startHitmask;
        } else {
            this.damage = 0;
            this.hitmask = HitMask.BLUE;
        }
    }

    public getHitmask(): HitMask {
        return this.hitmask;
    }

    public setHitmask(hitmask: HitMask): void {
        this.hitmask = hitmask;
    }

    /** Cache hitsplat ids that replace the hitmask's: one for the target, one for everyone else. */
    private splatTypes: { mine: number; others: number } | null = null;

    public setSplatTypes(mine: number, others: number): HitDamage {
        this.splatTypes = { mine, others };
        return this;
    }

    /** The bonus is part of the damage roll. Capping spends the base component first. */
    private bonusHitsplat?: BonusHitsplat;

    public setBonusHitsplat(bonus: BonusHitsplat): void {
        const damage = Math.min(this.getUncappedDamage(), Math.max(0, Math.floor(bonus.damage)));
        this.bonusHitsplat = damage > 0 ? { ...bonus, damage } : undefined;
    }

    private visibleBonusDamage(): number {
        if (!this.bonusHitsplat) return 0;
        return Math.max(0, this.damage - (this.getUncappedDamage() - this.bonusHitsplat.damage));
    }

    public getBonusHitsplat(mine: boolean): { type: number; damage: number } | undefined {
        const bonus = this.bonusHitsplat;
        const damage = this.visibleBonusDamage();
        if (!bonus || damage === 0 || this.healthLost <= 0) return;
        return { type: mine ? bonus.mine : bonus.others, damage };
    }

    /**
     * The top of the roll this hit came from, set when a weapon or spell rolled it (not for fixed,
     * reflected, poison or thrall damage). The hit counts as a max hit while it still equals this.
     */
    private rolledMaximum = 0;

    public setRolledMaximum(maximum: number): HitDamage {
        this.rolledMaximum = Math.max(0, Math.floor(maximum));
        return this;
    }

    public getRolledMaximum(): number {
        return this.rolledMaximum;
    }

    public isMaxHit(damage = this.damage): boolean {
        return this.rolledMaximum > 0 && damage === this.rolledMaximum;
    }

    /**
     * Whether this reflected damage counts as its source's for the kill. A reflection is not
     * normally anyone's damage — a monster killed by ring of recoil alone drops nothing (Wiki:
     * Ring of recoil) — but a League's Thorns damage does count as the wearer's, which is why it
     * could stop a "specific type of damage only" Combat Achievement and needed a fix (Jagex,
     * Further Leagues VI Changes).
     */
    private creditsSource = false;

    public markCreditsSource(): HitDamage {
        this.creditsSource = true;
        return this;
    }

    public creditsItsSource(): boolean {
        return this.creditsSource;
    }

    /** A rebound; a death from it doesn't trigger Retribution. */
    private reflected = false;

    public markReflected(): HitDamage {
        this.reflected = true;
        return this;
    }

    public isReflected(): boolean {
        return this.reflected;
    }

    /**
     * Where a hit queued straight to the target came from, past the NPC hit-modify hooks:
     * a thrall's attack, a ring's recoil or vengeance. Content whose rules live in those hooks
     * applies them to these hits as they land (`combat:damage-apply`). Null for every other hit.
     */
    private origin: HitDamageOrigin | null = null;

    public setOrigin(origin: HitDamageOrigin | null): HitDamage {
        this.origin = origin;
        return this;
    }

    public getOrigin(): HitDamageOrigin | null {
        return this.origin;
    }

    /**
     * Who dealt the hit, when known. The dealer sees it as their own hitsplat, like
     * the player it lands on; everyone else sees the darker "other" one.
     */
    private source: Mobile | null = null;

    public setSource(source: Mobile | null): HitDamage {
        this.source = source;
        return this;
    }

    public getSource(): Mobile | null {
        return this.source;
    }

    /**
     * A copy of this hit that no longer names its dealer: the damage, hitmask and flags stay readable
     * after the dealer has left the world, without keeping them in memory. This hit is not changed.
     */
    public withoutSource(): HitDamage {
        const copy = Object.assign(Object.create(HitDamage.prototype), this) as HitDamage;
        copy.appliedObservers = [];
        copy.source = null;
        return copy;
    }

    public getSplatType(mine: boolean): number | null {
        return this.splatTypes ? (mine ? this.splatTypes.mine : this.splatTypes.others) : null;
    }
}
