import { WeaponProfiles } from "../WeaponProfile";
import { PrayerHandler } from "../../../content/PrayerHandler";
import { CombatType } from "../CombatType";
import { FightStyle } from '../FightStyle';
import { Misc } from "../../../../util/Misc";
import { Mobile } from "../../../entity/impl/Mobile";
import { BonusManager } from "../../../model/equipment/BonusManager";
import { Skill } from "../../../model/Skill";
import { withHitVictim, hitVictimOf, hitTargetOf, applyCombatEffectiveLevelModifiers, applyMeleeAttackAccuracyModifiers, applyRangedAttackAccuracyModifiers, applyMagicAttackAccuracyModifiers, applyMagicAccuracyPercentModifiers, applyMeleeDefenseModifiers, applyRangedDefenseModifiers, applyMagicDefenseModifiers } from "../EquipmentEffects";
import type { Player } from '../../../entity/impl/player/Player';
import { World } from "../../../World";
import { PluginManager } from "../../../../plugins/PluginManager";
import { CombatSpecial } from "../CombatSpecial";
import { resolveSpecialAttackType, WeaponSpecialTraits } from "../WeaponSpecialTraits";
import { Spell } from "../magic/Spell";
import type { CombatSpell } from "../magic/CombatSpell";

type RollCacheEntry = {
    cycle: number;
    defenceLevel: number;
    npcLevels?: string;
    /** The victim the attacker's rolls were built against; target-sensitive modifiers change them. */
    victim?: Mobile | null;
    effectiveAttackLevel?: number;
    effectiveDefenseLevel?: number;
    effectiveRangedAttack?: number;
    effectiveMagicLevel?: number;
    attackMeleeRoll?: number;
    attackRangedRoll?: number;
    attackMagicRoll?: number;
    /** The spell attackMagicRoll was worked out for: some worn bonuses count for one spell only. */
    attackMagicSpell?: CombatSpell | null;
    defenseRangedRolls?: Map<string, number>;
    defenseMagicRoll?: number;
    defenseMeleeRolls?: Map<number, number>;
};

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

export class AccuracyFormulasDpsCalc {
    private static readonly rollCache = new WeakMap<Mobile, RollCacheEntry>();

    private static scaleRatio(value: number, numerator: number, denominator: number): number {
        return Math.floor((value * numerator) / denominator);
    }

    private static scalePercent(value: number, percent: number): number {
        return AccuracyFormulasDpsCalc.scaleRatio(value, percent, 100);
    }

    private static scaleSpecial(value: number, multiplier: number): number {
        return AccuracyFormulasDpsCalc.scaleRatio(value, Math.round(multiplier * 1000), 1000);
    }

    private static getRollCache(entity: Mobile): RollCacheEntry {
        const cycle = World.getProcessCycle();
        const defenceLevel = entity.isNpc() ? entity.getAsNpc().getDefenceLevel()
            : entity.getAsPlayer().getSkillManager().getCurrentLevel(Skill.DEFENCE);
        const npcLevels = entity.isNpc() ? [Skill.ATTACK, Skill.RANGED, Skill.MAGIC]
            .map((skill) => entity.getAsNpc().getCurrentLevel(skill)).join(",") : undefined;
        const victim = hitVictimOf(entity);
        const cached = this.rollCache.get(entity);
        if (cached && cached.cycle === cycle && cached.defenceLevel === defenceLevel && cached.npcLevels === npcLevels && cached.victim === victim) {
            return cached;
        }
        const next: RollCacheEntry = { cycle, defenceLevel, npcLevels, victim, defenseMeleeRolls: new Map<number, number>() };
        this.rollCache.set(entity, next);
        return next;
    }

    /** Forgets a dead entity's cached effective levels and rolls before it respawns. */
    public static clearRollCache(entity: Mobile): void {
        this.rollCache.delete(entity);
    }

    static randomFloat() {
        return Math.random();
    }

    private static randomInclusive(max: number): number {
        return Misc.randomInclusive(0, Math.max(0, Math.floor(max)));
    }

    /**
     * NPC defence bonuses live at stats[10..14], in the same order as the
     * BonusManager.DEFENCE_* indices. NpcDefinitionLoader has always loaded them,
     * but every defence roll used to hard-code 0 for NPCs - so armoured monsters
     * defended as if naked. LostCity applies npc_combat_defencebonus the same way.
     */
    private static defenceBonus(entity: Mobile, bonusIndex: number): number {
        if (entity.isNpc()) {
            return entity.getAsNpc().getDefenceBonus(bonusIndex);
        }
        return entity.getAsPlayer().getBonusManager().getDefenceBonus()[bonusIndex] ?? 0;
    }

