import { ActorPresentation } from '../../../model/ActorPresentation';
import { CombatFactory } from "../CombatFactory";
import { HitDamage } from "./HitDamage";
import { CombatType } from "../CombatType";
import { CombatMethod } from "../method/CombatMethod";
import { Mobile } from "../../../entity/impl/Mobile";
import type { Player } from "../../../entity/impl/player/Player";
import { AccuracyFormulasDpsCalc } from "../formula/AccuracyFormulasDpsCalc";
import { HitMask } from "./HitMask";
import { ServerPerf } from "../../../../util/ServerPerf";
import { ArceuusSpells } from "../magic/ArceuusSpells";
import { PluginManager } from "../../../../plugins/PluginManager";
import { CombatSpecial } from "../CombatSpecial";
import { DamageFormulas } from "../formula/DamageFormulas";
import type { SpecialDamageBounds } from "../CombatFactory";
import { resolveSpecialAttackType } from "../WeaponSpecialTraits";
import type { WeaponSpecialTraits } from "../WeaponSpecialTraits";
import type { CombatSpell } from "../magic/CombatSpell";
import { Spell, SpellCastContext } from "../magic/Spell";
import { Equipment } from "../../../model/container/impl/Equipment";
import { Ammunition } from "../ranged/RangedData";
import type { Item } from "../../../model/Item";

/**
 * What a player's ranged hit was fired with, read when it is rolled. The ammo is paid on the firing tick, so by the
 * landing the last arrow, bolt or thrown weapon is gone from the slot; what it does on landing (poison, venom) reads
 * this instead of the worn slots.
 */
export interface FiredRangedShot {
    readonly weapon: Item | null;
    readonly ammo: Item | null;
    readonly weaponInterface: any;
    /** The projectile: the ammo slot's item for a bow or crossbow, else the weapon itself (Ammunition.firesFromAmmoSlot). */
    readonly projectile: Item | null;
}

/** What a player's attack was made with (PendingHit.getAttackWeapon). */
interface AttackGear {
    readonly weapon: Item | null;
    readonly fightType: any;
}

type PendingHitConfig = {
    delay?: number;
    handleAfterHitEffects?: boolean;
    hitAmount?: number;
    /** Per-splat reveal offsets, in ticks. */
    hitDelays?: readonly number[];
    /** Split the final maximum into this many integer shares; a single hit takes the first share. */
    hitMaximumSplitCount?: number;
    /**
     * The hit this one follows from (a second bolt, a bounce, an echo): it was made with that hit's weapon, whatever is
     * worn when it is built.
     */
    derivedFrom?: PendingHit;
    /** Not made with what is worn (a cannonball, a shield's blast): it names no weapon. Status damage never does. */
    noWeapon?: boolean;
    /** Later splats cannot roll accuracy when the first splat missed. */
    requireFirstAccurate?: boolean;
    rollAccuracy?: boolean;
    /** False for damage that pays its own XP (or none), skipping the usual combat XP. */
    experience?: boolean;
    /**
     * Skills the usual combat XP for this hit is split across, when it is not the attacker's
     * fight style (a derived hit that pays another style's XP).
     */
    experienceSkills?: readonly number[];
    /**
     * A pre-rolled damage value. With rollAccuracy:false and handleAfterHitEffects:false it is
     * authoritative (derived/cannon damage): no weapon roll/proc hooks run again. Final per-splat
     * target-stat adjustments and the HP cap still apply. Other uses keep ordinary damage hooks.
     */
    damage?: number;
    /** Fixed status damage for direct application: no attack rolls, bonuses or roll-time procs. */
    statusDamage?: boolean;
    /** Already-mitigated scripted damage may bypass ordinary protection prayers. */
    bypassProtectionPrayer?: boolean;
    /** Shared across one attack's hits on the same victim; applied after queue-time modifiers. */
    damageBudget?: { remaining: number };
    /** A single hit rolls this many times and keeps the best; only the kept roll goes through the hooks. */
    bestOf?: number;
    /** Scales the kept roll's damage before the hook and the HP cap (a size bonus). */
    damageMultiplier?: number;
    /**
     * An ordinary attack whatever is armed when it is built: while its rolls are made the attacker
     * counts as having no special armed, so no special's traits, accuracy or damage formulas apply
     * (a hit derived from an earlier one, which must not borrow a special armed since). The armed
     * special stays armed, with its energy, for the attacker's next attack.
     */
    ordinary?: boolean;
    /**
     * Shares one attack's rolls between its splats (Infernal tecpatl's Brand) after every roll and
     * before each splat is finalized (flat armour) and capped on its own. `accurate[i]` is splat i's.
     */
    splitDamage?: (splats: HitDamage[], accurate: readonly boolean[]) => void;
};

