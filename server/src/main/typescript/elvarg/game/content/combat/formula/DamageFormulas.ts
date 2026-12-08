import { BonusManager } from "../../../model/equipment/BonusManager";
import { Skill } from "../../../model/Skill";
import { PrayerHandler } from "../../PrayerHandler";
import { CombatType } from "../CombatType";
import { FightStyle } from "../FightStyle";
import { Mobile } from "../../../entity/impl/Mobile";
import type { Player } from "../../../entity/impl/player/Player";
import type { NPC } from "../../../entity/impl/npc/NPC";
import type { CombatSpell } from "../magic/CombatSpell";
import { applyCombatEffectiveLevelModifiers, applyMagicDamageBonusModifiers, applyMeleeStrengthPercentModifiers, applyMeleeStrengthBonusModifiers, applyMagicHitModifiers, applyMeleeHitModifiers, applyRangedHitModifiers } from "../EquipmentEffects";
import { CombatSpecial } from "../CombatSpecial";
import { SpecialAttackMaximumHitSource, WeaponSpecialTraits } from "../WeaponSpecialTraits";
import { PluginManager } from "../../../../plugins/PluginManager";
import { Spell } from "../magic/Spell";
import { WeaponProfiles } from "../WeaponProfile";
import { lazyRequire } from "../../../../util/LazyRequire";

const getPlayerCombatSpecial = (player: Player): any | null => {
    const accessor = (player as any)?.getCombatSpecial;
    if (typeof accessor === "function") {
        const resolved = accessor.call(player);
        if (resolved) {
            return resolved;
        }
    }
    return (player as any)?.combatSpecial ?? null;
};

// Loaded lazily (CombatSpells reaches back into the formulas); resolved once.
const getCombatSpells = lazyRequire(() => (require("../magic/CombatSpells") as typeof import("../magic/CombatSpells")).CombatSpells);
const getItemIdentifiers = lazyRequire(() =>
    (require("../../../../util/ItemIdentifiers") as typeof import("../../../../util/ItemIdentifiers")).ItemIdentifiers);

export class DamageFormulas {
    public static sourceHitBounds(entity: Mobile, attackType: CombatType, target?: Mobile): { minimum: number; maximum: number } {
        const traits = attackType === CombatType.MAGIC ? CombatSpecial.activeTraitsFor(entity) : null;
        if (attackType === CombatType.MAGIC && traits?.maximumHitSource === undefined) {
            const bounds = DamageFormulas.getMagicHitBounds(entity, undefined, target);
            // A magic special's damage traits scale the spell's max hit, as melee and ranged
            // specials' do (Soul Rend's 1.3, Condemn's 1.5).
            if (!traits || (traits.damageMultiplier === undefined && !traits.damageMultiplierStages?.length)) return bounds;
            const maximum = DamageFormulas.applyDamageMultiplierTraits(bounds.maximum, traits, 1);
            return { minimum: Math.min(bounds.minimum, maximum), maximum };
        }
        return { minimum: 0, maximum: DamageFormulas.sourceMaxHit(entity, attackType) };
    }
    private static scaleRatio(value: number, numerator: number, denominator: number): number {
        return Math.floor((value * numerator) / denominator);
    }

    private static scalePercent(value: number, percent: number): number {
        return DamageFormulas.scaleRatio(value, percent, 100);
    }

    // CombatSpecial currently stores fixed decimal configuration values. Convert
    // that configuration once, then keep the actual combat calculation integral.
    private static scaleSpecial(value: number, multiplier: number): number {
        return DamageFormulas.scaleRatio(value, Math.round(multiplier * 1000), 1000);
    }

    /**
     * Applies a special's damage traits to a base max hit. With no traits the
     * legacy per-weapon `strengthMultiplier` is used, so existing specials are
     * unaffected.
     */
    private static applyDamageMultiplierTraits(
        maxHit: number,
        traits: WeaponSpecialTraits | null,
        legacyMultiplier: number
    ): number {
        if (!traits) {
            return DamageFormulas.scaleSpecial(maxHit, legacyMultiplier);
        }
        const stages = traits.damageMultiplierStages;
        if (stages && stages.length > 0) {
            return stages.reduce((value, multiplier, index) => {
                if (traits.damageMultiplierStageRounding?.[index] !== "ceil") {
                    return DamageFormulas.scaleSpecial(value, multiplier);
                }
                return Math.ceil((value * Math.round(multiplier * 1000)) / 1000);
            }, maxHit);
        }
        // Integer scaling, as accuracy uses: 45 * (1 + 80 * 0.005) is 62.99... in floats.
        return DamageFormulas.scaleSpecial(maxHit, traits.damageMultiplier ?? 1);
    }