    /**
     * NPC accuracy bonuses: stats[5] melee, [7] magic, [9] ranged. See
     * NpcDefinition.DEFAULT_STATS for the full slot layout. These were hard-coded
     * to 0 until monsters-complete.json carried attack bonuses, which made every
     * NPC attack roll a bare `effective x 64`.
     */
    private static npcAttackBonus(entity: Mobile, slot: number): number {
        return entity.getAsNpc().getCurrentDefinition().getStats()[slot] ?? 0;
    }

    /**
     * The player defence bonus an NPC's melee hit rolls against: its one melee style among the dump's
     * attack types (NpcDefinition.getMeleeAttackStyle). No single stab, slash or crush style, or an
     * NPC without a definition, falls back to 3, the best of stab, slash and crush in defenseMeleeRoll.
     */
    private static npcMeleeBonusIndex(entity: Mobile): number {
        switch (entity.getAsNpc().getCurrentDefinition?.()?.getMeleeAttackStyle?.()) {
            case "stab":
                return BonusManager.ATTACK_STAB;
            case "slash":
                return BonusManager.ATTACK_SLASH;
            case "crush":
                return BonusManager.ATTACK_CRUSH;
            default:
                return 3;
        }
    }

    private static meleeAttackPrayerPercent(player: Player): number {
        const ruinous = PrayerHandler.ruinousBoost(player, "attack");
        if (ruinous !== 100) return ruinous;
        let percent = 100;
        if (PrayerHandler.isActivated(player, PrayerHandler.CLARITY_OF_THOUGHT)) {
            percent = 105;
        } else if (PrayerHandler.isActivated(player, PrayerHandler.IMPROVED_REFLEXES)) {
            percent = 110;
        } else if (PrayerHandler.isActivated(player, PrayerHandler.INCREDIBLE_REFLEXES)) {
            percent = 115;
        } else if (PrayerHandler.isActivated(player, PrayerHandler.CHIVALRY)) {
            percent = 115;
        } else if (PrayerHandler.isActivated(player, PrayerHandler.PIETY)) {
            percent = 120;
        } else if (PrayerHandler.isActivated(player, PrayerHandler.ZEAL)) {
            percent = 125; // Wiki: Zeal
        }
        return percent;
    }

    /**
     * Invisible Defence levels from the selected stance: Defensive and Longrange +3,
     * Controlled +1. Autocasting gives no invisible bonuses (Wiki: Combat Options).
     */
    private static defenceStanceBonus(player: Player): number {
        if (player.getCombat().getAutocastSpell() != null && player.getEquipment().hasStaffEquipped()) {
            return 0;
        }
        const fightStyle = player.getFightType().getStyle();
        if (fightStyle == FightStyle.DEFENSIVE) return 3;
        if (fightStyle == FightStyle.CONTROLLED) return 1;
        return 0;
    }

    /** A powered staff's Accurate style: a magic attack style, not a staff's melee bash. */
    private static usingPoweredStaffAccurate(player: Player): boolean {
        const fightType = player.getFightType();
        return fightType.getBonusType() === BonusManager.ATTACK_MAGIC
            && fightType.getStyle() == FightStyle.ACCURATE;
    }

    /**
     * Wiki (Deadeye, Mystic Vigour): +5% Defence, the only Defence boosts that stack with the skin
     * prayers; multiple prayers' Defence boosts add up.
     */
    private static defencePrayerPercent(player: Player): number {
        const upgradeBonus = (PrayerHandler.deadeyeActive(player) || PrayerHandler.mysticVigourActive(player)) ? 5 : 0;
        return AccuracyFormulasDpsCalc.baseDefencePrayerPercent(player) + upgradeBonus;
    }

    private static baseDefencePrayerPercent(player: Player): number {
        if (PrayerHandler.isActivated(player, PrayerHandler.THICK_SKIN)) {
            return 105;
        } else if (PrayerHandler.isActivated(player, PrayerHandler.ROCK_SKIN)) {
            return 110;
        } else if (PrayerHandler.isActivated(player, PrayerHandler.STEEL_SKIN)) {
            return 115;
        } else if (PrayerHandler.isActivated(player, PrayerHandler.CHIVALRY)) {
            return 120;
        } else if (PrayerHandler.isActivated(player, PrayerHandler.PIETY)
            || PrayerHandler.isActivated(player, PrayerHandler.ZEAL)) {
            return 125;
        } else if (PrayerHandler.isActivated(player, PrayerHandler.RIGOUR)) {
            return 125;
        } else if (PrayerHandler.isActivated(player, PrayerHandler.AUGURY)) {
            return 125;
        }
        return 100;
    }