export class PendingHit {
    public static readonly ROLL_CONTEXT_VERSION = 1;
    private attacker: Mobile;
    private target: Mobile;
    private method: CombatMethod;
    private combatType: CombatType;
    private hits: HitDamage[];
    private totalDamage = 0;
    private readonly delay: number;
    private accurate: boolean;
    /** Hitsplats whose own accuracy roll failed (a shared or skipped roll counts once or not at all). */
    private failedAccuracyChecks = 0;
    private handleAfterHitEffects: boolean;
    private experience = true;
    /** PendingHitConfig.statusDamage. */
    private statusDamage = false;
    /** getBlockedDamage. */
    private blockedDamage: number | undefined;
    /** Whether the hit sets off the target's Vengeance (an attack the Wiki says doesn't: the Echo Thermonuclear smoke devil's shots). */
    private vengeance = true;
    /** The skills the usual combat XP is split across, when not the attacker's fight style. */
    private experienceSkills?: number[];
    private damageBudget?: { remaining: number };
    private bestOf = 1;
    private damageMultiplier = 1;
    /** No special attack's traits apply (PendingHitConfig.ordinary). */
    private ordinary = false;
    /** isSpecialAttack. */
    private readonly specialAttack: boolean;
    /** PendingHitConfig.splitDamage. */
    private splitDamage?: (splats: HitDamage[], accurate: readonly boolean[]) => void;
    /** Optional per-hitsplat extra reveal delays (from `hitDelayTicks`). */
    private hitDelays?: number[];
    private hitMaximumSplitCount = 1;
    private requireFirstAccurate = false;
    /** Spell selected when this hit was launched; the caster may clear it before impact. */
    private spell: CombatSpell | null = null;
    /**
     * False for the extra victims a burst or barrage catches around the target it was cast on. Only
     * MagicCombatMethod sets it: every other hit, a chinchompa's blast victims included, keeps true.
     */
    private primaryTarget = true;
    /** False when content ruled out the spell's effect on this target ("magic:hit-effects"): no Blood spell line. */
    private spellEffect = true;
    /**
     * What of this hit's landing was already sent at the cast, delayed to the impact: an Ancient spell sends
     * every victim's impact (or splash) graphic, block animation and sound on the cast tick.
     */
    private readonly queuedImpact = { graphic: false, sound: false, block: false };
    /** A roll hook (Verac's set) let this hit through protection prayers. */
    private protectionBypassed = false;
    /** Attack kind whose protection prayer is checked when the hit lands. */
    private protectionType: CombatType;
    /** What the right protection prayer lets through of this hit, when not the usual share (setProtectionShare). */
    private protectionShare: number | undefined;
    /** Protection/Elysian stages already run on this hit object, so a replay cannot double them. */
    private impactProtectionApplied = false;
    private impactIncomingApplied = false;
    /** A scripted producer fills this hit in manipulateHit; run Elysian/equipment after it. */
    private incomingDamageDeferred = false;
    /** Index of the `firstSuccessfulAccuracyDamageRanges` branch that landed; -1 when every roll missed. */
    private firstSuccessfulRangeIndex: number | undefined;
    private firedRangedShot: FiredRangedShot | null = null;
    /** See getAttackWeapon; undefined when what was worn could not be read. */
    private attackGear: AttackGear | undefined;
    private unrolled = false;