    private static applyVisibleLevelMultiplier(level: number, multiplier: number | undefined): number {
        return multiplier === undefined ? level : Math.floor(level * multiplier);
    }

    /**
     * Max hit for a special that overrides its maximum-hit source (e.g. a melee
     * special whose damage comes from Magic). Falls back to the attack type.
     */
    public static sourceMaxHit(entity: Mobile, attackType: CombatType): number {
        const traits = CombatSpecial.activeTraitsFor(entity);
        switch (traits?.maximumHitSource) {
            case SpecialAttackMaximumHitSource.PhysicalMelee:
                return DamageFormulas.calculateMaxMeleeHit(entity);
            case SpecialAttackMaximumHitSource.Ranged:
                return DamageFormulas.calculateMaxRangedHit(entity);
            case SpecialAttackMaximumHitSource.Magic:
            case SpecialAttackMaximumHitSource.VisibleMagic:
                return DamageFormulas.calculateMaxMagicHit(entity);
            default:
                break;
        }
        if (attackType === CombatType.RANGED) {
            return DamageFormulas.calculateMaxRangedHit(entity);
        }
        if (attackType === CombatType.MAGIC) {
            return DamageFormulas.getMagicMaxhit(entity);
        }
        return DamageFormulas.calculateMaxMeleeHit(entity);
    }

    private static applyEffectiveLevelBonus(baseLevel: number, bonus: number): number {
        return baseLevel + bonus + 8;
    }

    private static meleeStrengthPrayerPercent(player: Player): number {
        const ruinous = PrayerHandler.ruinousBoost(player, "strength");
        if (ruinous !== 100) return ruinous;
        let percent = 100;
        if (PrayerHandler.isActivated(player, PrayerHandler.BURST_OF_STRENGTH)) {
            percent = 105;
        } else if (PrayerHandler.isActivated(player, PrayerHandler.SUPERHUMAN_STRENGTH)) {
            percent = 110;
        } else if (PrayerHandler.isActivated(player, PrayerHandler.ULTIMATE_STRENGTH)) {
            percent = 115;
        } else if (PrayerHandler.isActivated(player, PrayerHandler.CHIVALRY)) {
            percent = 118;
        } else if (PrayerHandler.isActivated(player, PrayerHandler.PIETY)) {
            percent = 123;
        } else if (PrayerHandler.isActivated(player, PrayerHandler.ZEAL)) {
            percent = 128; // Wiki: Zeal
        }
        return DamageFormulas.publishPrayerPercent(player, "melee-strength", percent);
    }

    private static rangedStrengthPrayerPercent(player: Player): number {
        const ruinous = PrayerHandler.ruinousBoost(player, "rangedStrength");
        if (ruinous !== 100) return ruinous;
        let percent = 100;
        if (PrayerHandler.isActivated(player, PrayerHandler.SHARP_EYE)) {
            percent = 105;
        } else if (PrayerHandler.isActivated(player, PrayerHandler.HAWK_EYE)) {
            percent = 110;
        } else if (PrayerHandler.isActivated(player, PrayerHandler.EAGLE_EYE)) {
            percent = PrayerHandler.deadeyeActive(player) ? 118 : 115; // Wiki: Deadeye
        } else if (PrayerHandler.isActivated(player, PrayerHandler.RIGOUR)) {
            percent = 123;
        }
        return DamageFormulas.publishPrayerPercent(player, "ranged-strength", percent);
    }

    private static effectiveStrengthLevel(player: Player, visibleLevelMultiplier?: number): number {
        const prayerAdjusted = DamageFormulas.scalePercent(
            DamageFormulas.applyVisibleLevelMultiplier(
                player.getSkillManager().getCurrentLevel(Skill.STRENGTH),
                visibleLevelMultiplier
            ),
            applyMeleeStrengthPercentModifiers(player, DamageFormulas.meleeStrengthPrayerPercent(player))
        );

        let styleBonus = 0;
        let fightStyle = player.getFightType().getStyle();
        if (fightStyle == FightStyle.AGGRESSIVE)
            styleBonus = 3;
        else if (fightStyle == FightStyle.CONTROLLED)
            styleBonus = 1;

        let effectiveLevel = DamageFormulas.applyEffectiveLevelBonus(prayerAdjusted, styleBonus);

        return applyCombatEffectiveLevelModifiers(player, effectiveLevel, { combatType: CombatType.MELEE, purpose: "damage" });
    }