    private static rangedAttackPrayerPercent(player: Player): number {
        const ruinous = PrayerHandler.ruinousBoost(player, "rangedAttack");
        if (ruinous !== 100) return ruinous;
        let percent = 100;
        if (PrayerHandler.isActivated(player, PrayerHandler.SHARP_EYE)) {
            percent = 105;
        } else if (PrayerHandler.isActivated(player, PrayerHandler.HAWK_EYE)) {
            percent = 110;
        } else if (PrayerHandler.isActivated(player, PrayerHandler.EAGLE_EYE)) {
            percent = PrayerHandler.deadeyeActive(player) ? 118 : 115; // Wiki: Deadeye
        } else if (PrayerHandler.isActivated(player, PrayerHandler.RIGOUR)) {
            percent = 120;
        }
        return percent;
    }

    private static magicAttackPrayerPercent(player: Player): number {
        const ruinous = PrayerHandler.ruinousBoost(player, "magicAttack");
        if (ruinous !== 100) return ruinous;
        let percent = 100;
        if (PrayerHandler.isActivated(player, PrayerHandler.MYSTIC_WILL)) {
            percent = 105;
        } else if (PrayerHandler.isActivated(player, PrayerHandler.MYSTIC_LORE)) {
            percent = 110;
        } else if (PrayerHandler.isActivated(player, PrayerHandler.MYSTIC_MIGHT)) {
            percent = PrayerHandler.mysticVigourActive(player) ? 118 : 115; // Wiki: Mystic Vigour
        } else if (PrayerHandler.isActivated(player, PrayerHandler.AUGURY)) {
            percent = 125;
        }
        return percent;
    }

    /**
     * Applies a special's accuracy traits to a completed attack roll. Falls back
     * to the legacy per-weapon `accuracyMultiplier` when no traits are declared,
     * so existing specials are unaffected.
     */
    private static applyAccuracyTraits(
        attRoll: number,
        entity: Mobile,
        combatType: CombatType,
        traits: WeaponSpecialTraits | null
    ): number {
        if (!entity.isPlayer()) {
            return attRoll;
        }
        const player = entity.getAsPlayer();
        const special = getPlayerCombatSpecial(player);
        if (special == null || !player.isSpecialActivated()) {
            return attRoll;
        }
        if (traits == null && special.getCombatMethod().type() !== combatType) {
            return attRoll;
        }
        const stages = traits?.accuracyMultiplierStages;
        if (stages && stages.length > 0) {
            return stages.reduce((roll, multiplier) => Math.floor(roll * multiplier), attRoll);
        }
        const multiplier = traits?.accuracyMultiplier ?? special.getAccuracyMultiplier();
        return AccuracyFormulasDpsCalc.scaleSpecial(attRoll, multiplier);
    }