    constructor(attacker: Mobile, target: Mobile, method: CombatMethod, delayOrConfig?: number | PendingHitConfig, handleAfterHitEffects?: boolean,
        private readonly spellContext: SpellCastContext | null = null) {
        ActorPresentation.capture(this);
        this.attacker = attacker;
        this.target = target;
        this.method = method;
        this.combatType = method.type();
        this.protectionType = this.combatType;
        if (attacker?.isPlayer?.()) {
            const player = attacker.getAsPlayer();
            const equipment = player.getEquipment?.();
            const copy = (slot: number): Item | null => {
                const item = equipment?.get?.(slot);
                return typeof item?.clone === "function" && item.getId() > 0 && item.getAmount?.() > 0 ? item.clone() : null;
            };
            const config = typeof delayOrConfig === "object" ? delayOrConfig : null;
            const worn = equipment?.get?.(Equipment.WEAPON_SLOT);
            if (config?.derivedFrom) this.attackGear = config.derivedFrom.attackGear;
            else if (config?.noWeapon === true || config?.statusDamage === true) this.attackGear = { weapon: null, fightType: null };
            else if (typeof equipment?.getItems === "function" && (!worn || typeof worn.clone === "function")) {
                this.attackGear = { weapon: copy(Equipment.WEAPON_SLOT), fightType: player.getFightType?.() ?? null };
            }
            // Only a real Equipment is read (stand-in players keep the worn-slot fallback).
            const parentShot = config?.derivedFrom?.firedRangedShot;
            if (this.combatType === CombatType.RANGED && parentShot) this.firedRangedShot = parentShot;
            else if (this.combatType === CombatType.RANGED && typeof equipment?.getItems === "function") {
                const weapon = copy(Equipment.WEAPON_SLOT);
                const ammo = copy(Equipment.AMMUNITION_SLOT);
                this.firedRangedShot = {
                    weapon, ammo, weaponInterface: player.getWeapon?.(),
                    projectile: Ammunition.firesFromAmmoSlot(player) ? ammo : weapon,
                };
            }
        }

        let resolvedDelay = 0;
        let resolvedHandleAfterHitEffects = true;
        let resolvedHitAmount = 1;
        let resolvedRollAccuracy = true;

        if (typeof delayOrConfig === "number") {
            resolvedDelay = delayOrConfig;
            if (typeof handleAfterHitEffects === "boolean") {
                resolvedHandleAfterHitEffects = handleAfterHitEffects;
            }
        } else if (delayOrConfig && typeof delayOrConfig === "object") {
            this.damageBudget = delayOrConfig.damageBudget;
            this.hitDelays = delayOrConfig.hitDelays?.map(tick => Math.max(0, Math.trunc(tick)));
            if (Number.isInteger(delayOrConfig.hitMaximumSplitCount) && (delayOrConfig.hitMaximumSplitCount as number) > 1) {
                this.hitMaximumSplitCount = delayOrConfig.hitMaximumSplitCount as number;
            }
            this.requireFirstAccurate = delayOrConfig.requireFirstAccurate === true;
            this.bestOf = Math.max(1, Math.trunc(delayOrConfig.bestOf ?? 1));
            this.damageMultiplier = delayOrConfig.damageMultiplier ?? 1;
            this.ordinary = delayOrConfig.ordinary === true;
            if (typeof delayOrConfig.splitDamage === "function") this.splitDamage = delayOrConfig.splitDamage;
            if (Number.isInteger(delayOrConfig.delay)) {
                resolvedDelay = delayOrConfig.delay as number;
            }
            if (typeof delayOrConfig.handleAfterHitEffects === "boolean") {
                resolvedHandleAfterHitEffects = delayOrConfig.handleAfterHitEffects;
            }
            if (Number.isInteger(delayOrConfig.hitAmount) && (delayOrConfig.hitAmount as number) > 0) {
                resolvedHitAmount = delayOrConfig.hitAmount as number;
            }
            if (typeof delayOrConfig.rollAccuracy === "boolean") {
                resolvedRollAccuracy = delayOrConfig.rollAccuracy;
            }
            if (delayOrConfig.experience === false) {
                this.experience = false;
            }
            if (Array.isArray(delayOrConfig.experienceSkills)) {
                this.experienceSkills = delayOrConfig.experienceSkills
                    .filter((skill) => Number.isInteger(skill))
                    .map((skill) => skill as number);
            }
        }

        this.handleAfterHitEffects = resolvedHandleAfterHitEffects;

        // An ordinary hit is rolled as if no special were armed: every formula reads the armed
        // special through isSpecialActivated (CombatSpecial.activeTraitsFor, the accuracy and damage
        // formulas), so the flag is lowered for the rolls and put back after.
        const specialArmed = attacker?.isSpecialActivated?.() === true;
        // The special's own method may roll ordinary (the purging staff casts a spell): its hits are the special's.
        this.specialAttack = specialArmed && !(typeof delayOrConfig === "object" && delayOrConfig?.derivedFrom)
            && (!this.ordinary || method === attacker.getAsPlayer?.()?.getCombatSpecial?.()?.getCombatMethod?.());
        const armed = this.ordinary && specialArmed;
        if (armed) attacker.setSpecialActivated(false);
        try {
            if (armed) CombatFactory.clearHitRollCache(attacker);
            // Defensive reactions are resolved when the hit lands, not when it is rolled:
            // a PendingHit only records the raw damage (already capped to the target's HP).
            if (typeof delayOrConfig === "object" && delayOrConfig?.statusDamage === true) {
                this.statusDamage = true;
                const dealt = Math.max(0, Math.floor(delayOrConfig.damage ?? 0));
                const unhurt = this.targetTakesNothing();
                if (unhurt) this.blockedDamage = dealt;
                const damage = new HitDamage(dealt, HitMask.RED);
                if (unhurt) damage.block();
                else damage.markCounted().capTo(target.getHitpoints());
                this.hits = [damage];
                this.accurate = true;
                this.totalDamage = damage.getDamage();
                this.experience = false;
                this.protectionBypassed = true;
            } else {
                this.hits = Spell.withCastContext(attacker, this.spellContext, () =>
                    CombatFactory.duringHitRoll(() =>
                        this.prepareHits(resolvedHitAmount, resolvedRollAccuracy,
                            typeof delayOrConfig === "object" ? delayOrConfig?.damage : undefined,
                            typeof delayOrConfig === "object" && delayOrConfig?.bypassProtectionPrayer === true)));
            }
        } finally {
            if (armed) {
                attacker.setSpecialActivated(true);
                CombatFactory.clearHitRollCache(attacker);
            }
        }
        this.delay = Math.max(0, resolvedDelay);
    }

    /** A player's ranged shot as it was fired (see FiredRangedShot), or null. */
    public getFiredRangedShot(): FiredRangedShot | null {
        return this.firedRangedShot;
    }

    /**
     * The weapon a player's attack was made with, as it was then: what decides an effect of the weapon when the hit
     * lands. Null for bare hands and for damage that is no weapon's attack; undefined when it isn't known (an NPC's
     * hit, a stand-in player).
     */
    public getAttackWeapon(): Item | null | undefined {
        return this.attackGear?.weapon;
    }

    /** The fight type a player's attack was made with; null for damage that is no weapon's attack, undefined when it isn't known. */
    public getAttackFightType(): any {
        return this.attackGear?.fightType;
    }

    /** Fixed damage no roll was made for, so "combat hit roll" hooks never saw it (a cannonball, a dynamite blast). Status damage is not included: see isStatusDamage. */
    public isUnrolled(): boolean {
        return this.unrolled;
    }

    public getAttacker(): Mobile {
        return this.attacker;
    }

    public getTarget(): Mobile {
        return this.target;
    }

    public getCombatMethod(): CombatMethod {
        return this.method;
    }

    public getSpell(): CombatSpell | null {
        return this.spell;
    }
    public getSpellContext(): SpellCastContext | null { return this.spellContext; }

    public setSpellEffectApplied(applied: boolean): void {
        this.spellEffect = applied;
    }

    public spellEffectApplied(): boolean {
        return this.spellEffect;
    }

    public setSpell(spell: CombatSpell | null): PendingHit {
        this.spell = spell;
        return this;
    }

    /** False when this is an extra victim a burst or barrage caught, not the target it was cast on. */
    public setPrimaryTarget(primary: boolean): PendingHit {
        this.primaryTarget = primary;
        return this;
    }

    public isPrimaryTarget(): boolean {
        return this.primaryTarget;
    }

