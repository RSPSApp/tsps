import { ActorPresentation } from '../../../model/ActorPresentation';
import { HitMask } from './HitMask';
import type { Mobile } from '../../../entity/impl/Mobile';
import type { CombatType } from '../CombatType';

/** A hit queued past the NPC hit-modify hooks: see `HitDamage.setOrigin`. */
export type HitDamageOrigin = "thrall" | "recoil" | "vengeance";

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
        if (this.blocked) return;
        this.damage = damage;
        this.uncapped = undefined;
        this.update();
    }

    public incrementDamage(damage: number): void {
        if (this.blocked) return;
        this.damage += damage;
        this.uncapped = undefined;
        this.update();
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
        this.changeRoll((rolled) => rolled * mod, limit);
    }

    /** multiplyDamage for any change to the roll (flat armour, a boss's own maximum): `change` gets the uncapped roll. */
    public changeRoll(change: (rolled: number) => number, limit?: number): void {
        if (this.blocked) return;
        const changed = change(this.uncapped ?? this.damage);
        const cap = limit ?? (this.uncapped !== undefined ? this.damage : undefined);
        this.uncapped = undefined;
        this.damage = changed;
        this.update();
        if (cap !== undefined) this.capTo(cap);
    }

    /** Whether capTo cut this splat, and nothing has set it since. */
    public isCapped(): boolean {
        return this.uncapped !== undefined;
    }

    /** Rolled at a target immune to it: see block. */
    private blocked = false;

    /**
     * Makes this splat a 0 for good, for a target immune to the hit as it was rolled: whatever sets, adds to or
     * scales the damage afterwards (a scythe's later hits, a special's own roll, a life leech) changes nothing.
     * getUncappedDamage still gives what was rolled.
     */
    public block(): HitDamage {
        this.capTo(0);
        this.blocked = true;
        return this;
    }

    /**
     * Rolled while its target could be hurt: it lands in full even if the target has stopped taking
     * damage by then (NPC.setTakesNoDamage). Damage without this is decided as it lands.
     */
    private counted = false;

    public markCounted(): HitDamage {
        this.counted = true;
        return this;
    }

    public isCounted(): boolean {
        return this.counted;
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

    public isMaxHit(): boolean {
        return this.rolledMaximum > 0 && this.damage === this.rolledMaximum;
    }

    /**
     * Whether this damage counts as its source's for the kill, for as many hitpoints as it takes and before
     * a death it causes reads the killer. For damage queued by itself (an explosion, a lightning bolt), not for an
     * attack's hit, which CombatFactory.executeHit counts already. A reflection is not normally anyone's damage — a
     * monster killed by ring of recoil alone drops nothing (Wiki: Ring of recoil) — but a League's Thorns
     * damage does count as the wearer's, which is why it could stop a "specific type of damage only"
     * Combat Achievement and needed a fix (Jagex, Further Leagues VI Changes).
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

    private statusDamage = false;

    /**
     * A tick of something the target already carries (venom, a burn, a bleed, disease), not a hit on it:
     * PendingHit's isStatusDamage, for damage queued by itself.
     */
    public markStatusDamage(): HitDamage {
        this.statusDamage = true;
        return this;
    }

    /** Marked as such, or shown with poison's splat, which a cloud or a pool of poison has too. */
    public isStatusDamage(): boolean {
        return this.statusDamage || this.startHitmask === HitMask.GREEN;
    }

    private unseen = false;

    /** Lands without a hitsplat, not even a 0: a hit that turned into something with a splat of its own (a boss it heals). */
    public markUnseen(): HitDamage {
        this.unseen = true;
        return this;
    }

    public isUnseen(): boolean {
        return this.unseen;
    }

    private escaped = false;

    /** The target has got away from this hit (an escape crystal took them out), so no other escape they wear answers it. */
    public markEscaped(): void {
        this.escaped = true;
    }

    /**
     * Calls off a hit that is already on its way, because the fight or scene that gave it has ended. It still lands, as
     * a 0, but the ring of life, the capes with its effect, the phoenix necklace and the escape crystal leave it alone:
     * a miss is a hit for 0, this is none.
     */
    public cancel(): void {
        this.setDamage(0);
        this.markEscaped();
    }

    public isEscaped(): boolean {
        return this.escaped;
    }

    /** Every splat of the ordinary attack this one belongs to, itself included; empty for damage queued by itself. */
    private attackSplats: readonly HitDamage[] = [];
    private landed = false;
    private dropped = false;

    public setAttackSplats(splats: readonly HitDamage[]): HitDamage {
        this.attackSplats = splats;
        return this;
    }

    /** HitQueue takes it off its target now. */
    public markLanded(): void {
        this.landed = true;
    }

    /** Whether a splat of this one's attack has landed, so that the others are only the rest of it. */
    public hasAttackBegun(): boolean {
        return this.attackSplats.some((splat) => splat.landed);
    }

    /** The splats of this one's attack that haven't landed yet no longer do (HitQueue skips them). */
    public dropAttack(): void {
        for (const splat of this.attackSplats) splat.dropped = true;
    }

    public isDropped(): boolean {
        return this.dropped;
    }

    private attack = false;

    /**
     * An attack queued as bare damage: the player it lands on is in combat for the logout timer, as after an
     * ordinary attack. For a monster's (a special on a tile, a stomp, a boss's own hazard) that names no source, since
     * a source also decides credit and what an animation stall holds, and for a player's on another player (an
     * explosion, a lightning bolt). It counts as an attack for every rule that asks when the player was last attacked
     * (logout, trade, entrances); whom they are fighting and who may attack them don't change.
     */
    public markAttack(): HitDamage {
        this.attack = true;
        return this;
    }

    /**
     * Whether this hit counts for its target's logout timer by itself: marked, or dealt by an NPC. Live lets a player
     * log out right after a poison splat, a boss's too (rsprox_transcripts/227/02121.txt ticks 43-61), and a rebound
     * is the player's own doing.
     */
    public countsAsAttack(): boolean {
        if (this.reflected || this.startHitmask === HitMask.GREEN) return false;
        return this.attack || this.source?.isNpc() === true;
    }

    private monsterHit: boolean | null = null;

    /**
     * For damage that is a monster's hit though it neither names one nor counts for the logout timer (a raid boss's
     * special, a burn it leaves), so that what reduces monsters' hits reduces it. `false`: a death a script deals, which
     * nothing may reduce. Nothing else changes.
     */
    public markMonsterHit(monsterHit = true): HitDamage {
        this.monsterHit = monsterHit;
        return this;
    }

    /** Whether what reduces monsters' hits reduces this one: as marked, or else when it counts as an attack. */
    public isMonsterHit(): boolean {
        return !this.reflected && (this.monsterHit ?? this.countsAsAttack());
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
     * The style of an attack queued straight to the target by a player's thrall, guardian or minion, for content where
     * the style matters (the Nightmare's totems take magic twice). Undefined for every other hit: an ordinary attack's
     * style is its PendingHit's.
     */
    private attackStyle: CombatType | undefined;

    public setAttackStyle(style: CombatType | undefined): HitDamage {
        this.attackStyle = style;
        return this;
    }

    public getAttackStyle(): CombatType | undefined {
        return this.attackStyle;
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
        copy.attackSplats = [];
        copy.source = null;
        return copy;
    }

    public getSplatType(mine: boolean): number | null {
        return this.splatTypes ? (mine ? this.splatTypes.mine : this.splatTypes.others) : null;
    }
}