    /**
     * Resolves the attacker and target rolls for an attack, honouring special traits.
     *
     * `defenceType` is the per-method override used by attacks that roll one
     * style's accuracy against another style's defence (Kree'arra's ranged
     * magic); special traits still win over it when declared.
     *
     * Preview keeps the shared gear/prayer/level formulas but skips hit-time plugin hooks.
     * Those hooks may roll procs, emit chat or consume encounter state even without a hit.
     */
    public static specialRolls(
        entity: any,
        enemy: any,
        style: any,
        defenceType?: CombatType,
        rangedDefenceType?: "light" | "standard" | "heavy",
        projectedDefenceLevel?: number,
        preview = false
    ): { attack: number; defence: number } | null {
        const traits: WeaponSpecialTraits | null = CombatSpecial.activeTraitsFor(entity);
        const attackStyle = resolveSpecialAttackType(traits?.rollAttackType) ?? style;
        const defenceStyle = resolveSpecialAttackType(traits?.defenceRollAttackType) ?? defenceType ?? attackStyle;

        const attackRoll = (): number | null => {
            if (attackStyle === CombatType.MELEE) {
                return AccuracyFormulasDpsCalc.attackMeleeRoll(entity);
            } else if (attackStyle === CombatType.RANGED) {
                const roll = AccuracyFormulasDpsCalc.attackRangedRoll(entity);
                return preview ? roll : PluginManager.modifyRangedAttackRoll(entity, enemy, roll);
            } else if (attackStyle === CombatType.MAGIC) {
                return AccuracyFormulasDpsCalc.attackMagicRoll(entity, enemy, preview);
            }
            return null;
        };
        // Target-sensitive gear checks the hit's own victim, not the attacker's primary target.
        const rolledAttack = withHitVictim(entity, enemy, attackRoll);
        if (rolledAttack === null) {
            return null;
        }
        let attRoll: number = rolledAttack;

        let defRoll: number;
        if (defenceStyle === CombatType.MELEE) {
            const meleeIndex = traits?.meleeAttackBonusIndex
                ?? (entity.isNpc() ? AccuracyFormulasDpsCalc.npcMeleeBonusIndex(entity) : entity.getAsPlayer().getFightType().getBonusType());
            const defenceIndex = traits?.meleeDefenceBonusIndex ?? meleeIndex;
            defRoll = AccuracyFormulasDpsCalc.defenseMeleeRoll(enemy, defenceIndex);
        } else if (defenceStyle === CombatType.RANGED) {
            defRoll = AccuracyFormulasDpsCalc.defenseRangedRoll(
                enemy,
                rangedDefenceType ?? (entity.isPlayer() ? WeaponProfiles.ranged(entity.getAsPlayer()).rangedDefenceType : undefined),
                projectedDefenceLevel
            );
        } else {
            defRoll = AccuracyFormulasDpsCalc.defenseMagicRoll(enemy);
        }

        if (traits?.defenceRollMultiplier !== undefined) {
            defRoll = Math.floor(defRoll * traits.defenceRollMultiplier);
        }
        if (entity.isNpc()) {
            attRoll = Math.floor(attRoll * entity.getAsNpc().getRollFactor());
        }
        if (enemy.isNpc()) {
            defRoll = Math.floor(defRoll * enemy.getAsNpc().getDefenceRollFactor());
        }
        if (!preview && attackStyle === CombatType.MAGIC && defenceStyle === CombatType.MAGIC) {
            defRoll = AccuracyFormulasDpsCalc.magicDefenceRollEvent(entity, enemy, defRoll);
        }

        const defenceRequest = { attacker: entity, target: enemy, combatType: defenceStyle, defenceRoll: defRoll };
        if (!preview) PluginManager.emitCustomEvent("combat:defence-roll", defenceRequest);
        if (Number.isFinite(defenceRequest.defenceRoll) && defenceRequest.defenceRoll >= 0) {
            defRoll = Math.floor(defenceRequest.defenceRoll);
        }
        attRoll = Math.floor(attRoll * AccuracyFormulasDpsCalc.scopedAccuracyScale);

        return { attack: attRoll, defence: defRoll };
    }

    /**
     * Lets plugins change a magic attack's defence roll (combat:magic-defence-roll: attacker, target,
     * spell, defenceRoll), after the target's gear and defence factor are settled.
     */
    private static magicDefenceRollEvent(entity: any, enemy: any, defenceRoll: number): number {
        const request = { attacker: entity, target: enemy, spell: entity.getCombat?.()?.getSelectedSpell?.(), defenceRoll };
        PluginManager.emitCustomEvent("combat:magic-defence-roll", request);
        return Number.isFinite(request.defenceRoll) && request.defenceRoll >= 0 ? Math.floor(request.defenceRoll) : defenceRoll;
    }

    private static scopedAccuracyScale = 1;

    /** Runs `build` with every accuracy roll's attack roll scaled (halberd Sweep's reduced second hit). */
    public static withAccuracyScale<T>(scale: number, build: () => T): T {
        const previous = AccuracyFormulasDpsCalc.scopedAccuracyScale;
        AccuracyFormulasDpsCalc.scopedAccuracyScale = scale;
        try {
            return build();
        } finally {
            AccuracyFormulasDpsCalc.scopedAccuracyScale = previous;
        }
    }

    public static rollAccuracy(entity: any, enemy: any, style: any, defenceType?: CombatType, rangedDefenceType?: "light" | "standard" | "heavy", projectedDefenceLevel?: number) {
        const rolls = AccuracyFormulasDpsCalc.specialRolls(entity, enemy, style, defenceType, rangedDefenceType, projectedDefenceLevel);
        if (rolls == null) {
            return false;
        }
        const attackRolled = this.randomInclusive(rolls.attack);
        const defenceRolled = this.randomInclusive(rolls.defence);
        // Plugins may grant a further roll by changing `accurate` (combat:accuracy-rolled).
        const rolled = { attacker: entity, target: enemy, combatType: style, attack: rolls.attack, defence: rolls.defence, attackRolled, defenceRolled, accurate: attackRolled > defenceRolled };
        PluginManager.emitCustomEvent("combat:accuracy-rolled", rolled);
        return rolled.accurate === true;
    }

    /** Number of successful independent accuracy rolls out of `count`. */
    public static rollAccuracyCount(entity: any, enemy: any, style: any, count: number, defenceType?: CombatType, projectedDefenceLevel?: number): number {
        let successful = 0;
        for (let roll = 0; roll < Math.max(0, Math.trunc(count)); roll++) {
            if (AccuracyFormulasDpsCalc.rollAccuracy(entity, enemy, style, defenceType, undefined, projectedDefenceLevel)) {
                successful++;
            }
        }
        return successful;
    }