    /** The parts of this hit's landing already sent at the cast (see queuedImpact); the landing skips them. */
    public getQueuedImpact(): { graphic: boolean; sound: boolean; block: boolean } {
        return this.queuedImpact;
    }

    public getHits(): HitDamage[] {
        return this.hits;
    }

    public getDelay(): number {
        return this.delay;
    }

    public getTotalDamage(): number {
        return this.totalDamage;
    }

    /** getTotalDamage before the splats were cut to the health the target had left (HitDamage.capTo). */
    public getUncappedDamage(): number {
        return this.hits.reduce((sum, damage) => sum + damage.getUncappedDamage(), 0);
    }

    public capDamageToBudget(): void {
        if (!this.damageBudget) return;
        for (const damage of this.hits) {
            damage.capTo(this.damageBudget.remaining);
            this.damageBudget.remaining -= damage.getDamage();
        }
        this.updateTotalDamage();
    }

    /** Whether the attacker gets the usual combat XP for this hit. */
    public rewardsExperience(): boolean {
        return this.experience;
    }

    /** Whether the hit sets off the target's Vengeance; true unless content says otherwise. */
    public triggersVengeance(): boolean {
        return this.vengeance;
    }

    public setTriggersVengeance(triggers: boolean): this {
        this.vengeance = triggers;
        return this;
    }

    /** The branch of a first-successful-roll special that landed (0-based), -1 if all rolls missed, undefined if not such a special. */
    public getFirstSuccessfulRangeIndex(): number | undefined {
        return this.firstSuccessfulRangeIndex;
    }

    public isAccurate(): boolean {
        return this.accurate;
    }

    /** The NPC reacted to this splash when it was cast (Combat.noteSplashes), so not again when it arrives. */
    public reactedOnCast = false;

    /** How many hitsplats of this attack failed their own accuracy roll (Specialist refunds each). */
    public getFailedAccuracyChecks(): number {
        return this.failedAccuracyChecks;
    }

    /**
     * Whether this hit was made by a special attack, as it was when the hit was built: not a spell cast, an echo or an
     * extra projectile made while a special is merely armed for the next attack.
     */
    public isSpecialAttack(): boolean {
        return this.specialAttack;
    }

    /** Whether a roll hook let this hit through protection prayers (not a special's own trait). */
    public bypassesProtectionPrayer(): boolean {
        return this.protectionBypassed;
    }

    /** Content that rerolls the hit later may still declare it prayer-piercing. */
    public markProtectionBypassed(): void {
        this.protectionBypassed = true;
    }

    /**
     * Lets the right protection prayer through for `share` of this hit (0.25: a quarter) instead of
     * the usual share (none from an NPC, 60% between players). The prayer is still read at the
     * usual time (applyProtectionPrayer), so a flick on the attack tick counts either way:
     * prayer-piercing chip damage, unlike bypassProtectionPrayer, which ignores the prayer.
     */
    public setProtectionShare(share: number): void {
        this.protectionShare = Number.isFinite(share) ? Math.max(0, share) : undefined;
    }

    public getProtectionShare(): number | undefined {
        return this.protectionShare;
    }

    /** The attack kind whose protection prayer is checked when the hit is queued. */
    public getProtectionType(): CombatType {
        return this.protectionType;
    }

    public hasAppliedImpactProtection(): boolean {
        return this.impactProtectionApplied;
    }

    public markImpactProtectionApplied(): void {
        this.impactProtectionApplied = true;
    }

    public hasAppliedImpactIncoming(): boolean {
        return this.impactIncomingApplied;
    }

    public markImpactIncomingApplied(): void {
        this.impactIncomingApplied = true;
    }

    /** Content that resolves its own scripted damage in manipulateHit defers equipment reactions. */
    public deferIncomingDamageUntilImpact(): void {
        this.incomingDamageDeferred = true;
    }

    public defersIncomingDamage(): boolean {
        return this.incomingDamageDeferred;
    }

    public completeDeferredIncomingDamage(): void {
        this.incomingDamageDeferred = false;
    }

    public setTotalDamage(damage: number): void {
        for (let hit of this.hits) {
            hit.setDamage(damage);
        }
        this.updateTotalDamage();
    }

    /**
     * Changes what each splat rolled (a boss that takes half, a prayer that lets a share through) and
     * cuts it to the target's health again, as OSRS does: the roll is reduced first. Reducing the
     * damage already cut to the health left would turn the 1 that finishes the target into a 0.
     * The splats of a cut hit share that health, so a later one can use what an earlier, now
     * smaller, one leaves.
     */
    public changeRolls(change: (rolled: number) => number): void {
        let left = this.hits.some((hit) => hit.isCapped())
            ? this.hits.reduce((sum, hit) => sum + hit.getDamage(), 0)
            : undefined;
        for (const hit of this.hits) {
            hit.changeRoll(change, left);
            if (left !== undefined) left -= hit.getDamage();
        }
        this.updateTotalDamage();
    }

    /** changeRolls by a factor: 0.5 lets half of each roll through. */
    public multiplyRolls(factor: number): void {
        this.changeRolls((rolled) => rolled * factor);
    }

    /**
     * Lands with no hitsplat: the hit still resolves on its tick (after-hit effects, retaliation),
     * but no damage, not even a 0, is shown. For casts that splash or only drain, which live
     * shows without a splat.
     */
    public withoutHitsplat(): PendingHit {
        this.hits = [];
        this.updateTotalDamage();
        return this;
    }