    public static calculateMaxMeleeHit(entity: Mobile, includeSpecial?: boolean): number {
        let maxHit: number;
        if (entity.isPlayer()) {
            let player = entity.getAsPlayer();
            const special = getPlayerCombatSpecial(player);
            const previewTraits = includeSpecial === true && special?.getCombatMethod().type() === CombatType.MELEE
                ? special.getTraitsFor(player) : null;
            const traits = includeSpecial === false ? null : previewTraits ?? CombatSpecial.activeTraitsFor(entity);
            const strengthBonus = applyMeleeStrengthBonusModifiers(player, player.getBonusManager().getOtherBonus()[BonusManager.STRENGTH]);
            maxHit = DamageFormulas.scaleRatio(
                DamageFormulas.effectiveStrengthLevel(player, traits?.strengthLevelMultiplier) * (strengthBonus + 64) + 320,
                1,
                640
            );

            const specialApplies =
                traits != null ||
                ((includeSpecial ?? player.isSpecialActivated()) &&
                    special?.getCombatMethod().type() === CombatType.MELEE);
            if (specialApplies) {
                maxHit = traits?.maxHitOverride !== undefined
                    ? Math.floor(traits.maxHitOverride)
                    : DamageFormulas.applyDamageMultiplierTraits(
                        maxHit,
                        traits,
                        special?.getStrengthMultiplier?.() ?? 1
                    );
            }

        } else {
            maxHit = entity.getAsNpc().getCurrentMaxHit(CombatType.MELEE);
        }
        const adjusted = applyMeleeHitModifiers(entity, maxHit);
        return Math.floor(adjusted);
    }

    public static getMagicMaxhit(c: Mobile, spellOverride?: CombatSpell | null, targetOverride?: Mobile): number {
        return DamageFormulas.getMagicHitBounds(c, spellOverride, targetOverride).maximum;
    }

    public static getMagicHitBounds(c: Mobile, spellOverride?: CombatSpell | null, targetOverride?: Mobile): { minimum: number; maximum: number } {
        let maxHit = 0;
        const spell = spellOverride ?? c.getCombat().getSelectedSpell();
        const declaredMaximum = spell?.maximumHit();

        // Non-damaging spells must stay harmless through flat damage bonuses too.
        if (declaredMaximum === 0) return { minimum: 0, maximum: 0 };
        if (Number.isFinite(declaredMaximum) && declaredMaximum > 0) {
            maxHit = declaredMaximum;
        } else if (c.isNpc()) {
            maxHit = c.getAsNpc().getCurrentMaxHit(CombatType.MAGIC);
        } else {
            maxHit = 1;
        }

        // Generic stages retain the actual spell override and original base.
        // Gameplay additions/multipliers belong to registered plugin handlers.
        const target = targetOverride ?? c.getCombat().getTarget();
        const context = Spell.getCalculationContext(c, spell);
        const baseRequest = { attacker: c, target, spell, context, originalMaxHit: maxHit, maxHit };
        PluginManager.emitCustomEvent("combat:magic-base-max-hit", baseRequest);
        if (Number.isFinite(baseRequest.maxHit) && baseRequest.maxHit >= 0) maxHit = Math.floor(baseRequest.maxHit);
        const CombatSpells = getCombatSpells();
        maxHit = CombatSpells.applyChargeMaxHit(c, maxHit, spell);
        const baseMaxHit = maxHit;

        maxHit = DamageFormulas.applyMagicDamageBonus(c, maxHit, spell);

        const demonbaneMultiplier = (spell as any)?.demonbaneDamageMultiplier?.(c);
        if (typeof demonbaneMultiplier === "number") {
            maxHit = DamageFormulas.scaleSpecial(maxHit, demonbaneMultiplier);
        }

        maxHit = Math.floor(applyMagicHitModifiers(c, maxHit));
        const request = { attacker: c, target, spell, context, baseMaxHit, maxHit };
        PluginManager.emitCustomEvent("combat:magic-max-hit", request);
        maxHit = Number.isFinite(request.maxHit) && request.maxHit >= 0 ? Math.floor(request.maxHit) : maxHit;
        const bounds = { attacker: c, target, spell, context, baseMaxHit, maxHit, minHit: 0 };
        PluginManager.emitCustomEvent("combat:magic-hit-bounds", bounds);
        const maximum = Number.isFinite(bounds.maxHit) && bounds.maxHit >= 0 ? Math.floor(bounds.maxHit) : maxHit;
        const minimum = Number.isFinite(bounds.minHit) && bounds.minHit >= 0 ? Math.min(maximum, Math.floor(bounds.minHit)) : 0;
        return { minimum, maximum };
    }