    /**
     * Single fixed-percentage accuracy roll used by execute-window specials:
     * the attack roll is scaled, then compared deterministically to the defence roll.
     */
    public static rollFixedAccuracy(entity: any, enemy: any, style: any, multiplier: number, defenceType?: CombatType, projectedDefenceLevel?: number): boolean {
        const rolls = AccuracyFormulasDpsCalc.specialRolls(entity, enemy, style, defenceType, undefined, projectedDefenceLevel);
        if (rolls == null) {
            return false;
        }
        const attack = Math.max(0, Math.floor(rolls.attack * multiplier));
        const defence = Math.max(0, Math.floor(rolls.defence));
        if (attack >= defence) {
            return true;
        }
        return Math.random() < (attack + 1) / (defence + 1);
    }

    public static hitChance(attRoll: number, defRoll: number) {

        if (attRoll > defRoll) {
            return 1 - ((defRoll + 2) / (2 * (attRoll + 1)));
        } else {
            return attRoll / (2 * (defRoll + 1));
        }
    }

    public static effectiveAttackLevel(entity: Mobile) {
        const cache = this.getRollCache(entity);
        if (cache.effectiveAttackLevel != null) {
            return cache.effectiveAttackLevel;
        }
        if (entity.isNpc()) {
            const att = entity.getAsNpc().getCurrentLevel(Skill.ATTACK) + 9;
            cache.effectiveAttackLevel = att;
            return att;
        }

        let player = entity.getAsPlayer();
        const traits = CombatSpecial.activeTraitsFor(entity);
        let visibleAttack = player.getSkillManager().getCurrentLevel(Skill.ATTACK);
        if (traits?.attackLevelMultiplier !== undefined) {
            visibleAttack = Math.floor(visibleAttack * traits.attackLevelMultiplier);
        }
        let att = AccuracyFormulasDpsCalc.scalePercent(
            visibleAttack,
            AccuracyFormulasDpsCalc.meleeAttackPrayerPercent(player)
        );

        let fightStyle = player.getFightType().getStyle();
        if (fightStyle == FightStyle.ACCURATE)
            att += 3;
        else if (fightStyle == FightStyle.CONTROLLED)
            att += 1;
        att += 8;

        att = applyCombatEffectiveLevelModifiers(entity, att, { combatType: CombatType.MELEE, purpose: "accuracy" });

        cache.effectiveAttackLevel = att;
        return att;
    }

    public static attackMeleeRoll(entity: Mobile) {
        const cache = this.getRollCache(entity);
        if (cache.attackMeleeRoll != null) {
            return cache.attackMeleeRoll;
        }
        let attRoll = AccuracyFormulasDpsCalc.effectiveAttackLevel(entity);

        if (entity.isNpc()) {
            // NPCs have a single melee accuracy bonus, not per-style ones.
            attRoll *= AccuracyFormulasDpsCalc.npcAttackBonus(entity, 5) + 64;
            cache.attackMeleeRoll = Math.floor(attRoll);
            return cache.attackMeleeRoll;
        }

        let player = entity.getAsPlayer();

        let attStab = player.getBonusManager().getAttackBonus()[BonusManager.ATTACK_STAB];
        let attSlash = player.getBonusManager().getAttackBonus()[BonusManager.ATTACK_SLASH];
        let attCrush = player.getBonusManager().getAttackBonus()[BonusManager.ATTACK_CRUSH];

        const traits = CombatSpecial.activeTraitsFor(entity);
        const bonusType = traits?.meleeAttackBonusIndex ?? player.getFightType().getBonusType();
        switch (bonusType) {
            case BonusManager.ATTACK_STAB:
                attRoll *= attStab + 64;
                break;
            case BonusManager.ATTACK_SLASH:
                attRoll *= attSlash + 64;
                break;
            case BonusManager.ATTACK_CRUSH:
                attRoll *= attCrush + 64;
                break;
            default:
                let maxAtt = Math.max(attStab, Math.max(attCrush, attSlash));
                attRoll *= maxAtt + 64;
        }

        // Gear bonuses (salve, slayer helm, ...) scale the finished roll (Wiki DPS calculator).
        attRoll = Math.floor(applyMeleeAttackAccuracyModifiers(player, attRoll));
        attRoll = AccuracyFormulasDpsCalc.applyAccuracyTraits(attRoll, entity, CombatType.MELEE, traits);

        cache.attackMeleeRoll = Math.floor(attRoll);
        return cache.attackMeleeRoll;
    }