    public setHandleAfterHitEffects(handleAfterHitEffects: boolean): PendingHit {
        this.handleAfterHitEffects = handleAfterHitEffects;
        return this;
    }

    public getHandleAfterHitEffects(): boolean {
        return this.handleAfterHitEffects;
    }

    /** Per-hitsplat extra reveal delays, or undefined when all land together. */
    public getHitDelays(): readonly number[] | undefined {
        return this.hitDelays;
    }

    /** An NPC nothing hurts just now (NPC.setTakesNoDamage): every hit on it rolls a 0. */
    private static takesNoDamage(target: Mobile): boolean {
        return target?.isNpc?.() === true && target.getAsNpc?.()?.isTakingNoDamage?.() === true;
    }

    /** Whether the target is immune to this hit as it is rolled: its content says so (onNpcImmune), or nothing hurts it. */
    private targetTakesNothing(): boolean {
        return (this.target?.isNpc?.() === true
            && PluginManager.isNpcImmune(this.target.getAsNpc?.(), this, this.combatType, this.attacker))
            || PendingHit.takesNoDamage(this.target);
    }

    /** A burn or another fixed hit that isn't an attack of its own (PendingHitConfig.statusDamage). */
    public isStatusDamage(): boolean {
        return this.statusDamage;
    }

    /** What the target's immunity kept off it, before the hitpoints cap; undefined when it was not immune as this was rolled. */
    public getBlockedDamage(): number | undefined {
        return this.blockedDamage;
    }