    public static getVolatileNightmareStaffBaseMaxHit(player: Player): number {
        return Math.min(
            Math.floor((player.getSkillManager().getCurrentLevel(Skill.MAGIC) * 263) / 449 + 1),
            58
        );
    }

    /**
     * Visible-Magic special base: min(configured, floor(configured*visibleMagic/99 + 1)),
     * before magic-damage bonuses. Mirrors the upstream evaluator.
     */
    private static visibleMagicBaseMaxHit(player: Player, baseMaxHit: number): number {
        const base = Math.max(0, Math.floor(baseMaxHit));
        if (base <= 0) {
            return 0;
        }
        const visibleMagic = player.getSkillManager().getCurrentLevel(Skill.MAGIC);
        return Math.min(base, Math.floor((base * visibleMagic) / 99 + 1));
    }

    public static calculateMaxMagicHit(entity: Mobile, spellOverride?: CombatSpell | null, includeSpecial?: boolean): number {
        if (entity.isPlayer()) {
            const player = entity.getAsPlayer();
            const traits = CombatSpecial.activeTraitsFor(entity);
            if (traits) {
                if (traits.maximumHitSource === SpecialAttackMaximumHitSource.VisibleMagic) {
                    return DamageFormulas.applyMagicDamageBonus(
                        player,
                        DamageFormulas.visibleMagicBaseMaxHit(player, traits.visibleMagicMaximumHit ?? 0)
                    );
                }
                if (traits.maxHitOverride !== undefined) {
                    return Math.floor(traits.maxHitOverride);
                }
            }
            const special = getPlayerCombatSpecial(player);
            const weaponId = player.getEquipment().getWeapon().getId();
            const ItemIdentifiers = getItemIdentifiers();
            if (
                (includeSpecial ?? player.isSpecialActivated()) &&
                special?.getCombatMethod().type() === CombatType.MAGIC &&
                weaponId === ItemIdentifiers.VOLATILE_NIGHTMARE_STAFF
            ) {
                return DamageFormulas.applyMagicDamageBonus(
                    player,
                    DamageFormulas.getVolatileNightmareStaffBaseMaxHit(player)
                );
            }
        }

        return DamageFormulas.getMagicMaxhit(entity, spellOverride);
    }

    private static effectiveRangedStrength(player: Player, visibleLevelMultiplier?: number, damageSkill = Skill.RANGED, styleBonusApplies = true): number {
        const prayerAdjusted = DamageFormulas.scalePercent(
            DamageFormulas.applyVisibleLevelMultiplier(
                player.getSkillManager().getCurrentLevel(damageSkill),
                visibleLevelMultiplier
            ),
            DamageFormulas.rangedStrengthPrayerPercent(player)
        );

        let styleBonus = 0;
        let fightStyle = player.getFightType().getStyle();
        if (styleBonusApplies && fightStyle == FightStyle.ACCURATE)
            styleBonus = 3;

        let effectiveLevel = DamageFormulas.applyEffectiveLevelBonus(prayerAdjusted, styleBonus);

        effectiveLevel = applyCombatEffectiveLevelModifiers(player, effectiveLevel, { combatType: CombatType.RANGED, purpose: "damage" });

        // if (dragonHunter(input))
        // rngStrength = (int) (rngStrength * 1.3f);
        return effectiveLevel;
    }