    public static effectiveDefenseLevel(enemy: Mobile) {
        const cache = this.getRollCache(enemy);
        if (cache.effectiveDefenseLevel != null) {
            return cache.effectiveDefenseLevel;
        }
        if (enemy.isNpc()) {
            cache.effectiveDefenseLevel = cache.defenceLevel + 9;
            return cache.effectiveDefenseLevel;
        }

        let player = enemy.getAsPlayer();
        let def = AccuracyFormulasDpsCalc.scalePercent(
            player.getSkillManager().getCurrentLevel(Skill.DEFENCE),
            AccuracyFormulasDpsCalc.defencePrayerPercent(player)
        );

        def += AccuracyFormulasDpsCalc.defenceStanceBonus(player) + 8;

        def = Math.floor(applyMeleeDefenseModifiers(player, def));

        cache.effectiveDefenseLevel = def;
        return def;
    }

    private static calcDefenseMeleeRoll(entity: Mobile, enemy: Mobile) {
        let bonusType = (entity.isNpc() ? 3 /* Default case */ : entity.getAsPlayer().getFightType().getBonusType());

        return AccuracyFormulasDpsCalc.defenseMeleeRoll(enemy, bonusType);
    }

    public static defenseMeleeRoll(enemy: Mobile, bonusType: number) {
        const cache = this.getRollCache(enemy);
        const cachedRoll = cache.defenseMeleeRolls?.get(bonusType);
        if (cachedRoll != null) {
            return cachedRoll;
        }
        let defLevel = AccuracyFormulasDpsCalc.effectiveDefenseLevel(enemy);

        let defStab = AccuracyFormulasDpsCalc.defenceBonus(enemy, BonusManager.DEFENCE_STAB);
        let defSlash = AccuracyFormulasDpsCalc.defenceBonus(enemy, BonusManager.DEFENCE_SLASH);
        let defCrush = AccuracyFormulasDpsCalc.defenceBonus(enemy, BonusManager.DEFENCE_CRUSH);

        switch (bonusType) {
            case BonusManager.ATTACK_STAB:
                defLevel *= defStab + 64;
                break;
            case BonusManager.ATTACK_SLASH:
                defLevel *= defSlash + 64;
                break;
            case BonusManager.ATTACK_CRUSH:
                defLevel *= defCrush + 64;
                break;
            default:
                let maxDef = Math.max(defStab, Math.max(defCrush, defSlash));
                defLevel *= maxDef + 64;
        }

        const resolved = Math.floor(defLevel);
        cache.defenseMeleeRolls?.set(bonusType, resolved);
        return resolved;
    }

    // Ranged
    /**
     * The effective Defence level for a projected current level: NPCs use current Defence + 9,
     * exactly as effectiveDefenseLevel does. Used with a pure NPC level preview so a pending
     * drain can shape a later hit without applying the drain early.
     */
    public static projectedEffectiveDefenceLevel(enemy: Mobile, currentDefenceLevel: number): number {
        if (enemy.isNpc()) return Math.max(0, Math.floor(currentDefenceLevel)) + 9;
        return AccuracyFormulasDpsCalc.effectiveDefenseLevel(enemy);
    }

    public static defenseRangedRoll(
        enemy: Mobile,
        type: "light" | "standard" | "heavy" = "standard",
        projectedDefenceLevel?: number
    ) {
        const cache = this.getRollCache(enemy);
        const cached = cache.defenseRangedRolls?.get(type);
        if (projectedDefenceLevel === undefined && cached != null) return cached;
        let defLevel = projectedDefenceLevel !== undefined
            ? Math.max(0, Math.floor(projectedDefenceLevel))
            : AccuracyFormulasDpsCalc.effectiveDefenseLevel(enemy);

        const defRange = enemy.isNpc()
            ? enemy.getAsNpc().getDefenceBonus(BonusManager.DEFENCE_RANGE, type)
            : AccuracyFormulasDpsCalc.defenceBonus(enemy, BonusManager.DEFENCE_RANGE);

        defLevel = applyRangedDefenseModifiers(enemy, defLevel);
        defLevel *= defRange + 64;

        const resolved = Math.floor(defLevel);
        if (projectedDefenceLevel === undefined) {
            (cache.defenseRangedRolls ??= new Map()).set(type, resolved);
        }
        return resolved;
    }