    private prepareHits(hitAmount: number, rollAccuracy: boolean, fixedDamage?: number, bypassProtectionPrayer = false): HitDamage[] {
        // Check the hit amounts.
        if (hitAmount > 4) {
            throw new Error(
                "Illegal number of hits! The maximum number of hits per turn is 4.");
        } else if (hitAmount < 0) {
            throw new Error(
                "Illegal number of hits! The minimum number of hits per turn is 0.");
        }

        if (this.attacker == null || this.target == null) {
            return null;
        }

        // Utility-only specials (e.g. stat boosts that resolve outside the hit
        // pipeline) declare skipAttack and produce no hitsplat.
        const traits = fixedDamage === undefined && !this.ordinary ? CombatSpecial.activeTraitsFor(this.attacker) : null;
        const standard = fixedDamage === undefined && !this.attacker.isSpecialActivated?.();
        // Keep the special identity paired with these traits before prepare hooks can change the attacker.
        const specialId = traits ? this.attacker.getAsPlayer().getCombatSpecial()?.getId() : undefined;
        if (traits?.skipAttack === true) {
            this.totalDamage = 0;
            return [];
        }

        // All real hit paths share this boundary, including first-successful claw rolls.
        // Status damage bypasses prepareHits; utility specials returned above.
        if (hitAmount > 0) {
            PluginManager.emitCombatHitPrepare({ attacker: this.attacker, target: this.target, combatType: this.combatType });
        }

        // Declarative specials can request extra hits without hand-rolling hits().
        if (traits?.hitCount !== undefined) {
            hitAmount = Math.min(4, Math.max(hitAmount, Math.trunc(traits.hitCount)));
        }
        if (traits?.hitDelayTicks) {
            this.hitDelays = [...traits.hitDelayTicks].map((tick) => Math.max(0, Math.trunc(tick)));
        }

        // Which overhead is checked when the blow lands. A special that changes the
        // damage type (Favour, magic specials) must keep that type after it is disarmed.
        this.protectionType = resolveSpecialAttackType(traits?.damageType) ?? this.combatType;
        if (bypassProtectionPrayer || traits?.ignoreProtectionPrayer === true) {
            this.protectionBypassed = true;
        }

        this.totalDamage = 0;

        // Damage is capped to the HP the target had when the blow was rolled, the
        // way LostCity does it (min(randominc(maxhit), stat(hitpoints))). This is
        // what makes tick-eating work: healing after the roll but before the hit
        // lands leaves the already-capped damage non-lethal. It also keeps XP
        // honest, since XP is awarded from this total at swing time rather than
        // from an uncapped overkill roll. Protection, Elysian and incoming-damage
        // reactions are deliberately not applied here: they are read later, and scale
        // the roll this cap cut rather than the capped amount (HitDamage.capTo).
        let remaining = Math.max(0, this.target.getHitpoints());
        const unhurt = this.targetTakesNothing();
        if (unhurt) this.blockedDamage = 0;
        const capToRemaining = (damage: HitDamage): HitDamage => {
            // Final per-splat roll adjustments precede HP/budget caps and swing-time XP.
            // `hits` is still being built: consumers edit `damage`, not getHits().
            PluginManager.emitCustomEvent("combat:hit-finalize", {
                attacker: this.attacker, target: this.target, hit: this, damage, standard,
            });
            if (unhurt) {
                this.blockedDamage = (this.blockedDamage ?? 0) + damage.getDamage();
                // The roll itself is kept: a Blood spell still heals from it (CombatSpell.wouldHaveDealt).
                damage.block();
            } else {
                damage.markCounted();
            }
            damage.capTo(remaining);
            remaining -= damage.getDamage();
            return damage;
        };

        // Scripted follow-up/cannon rolls are authoritative, not another roll of the worn weapon.
        // Player attackers only: an NPC's fixed roll (Duke Sucellus) still meets Ward of Arceuus in rollHitDamage.
        if (hitAmount === 1 && fixedDamage !== undefined && !rollAccuracy && !this.handleAfterHitEffects && this.attacker.isPlayer()) {
            this.unrolled = true;
            const value = Math.floor(Math.max(0, Math.floor(fixedDamage)) * this.damageMultiplier);
            const damage = new HitDamage(value, value > 0 ? HitMask.RED : HitMask.BLUE);
            this.accurate = damage.getDamage() > 0;
            capToRemaining(damage);
            this.totalDamage = damage.getDamage();
            return [damage];
        }

        if (hitAmount === 1) {
            const roll = { attacker: this.attacker, target: this.target, combatType: this.combatType, forceAccurate: false, forceMaxHit: false, bypassProtectionPrayer };
            PluginManager.emitCombatHitRoll(roll);
            if (roll.bypassProtectionPrayer) this.protectionBypassed = true;
            let damage: HitDamage = new HitDamage(0, HitMask.BLUE);
            this.accurate = false;
            for (let attempt = fixedDamage === undefined ? this.bestOf : 1; attempt > 0; attempt--) {
                const resolved = PendingHit.withForcedMax(this.rollSpecialTraits(traits, roll.forceAccurate, rollAccuracy, 0), roll.forceMaxHit);
                if (this.hitMaximumSplitCount > 1) {
                    resolved.bounds = { ...resolved.bounds, maximumSplit: { index: 0, count: this.hitMaximumSplitCount } };
                }
                const rolled: HitDamage = resolved.accurate
                    ? ServerPerf.measurePhase(
                        "combat.process.method_hits.damage",
                        () => CombatFactory.getHitDamage(this.attacker, this.target, this.combatType, roll.bypassProtectionPrayer,
                            fixedDamage === undefined ? resolved.bounds : {
                                minimumMultiplier: 0,
                                maximumMultiplier: 0,
                                minimumBonus: fixedDamage,
                                maximumBonus: fixedDamage,
                            }, fixedDamage === undefined, false)
                    )
                    : new HitDamage(0, HitMask.BLUE);
                // A { damage } override is fixed damage: nothing was rolled, so it is never a max hit.
                if (fixedDamage !== undefined) rolled.setRolledMaximum(0);
                if (rolled.getDamage() > damage.getDamage() || (resolved.accurate && !this.accurate)) {
                    damage = rolled;
                    this.accurate = resolved.accurate;
                }
            }
            if (this.accurate && this.attacker.isPlayer() && this.target.isPlayer()) {
                ArceuusSpells.applyCorruption(this.attacker.getAsPlayer(), this.target.getAsPlayer());
            } else if (this.accurate && this.attacker.isPlayer() && this.target.isNpc()) {
                ArceuusSpells.applyCorruptionToNpc(this.attacker.getAsPlayer(), this.target.getAsNpc());
            }
            this.emitHitDamage(damage);
            if (rollAccuracy && !this.accurate) this.failedAccuracyChecks = 1;
            // Cap the roll to the HP held when it was made, before the hit-time
            // protection/Elysian reductions, so tick-eating and XP see this value.
            if (this.damageMultiplier !== 1) {
                damage.setDamage(Math.floor(damage.getDamage() * this.damageMultiplier));
            }
            capToRemaining(damage);
            this.totalDamage = damage.getDamage();
            return [damage];
        }

        if (traits?.firstSuccessfulAccuracyDamageRanges?.length) {
            const resolvedBranch = this.resolveFirstSuccessfulRanges(traits, capToRemaining, bypassProtectionPrayer, specialId);
            if (resolvedBranch) {
                return resolvedBranch;
            }
        }

        let hits: HitDamage[] = new Array(hitAmount);
        let firstAccurate: boolean | undefined;
        let firstBounds: SpecialDamageBounds | undefined;
        const priorHits: HitDamage[] = [];
        const accurateSplats: boolean[] = [];
        let anyAccurate = false;
        for (let i = 0; i < hits.length; i++) {
            const roll = { attacker: this.attacker, target: this.target, combatType: this.combatType, forceAccurate: false, forceMaxHit: false, bypassProtectionPrayer };
            const blockedByFirstMiss = i > 0 && this.requireFirstAccurate && firstAccurate !== true;
            if (!blockedByFirstMiss) PluginManager.emitCombatHitRoll(roll);
            if (roll.bypassProtectionPrayer) this.protectionBypassed = true;
            const projectedDefence = !blockedByFirstMiss && i > 0 && this.method
                ? this.method.projectedDefenceLevel?.(this.attacker, this.target, {
                    hitIndex: i,
                    priorHits: [...priorHits],
                    combatType: this.combatType,
                })
                : undefined;
            let resolved: { accurate: boolean; bounds?: SpecialDamageBounds };
            if (blockedByFirstMiss) {
                resolved = { accurate: false };
            } else if (i > 0 && traits?.sharedAccuracyRollAcrossHits === true) {
                resolved = { accurate: firstAccurate === true, bounds: firstBounds };
            } else {
                resolved = PendingHit.withForcedMax(this.rollSpecialTraits(traits, roll.forceAccurate, rollAccuracy, i, projectedDefence), roll.forceMaxHit);
                if (i === 0) {
                    firstAccurate = resolved.accurate;
                    firstBounds = resolved.bounds;
                }
            }
            if (this.hitMaximumSplitCount > 1) {
                resolved.bounds = { ...resolved.bounds, maximumSplit: { index: i, count: this.hitMaximumSplitCount } };
            }
            this.accurate = resolved.accurate;
            let damage: HitDamage = this.accurate ? ServerPerf.measurePhase(
                "combat.process.method_hits.damage",
                () => CombatFactory.getHitDamage(this.attacker, this.target, this.combatType, roll.bypassProtectionPrayer, resolved.bounds, true, false)
            ) : new HitDamage(0, HitMask.BLUE);
            if (this.accurate && this.attacker.isPlayer() && this.target.isPlayer()) {
                ArceuusSpells.applyCorruption(this.attacker.getAsPlayer(), this.target.getAsPlayer());
            } else if (this.accurate && this.attacker.isPlayer() && this.target.isNpc()) {
                ArceuusSpells.applyCorruptionToNpc(this.attacker.getAsPlayer(), this.target.getAsNpc());
            }
            this.emitHitDamage(damage);
            const ownRoll = !blockedByFirstMiss && !(i > 0 && traits?.sharedAccuracyRollAcrossHits === true);
            if (ownRoll && rollAccuracy && !this.accurate) this.failedAccuracyChecks++;
            if (i === 0 && this.requireFirstAccurate) firstAccurate = this.accurate;
            if (!this.splitDamage) {
                capToRemaining(damage);
                this.totalDamage += damage.getDamage();
            }
            hits[i] = damage;
            priorHits.push(damage);
            accurateSplats.push(this.accurate);
            anyAccurate ||= this.accurate;
        }
        if (this.splitDamage) {
            // Split the raw rolls first; each share then gets its own flat armour and HP cap.
            this.splitDamage(hits, accurateSplats);
            for (const damage of hits) {
                capToRemaining(damage);
                this.totalDamage += damage.getDamage();
            }
        }
        // After-hit consumers observe the attack, rather than only its final accuracy roll.
        this.accurate = anyAccurate;
        return hits;
    }