    /**
     * A ranged max hit with a strength bonus given in place of the worn one: a boat cannon adds
     * its own and its cannonball's to the gear it counts (Wiki: Boat combat). Prayers and set
     * effects apply as usual; the attack style doesn't (the cannon has none, and the Wiki's
     * formula has no style term), nor do specials.
     */
    public static rangedMaxHitWithStrength(player: Player, strengthBonus: number): number {
        const maxHit = DamageFormulas.scaleRatio(
            DamageFormulas.effectiveRangedStrength(player, undefined, Skill.RANGED, false) * (strengthBonus + 64) + 320,
            1,
            640
        );
        return Math.floor(applyRangedHitModifiers(player, maxHit));
    }

    private static maximumRangeHitDpsCalc(player: Player, includeSpecial?: boolean) {
        const traits = CombatSpecial.activeTraitsFor(player);
        const meleeStrength = WeaponProfiles.usesMeleeStrength(player);
        const strengthType = meleeStrength ? BonusManager.STRENGTH : BonusManager.RANGED_STRENGTH;
        let strengthBonus = player.getBonusManager().getOtherBonus()[strengthType];
        let maxHit = DamageFormulas.scaleRatio(
            DamageFormulas.effectiveRangedStrength(player, traits?.strengthLevelMultiplier, meleeStrength ? Skill.STRENGTH : Skill.RANGED) * (strengthBonus + 64) + 320,
            1,
            640
        );

        const special = getPlayerCombatSpecial(player);
        const useSpecial = includeSpecial ?? player.isSpecialActivated();
        const specialApplies =
            traits != null ||
            (useSpecial && special != null && special.getCombatMethod().type() == CombatType.RANGED);
        if (specialApplies) {
            maxHit = traits?.maxHitOverride !== undefined
                ? Math.floor(traits.maxHitOverride)
                : DamageFormulas.applyDamageMultiplierTraits(
                    maxHit,
                    traits,
                    special?.getStrengthMultiplier?.() ?? 1
                );
        }

        return Math.floor(applyRangedHitModifiers(player, maxHit));
    }

    /**
    Calculates the maximum ranged hit for the argued entity without
    taking the victim into consideration.
    @param entity the entity to calculate the maximum hit for.
    @return the maximum ranged hit that this entity can deal.
    */
    public static calculateMaxRangedHit(entity: Mobile, includeSpecial?: boolean) {
        if (entity.isNpc()) {
            let npc = entity as unknown as NPC;
            return npc.getCurrentMaxHit(CombatType.RANGED);
        }

        let player = entity as Player;

        return DamageFormulas.maximumRangeHitDpsCalc(player, includeSpecial);
    }

    /** `spell` is the spell whose max hit this is, for bonuses that only some spells get. */
    public static applyMagicDamageBonus(entity: Mobile, maxHit: number, spell?: CombatSpell | null): number {
        if (!entity.isPlayer()) {
            return maxHit;
        }

        const player = entity.getAsPlayer();
        const equipmentPermille = Math.round(
            (player.getBonusManager().getOtherBonus()[BonusManager.MAGIC_STRENGTH] ?? 0) * 10
        );
        const prayerPermille = DamageFormulas.magicDamagePrayerPermille(player);

        const bonusPermille = applyMagicDamageBonusModifiers(
            player,
            equipmentPermille + prayerPermille,
            spell ?? undefined
        );
        return DamageFormulas.scaleRatio(maxHit, 1000 + bonusPermille, 1000);
    }

    private static magicDamagePrayerPermille(player: Player): number {
        const ruinous = PrayerHandler.ruinousBoost(player, "magicDamage");
        if (ruinous !== 0) return ruinous;
        let permille = 0;
        if (PrayerHandler.isActivated(player, PrayerHandler.AUGURY)) {
            permille = 40;
        } else if (PrayerHandler.isActivated(player, PrayerHandler.MYSTIC_MIGHT)) {
            permille = PrayerHandler.mysticVigourActive(player) ? 30 : 20; // Wiki: Mystic Vigour +3%
        } else if (PrayerHandler.isActivated(player, PrayerHandler.MYSTIC_LORE)) {
            permille = 10;
        }
        return DamageFormulas.publishPrayerPercent(player, "magic-damage", permille);
    }

    /** A prayer book other than the standard one answers `prayer:combat-percent` with its own percent. */
    private static publishPrayerPercent(player: Player, kind: string, percent: number): number {
        const request = { player, kind, percent };
        PluginManager.emitCustomEvent("prayer:combat-percent", request);
        const next = Number(request.percent);
        return Number.isFinite(next) ? next : percent;
    }

}