    private static effectiveRangedAttack(entity: Mobile) {
        const cache = this.getRollCache(entity);
        if (cache.effectiveRangedAttack != null) {
            return cache.effectiveRangedAttack;
        }
        if (entity.isNpc()) {
            // Prayer bonuses don't apply to NPCs (yet)
            cache.effectiveRangedAttack = entity.getAsNpc().getCurrentLevel(Skill.RANGED) + 9;
            return cache.effectiveRangedAttack;
        }

        cache.effectiveRangedAttack = AccuracyFormulasDpsCalc.playerEffectiveRangedAttack(entity.getAsPlayer(), true);
        return cache.effectiveRangedAttack;
    }

    /** A player's effective Ranged attack level; `styleBonus` adds Accurate's +3 (a boat cannon has no style). */
    private static playerEffectiveRangedAttack(player: Player, styleBonus: boolean): number {
        let rngStrength = AccuracyFormulasDpsCalc.scalePercent(
            player.getSkillManager().getCurrentLevel(Skill.RANGED),
            AccuracyFormulasDpsCalc.rangedAttackPrayerPercent(player)
        );

        let fightStyle = player.getFightType().getStyle();
        if (styleBonus && fightStyle == FightStyle.ACCURATE)
            rngStrength += 3;
        rngStrength += 8;

        rngStrength = applyCombatEffectiveLevelModifiers(player, rngStrength, { combatType: CombatType.RANGED, purpose: "accuracy" });

        //    if (dragonHunter(input))
        //        rngStrength =
        return rngStrength;
    }

    /**
     * A player's ranged attack roll with an accuracy bonus given in place of the worn one (a boat
     * cannon's, its cannonball's and the gear it counts). Prayers and set effects apply; the
     * attack style doesn't, as a cannon has none (Wiki, Boat combat: the roll's formula has no style term).
     */
    public static rangedAttackRollWithBonus(player: Mobile, accuracyBonus: number): number {
        const roll = AccuracyFormulasDpsCalc.playerEffectiveRangedAttack(player.getAsPlayer(), false) * (accuracyBonus + 64);
        return Math.floor(applyRangedAttackAccuracyModifiers(player, roll));
    }

    public static attackRangedRoll(entity: Mobile) {
        const cache = this.getRollCache(entity);
        if (cache.attackRangedRoll != null) {
            return cache.attackRangedRoll;
        }
        let accuracyBonus = (entity.isNpc()
            ? AccuracyFormulasDpsCalc.npcAttackBonus(entity, 9)
            : entity.getAsPlayer().getBonusManager().getAttackBonus()[BonusManager.ATTACK_RANGE]);

        let attRoll = AccuracyFormulasDpsCalc.effectiveRangedAttack(entity);

        attRoll *= (accuracyBonus + 64);
        if (entity.isPlayer()) {
            attRoll = Math.floor(applyRangedAttackAccuracyModifiers(entity, attRoll));
        }

        attRoll = AccuracyFormulasDpsCalc.applyAccuracyTraits(
            attRoll,
            entity,
            CombatType.RANGED,
            CombatSpecial.activeTraitsFor(entity)
        );

        cache.attackRangedRoll = Math.floor(attRoll);
        return cache.attackRangedRoll;
    }

    private static effectiveMagicLevel(entity: Mobile) {
        const cache = this.getRollCache(entity);
        if (cache.effectiveMagicLevel != null) {
            return cache.effectiveMagicLevel;
        }
        if (entity.isNpc()) {
            // Prayer bonuses don't apply to NPCs (yet)
            const mag = entity.getAsNpc().getCurrentLevel(Skill.MAGIC) + 9;
            cache.effectiveMagicLevel = mag;
            return mag;
        }

        let player = entity.getAsPlayer();
        let mag = AccuracyFormulasDpsCalc.scalePercent(
            player.getSkillManager().getCurrentLevel(Skill.MAGIC),
            AccuracyFormulasDpsCalc.magicAttackPrayerPercent(player)
        );

        // +8 base and +1 for every cast; a powered staff on Accurate adds 2 more
        // (the Wiki DPS calculator). A staff's own bash/pound/focus stances are
        // melee styles and give magic nothing.
        mag += 9;
        if (AccuracyFormulasDpsCalc.usingPoweredStaffAccurate(player)) {
            mag += 2;
        }

        mag = applyCombatEffectiveLevelModifiers(entity, mag, { combatType: CombatType.MAGIC, purpose: "accuracy" });

        cache.effectiveMagicLevel = mag;
        return mag;
    }