    /** Lets plugins change a rolled hitsplat (enchanted bolts); they may also make it accurate. */
    private emitHitDamage(damage: HitDamage): void {
        const event = {
            attacker: this.attacker,
            target: this.target,
            combatType: this.combatType,
            hit: this,
            damage,
            accurate: this.accurate,
        };
        ServerPerf.measurePhase(
            "combat.process.method_hits.extra_rolls",
            () => PluginManager.emitCombatHitDamage(event)
        );
        this.accurate = event.accurate;
    }

    /**
     * Resolves accuracy for one hitsplat using the active special's traits
     * (accuracy roll count, guaranteed rolls, fixed execute-window accuracy)
     * and derives the per-hit damage bounds for indexed damage ranges.
     */
    /** A plugin's forceMaxHit: the roll lands on the maximum (a minimum multiplier of 1). */
    private static withForcedMax(
        resolved: { accurate: boolean; bounds?: SpecialDamageBounds },
        forceMaxHit: boolean
    ): { accurate: boolean; bounds?: SpecialDamageBounds } {
        if (!forceMaxHit || !resolved.accurate) return resolved;
        return { ...resolved, bounds: { ...(resolved.bounds ?? {}), minimumMultiplier: 1 } };
    }

    /** The style whose accuracy is rolled (a method without the override, e.g. a test stub, rolls its own type). */
    private accuracyAttackType(): CombatType {
        return this.method.accuracyAttackType?.(this.combatType) ?? this.combatType;
    }

    private rollSpecialTraits(
        traits: WeaponSpecialTraits | null,
        forceAccurate: boolean,
        rollAccuracyFlag: boolean,
        hitIndex: number,
        projectedDefenceLevel?: number
    ): { accurate: boolean; bounds?: SpecialDamageBounds } {
        const defenceType = this.method.accuracyDefenceType(this.combatType);
        const attackType = this.accuracyAttackType();
        if (!traits) {
            const accurate = forceAccurate || !rollAccuracyFlag ||
                AccuracyFormulasDpsCalc.rollAccuracy(this.attacker, this.target, attackType, defenceType, undefined, projectedDefenceLevel);
            return { accurate };
        }
        const guaranteed =
            traits.guaranteedHit === true ||
            forceAccurate ||
            (hitIndex === 0 && traits.guaranteedFirstAccuracyRoll === true) ||
            (traits.guaranteedHitOnUnsuspectingTarget === true && this.target.getCombat().getLastDamager() !== this.attacker);
        const rollCount = Math.max(1, Math.trunc(traits.accuracyRollCount ?? 1));
        let successfulRolls: number;
        if (guaranteed || !rollAccuracyFlag) {
            successfulRolls = rollCount;
        } else {
            const fixed = traits.fixedAccuracyRollMultiplierWhenTargetAtOrBelowMaximumDamage;
            if (fixed !== undefined) {
                const sourceMax = DamageFormulas.sourceMaxHit(this.attacker, this.combatType);
                // The special's own maximum (Sunspear: 70% of the max hit), not the unscaled max hit.
                const maximumDamage = Math.max(0, Math.floor(sourceMax * (traits.maximumDamageMultiplier ?? 1))
                    + Math.trunc(traits.maximumDamageBonus ?? 0));
                if (this.target.getHitpoints() <= maximumDamage) {
                    successfulRolls = AccuracyFormulasDpsCalc.rollFixedAccuracy(this.attacker, this.target, attackType, fixed, defenceType, projectedDefenceLevel) ? 1 : 0;
                } else {
                    successfulRolls = AccuracyFormulasDpsCalc.rollAccuracyCount(this.attacker, this.target, attackType, rollCount, defenceType, projectedDefenceLevel);
                }
            } else {
                successfulRolls = AccuracyFormulasDpsCalc.rollAccuracyCount(this.attacker, this.target, attackType, rollCount, defenceType, projectedDefenceLevel);
            }
        }
        const range = successfulRolls > 0 ? traits.damageRangeBySuccessfulAccuracyRolls?.[successfulRolls - 1] : undefined;

        const bounds: SpecialDamageBounds = {
            minimumMultiplier: range?.minimumDamageMultiplier ?? traits.minimumDamageMultiplier ?? 0,
            maximumMultiplier: range?.maximumDamageMultiplier ?? traits.maximumDamageMultiplier ?? 1,
            minimumBonus: traits.minimumDamageBonus,
            maximumBonus: traits.maximumDamageBonus,
            cap: traits.maximumDamageCap,
            reduction: successfulRolls === rollCount ? traits.maximumHitReductionOnFullAccuracyRolls : 0,
        };
        return { accurate: successfulRolls > 0, bounds };
    }