    public static defenseMagicRoll(enemy: Mobile): number {
        const cache = this.getRollCache(enemy);
        if (cache.defenseMagicRoll != null) {
            return cache.defenseMagicRoll;
        }
        let defLevel: number;

        if (enemy.isNpc()) {
            defLevel = enemy.getAsNpc().getCurrentLevel(Skill.MAGIC) + 9;
        } else {
            const player = enemy.getAsPlayer();
            const magicLevel = AccuracyFormulasDpsCalc.scalePercent(
                player.getSkillManager().getCurrentLevel(Skill.MAGIC),
                AccuracyFormulasDpsCalc.magicAttackPrayerPercent(player)
            );
            const defenceLevel = AccuracyFormulasDpsCalc.scalePercent(
                player.getSkillManager().getCurrentLevel(Skill.DEFENCE),
                AccuracyFormulasDpsCalc.defencePrayerPercent(player)
            );
            // 70% Magic and 30% Defence, each rounded down, then the Defence
            // stance bonus and +8 (the Wiki DPS calculator's player defence roll).
            defLevel = AccuracyFormulasDpsCalc.scaleRatio(magicLevel, 7, 10)
                + AccuracyFormulasDpsCalc.scaleRatio(defenceLevel, 3, 10)
                + AccuracyFormulasDpsCalc.defenceStanceBonus(player)
                + 8;
            defLevel = applyMagicDefenseModifiers(player, defLevel);
        }

        let defRange = AccuracyFormulasDpsCalc.defenceBonus(enemy, BonusManager.DEFENCE_MAGIC);

        defLevel *= (defRange + 64);

        cache.defenseMagicRoll = Math.floor(defLevel);
        return cache.defenseMagicRoll;
    }

    /**
     * The spell a magic roll counts: the one being cast, or the autocast spell while the weapon in hand autocasts it. One
     * chosen on an earlier staff stays remembered with a powered staff in hand, which casts its own (Autocasting.isActive).
     */
    private static spellInUse(entity: Mobile): CombatSpell | null {
        const combat = entity.getCombat();
        const selected = combat.getSelectedSpell() ?? null;
        if (!entity.isPlayer() || selected == null || selected === combat.getCastSpell?.()) return selected;
        return entity.getAsPlayer().getEquipment().hasStaffEquipped() ? selected : null;
    }

    public static attackMagicRoll(entity: Mobile, targetOverride?: Mobile, preview = false): number {
        const cache = this.getRollCache(entity);
        const spell = AccuracyFormulasDpsCalc.spellInUse(entity);
        let accuracyBonus = (entity.isNpc()
            ? AccuracyFormulasDpsCalc.npcAttackBonus(entity, 7)
            : BonusManager.against(entity.getAsPlayer(), targetOverride ?? hitTargetOf(entity), spell).getAttackBonus()[BonusManager.ATTACK_MAGIC]);

        // Cache only the actor's raw roll (per victim and spell), never the spell's own bonuses below.
        if (cache.attackMagicRoll == null || cache.attackMagicSpell !== spell) {
            cache.attackMagicRoll = Math.floor(AccuracyFormulasDpsCalc.effectiveMagicLevel(entity) * (accuracyBonus + 64));
            cache.attackMagicSpell = spell;
        }
        const baseAttackRoll = cache.attackMagicRoll;
        let attRoll = baseAttackRoll;
        if (entity.isPlayer()) {
            // The Wiki DPS calculator adds these percentages up, then scales the roll once.
            const percent = applyMagicAccuracyPercentModifiers(entity, spell);
            if (percent !== 0) {
                attRoll = Math.floor((attRoll * (100 + percent)) / 100);
            }
            attRoll = Math.floor(applyMagicAttackAccuracyModifiers(entity, attRoll));
        }

        attRoll = AccuracyFormulasDpsCalc.applyAccuracyTraits(
            attRoll,
            entity,
            CombatType.MAGIC,
            CombatSpecial.activeTraitsFor(entity)
        );

        const demonbaneMultiplier = (spell as any)?.demonbaneAccuracyMultiplier?.(entity);
        if (typeof demonbaneMultiplier === "number") {
            attRoll = AccuracyFormulasDpsCalc.scaleSpecial(attRoll, demonbaneMultiplier);
        }

        if (preview) return Math.floor(attRoll);
        const request = { attacker: entity, target: targetOverride ?? entity.getCombat().getTarget(),
            spell, context: Spell.getCalculationContext(entity, spell),
            baseAttackRoll, attackRoll: Math.floor(attRoll) };
        PluginManager.emitCustomEvent("combat:magic-attack-roll-modify", request);
        request.attackRoll = Number.isFinite(request.attackRoll) && request.attackRoll >= 0 ? Math.floor(request.attackRoll) : Math.floor(attRoll);
        const modifiedRoll = request.attackRoll;
        PluginManager.emitCustomEvent("combat:magic-attack-roll", request);
        return Number.isFinite(request.attackRoll) && request.attackRoll >= 0 ? Math.floor(request.attackRoll) : modifiedRoll;
    }
}