    /**
     * First-successful-accuracy branch table (dragon claws family): each entry is
     * attempted until one lands, then its damage is split across the configured
     * hit count. All-miss outcomes use the configured damage patterns.
     */
    private resolveFirstSuccessfulRanges(
        traits: WeaponSpecialTraits,
        capToRemaining: (damage: HitDamage) => HitDamage,
        bypassProtectionPrayer = false,
        specialId?: string
    ): HitDamage[] | null {
        const ranges = traits.firstSuccessfulAccuracyDamageRanges ?? [];
        if (ranges.length === 0) {
            return null;
        }
        // This branch has no ordinary per-hitsplat roll/damage hooks. Its accuracy overrides
        // belong to one resolution, including early success before a later override is reached.
        const request = {
            attacker: this.attacker,
            target: this.target,
            combatType: this.combatType,
            specialId,
            accuracyRolls: ranges.map(() => ({ forceAccurate: false, accuracyMultiplier: 1 })),
        };
        PluginManager.emitCustomEvent("combat:first-successful-accuracy", request);
        const hitCount = Math.max(1, Math.trunc(traits.hitCount ?? 1));
        for (let attempt = 0; attempt < ranges.length; attempt++) {
            const range = ranges[attempt];
            const override = request.accuracyRolls?.[attempt];
            const multiplier = Number.isFinite(override?.accuracyMultiplier) && override.accuracyMultiplier > 0
                ? override.accuracyMultiplier : 1;
            const roll = () => AccuracyFormulasDpsCalc.rollAccuracy(
                    this.attacker,
                    this.target,
                    this.accuracyAttackType(),
                    this.method.accuracyDefenceType(this.combatType)
                );
            const success = traits.guaranteedHit === true || override?.forceAccurate === true ||
                (multiplier === 1 ? roll() : AccuracyFormulasDpsCalc.withAccuracyScale(multiplier, roll));
            if (!success) {
                this.failedAccuracyChecks = Math.min(hitCount, attempt + 1);
                continue;
            }
            const bounds: SpecialDamageBounds = {
                minimumMultiplier: range.minimumDamageMultiplier,
                maximumMultiplier: range.maximumDamageMultiplier,
                reduction: range.maximumDamageReduction ?? 0,
            };
            const base = CombatFactory.getHitDamage(this.attacker, this.target, this.combatType, bypassProtectionPrayer, bounds, true, false).getDamage();
            if (bypassProtectionPrayer) this.protectionBypassed = true;
            const distributed = range.distributeDamage?.(base, hitCount);
            const hits: HitDamage[] = [];
            let total = 0;
            for (let i = 0; i < hitCount; i++) {
                const raw = distributed
                    ? distributed[i] ?? 0
                    : base * (range.hitDamageMultipliers[i] ?? 0) + Math.trunc(range.hitDamageBonuses?.[i] ?? 0);
                const value = Math.max(0, Math.floor(raw));
                const hit = new HitDamage(value, value === 0 ? HitMask.BLUE : HitMask.RED);
                capToRemaining(hit);
                total += hit.getDamage();
                hits.push(hit);
            }
            this.accurate = total > 0;
            this.totalDamage = total;
            this.firstSuccessfulRangeIndex = attempt;
            return hits;
        }

        this.firstSuccessfulRangeIndex = -1;
        const patterns = traits.allMissDamagePatterns;
        const fallbackRoll = Math.random();
        const pattern = patterns && patterns.length > 0
            ? patterns[Math.min(patterns.length - 1, Math.floor(fallbackRoll * patterns.length))]
            : Array.from({ length: hitCount }, (_, i) =>
                i === hitCount - 1 ? (fallbackRoll < 0.2 ? 0 : fallbackRoll < 0.6 ? 1 : 2) : 0);
        const hits: HitDamage[] = [];
        let total = 0;
        let landed = false;
        for (let i = 0; i < hitCount; i++) {
            const value = Math.max(0, Math.floor(pattern[i] ?? 0));
            landed = landed || value > 0;
            const hit = new HitDamage(value, value === 0 ? HitMask.BLUE : HitMask.RED);
            capToRemaining(hit);
            total += hit.getDamage();
            hits.push(hit);
        }
        this.accurate = landed;
        this.totalDamage = total;
        return hits;
    }

    public updateTotalDamage() {
        this.totalDamage = 0;
        for (let i = 0; i < this.hits.length; i++) {
            this.totalDamage += this.hits[i].getDamage();
        }
    }

    public getSkills(): number[] {
        if (this.attacker.isNpc()) {
            return new Array();
        }
        if (this.experienceSkills) {
            return [...this.experienceSkills];
        }
        return (this.attacker as Player).getFightType().getStyle().skill(this.combatType);
    }

    public getCombatType(): CombatType {
        return this.combatType;
    }
}    
