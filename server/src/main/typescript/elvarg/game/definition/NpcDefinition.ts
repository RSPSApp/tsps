import fs = require("fs");
import path = require("path");
import { CacheDefinitions } from "../cache/CacheDefinitions";
import { CombatType } from "../content/combat/CombatType";
import { GraphicHeight } from "../model/GraphicHeight";
import { Misc } from "../../util/Misc";

/** Examine text by npc id from the Wiki's Infobox NPC pages (osrsreboxed-db `scripts.examines --kind npc`). */
const EXAMINES_FILE = "data/definitions/npc-examines.json";
/** Gap examines for named ids the Wiki and monster dumps miss (Joshua-F/osrs-examines). */
const EXAMINE_GAPS_FILE = "data/definitions/npc-examine-gaps.json";

/** One max hit the Wiki infobox lists for an NPC (osrsreboxed-db docs/npc-max-hits.json). */
export interface NpcMaxHit {
    /** The infobox text, e.g. "15". */
    readonly value: string;
    /** What the value is for, e.g. "Melee" or "Ranged/Melee; without insulated boots"; null when unlabelled. */
    readonly label: string | null;
    /** The value as a whole number, or null when the infobox gives none. */
    readonly maxHit: number | null;
}

/**
 * A ranged shot's flight: heights in quarter units as Projectile takes them (sent times four), angle and progress as sent.
 * It leaves at cycle `delay` and lands at `end` plus `perTile` a tile, no sooner than `minEnd`. `hitsOnLandingTick`: its hit
 * comes on the tick it lands in instead of the one after.
 */
export type NpcProjectileArc = Readonly<{
    startHeight?: number; endHeight?: number; angle?: number; progress?: number;
    delay?: number; end?: number; perTile?: number; minEnd?: number; hitsOnLandingTick?: true;
}>;
/** What a ranged npc does differently when it attacks another npc: its animation, and no visible shot. */
export type NpcAgainstNpcs = Readonly<{ attack?: number; projectile?: false }>;

export class NpcDefinition {
    private static npcExamines: Record<string, string> | null = null;
    static definitions: Map<number, NpcDefinition> = new Map<number, NpcDefinition>();
    /**
     * Slot layout, populated by NpcDefinitionLoader from monsters-complete.json:
     *   0-4   combat levels: attack, strength, defence, ranged, magic
     *   5,7,9 accuracy bonuses: melee, magic, ranged
     *   6     melee strength bonus (NPC.getCombatXpMultiplier and NPC.getCurrentMaxHit)
     *   10-14 defence bonuses, in BonusManager.DEFENCE_* order
     *         (stab, slash, crush, magic, ranged)
     * Slot 8 (ranged strength, read by NPC.getCurrentMaxHit) and slots 15-17 are not loaded.
     */
    private static DEFAULT_STATS: number[] = [1, 1, 1, 1, 1, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0];
    private static DEFAULT: NpcDefinition = new NpcDefinition();
    
    private id: number = -1;
    private name: string = "null";
    private examine: string = "";
    private size: number = 1;
    private walkRadius: number = 0;
    private attackable: boolean = false;
    private retreats: boolean = false;
    private aggressive: boolean = false;
    private aggressiveTolerance: boolean = true;
    private poisonous: boolean = false;
    private venomous: boolean = false;
    private immunePoison: boolean = false;
    private immuneVenom: boolean = false;
    /** Percentage a freeze is shortened by; 100 is never frozen (Wiki: Freeze). */
    private freezeResistance: number = 0;
    /** A hand-set combat XP bonus in percent (npc-combat-xp-bonuses.json); null leaves it to the formula. */
    private combatXpBonus: number | null = null;
    /** Every max hit the Wiki lists, by label; empty when npc-max-hits.json has no entry. */
    private maxHits: readonly NpcMaxHit[] = [];
    private demon: boolean = false;
    /** The Wiki's monster attributes: undead, demon, dragon, kalphite, ... */
    private attributes: readonly string[] = [];
    /** Wiki "members" flag from monsters-complete.json; false for NPCs not in the dump. */
    private members: boolean = false;
    /** Which default CombatMethod this NPC fights with; see NPC.getCombatMethod(). */
    private attackType: CombatType = CombatType.MELEE;
    /** Projectile graphic for ranged/magic attacks; -1 falls back to the generic one. */
    private projectileId: number = -1;
    private launchGraphicId: number = -1;
    private launchGraphicHeight: number = GraphicHeight.ARCHER_DRAW;
    /** Its ranged shot's flight where it was recorded differing from every other NPC's (npc-combat-defs.json `projectileArc`). */
    private projectileArc: NpcProjectileArc | null = null;
    private againstNpcs: NpcAgainstNpcs | null = null;
    private fightsBack: boolean = true;
    private respawn: number = 25;
    private maxHit: number = 1;
    private hitpoints: number = 10;
    private attackSpeed: number = 4;
    private attackAnim: number = 422;
    private defenceAnim: number = -1;
    private deathAnim: number = 836;
    private spawnAnim: number | null = null;
    private deathSound: number = -1;
    private hitSound: number = -1;
    /** Ticks from the death animation to the death itself (drops, removal). */
    private deathTicks: number = 2;
    private combatLevel: number = 0;
    private stats: number[] = [...NpcDefinition.DEFAULT_STATS];
    private rangedDefenceBonuses: Partial<Record<"light" | "heavy", number>> = {};
    private elementalWeaknessType = 0;
    private elementalWeaknessPercent = 0;

    public getElementalWeakness(): { type: number; percent: number } | null {
        return this.elementalWeaknessType >= 1 && this.elementalWeaknessType <= 4 && this.elementalWeaknessPercent > 0
            ? { type: this.elementalWeaknessType, percent: this.elementalWeaknessPercent } : null;
    }

    public getRangedDefenceBonus(type: "light" | "standard" | "heavy"): number {
        return (type === "standard" ? undefined : this.rangedDefenceBonuses[type]) ?? this.stats[14] ?? 0;
    }
    private slayerLevel: number = 0;
    /** Slayer XP for a kill on task, as the dump has it (0 is none); null when it has no value. */
    private slayerXp: number | null = null;
    /** The dump's first attack style ("stab", "crush", "ranged", ...); "" when unknown. */
    private attackStyle: string = "";
    /** The one melee style among the dump's attack types ("stab", "slash" or "crush"); "" when none or several. */
    private meleeAttackStyle: string = "";
    /** Retreat/leash max range; the Wiki's "almost always seven tiles". */
    private combatFollowDistance: number = 7;
    /** Where an aggressive NPC searches for a target, from its current south-west tile. */
    private huntRange: number = 3;
    /** How far this NPC's ranged or magic attack reaches (npc-combat-defs.json `attackRange`); 0 until `setAttackRange` sets one. */
    private attackRange: number = 0;
    /** Set once `setHuntRange` gave this NPC its own range (npc-combat-defs.json `huntRange`). */
    private huntRangeSet: boolean = false;
    /**
     * Which entity-collision flags this NPC holds (npc-combat-defs.json `blockWalk`): "npc" the NPC
     * flag, "none" nothing, "all" the full flag as well (docs/entity-collision.md).
     */
    private blockWalk: "npc" | "none" | "all" = "npc";
    private actions: string[] = [];
    private cacheHydrated: boolean = false;
    
    public static invalidateCache(id: number): void {
        this.definitions.delete(id);
    }

    public static forId(id: number): NpcDefinition {
        if (!Number.isInteger(id) || id < 0 || id >= CacheDefinitions.getCounts().npcs) {
            return this.definitions.get(id) || this.DEFAULT;
        }
        let definition = this.definitions.get(id);
        if (!definition) {
            definition = new NpcDefinition();
            this.definitions.set(id, definition);
        }
        definition.hydrateFromCache(id);
        return definition;
    }

    private hydrateFromCache(id: number): void {
        if (this.cacheHydrated) return;
        const cached = CacheDefinitions.getNpc(id);
        this.id = id;
        this.name = cached.name;
        this.examine = cached.desc ?? this.examine;
        this.size = cached.size;
        this.attackable = cached.actions.some((action) => action?.toLowerCase() === "attack");
        this.actions = [...cached.actions];
        // Only human rigs inherit the legacy human block; other creatures need a resolved role.
        if (CacheDefinitions.getSeqName(cached.idleSeqId)?.split("_").includes("human")) {
            this.defenceAnim = CacheDefinitions.getSeqId("human_unarmedblock") ?? -1;
        }
        if (cached.combatLevel >= 0) this.combatLevel = cached.combatLevel;
        if (cached.hitpoints > 0) this.hitpoints = cached.hitpoints;
        const stats = this.stats ? [...this.stats] : [...NpcDefinition.DEFAULT_STATS];
        for (const [index, value] of [
            [0, cached.attackLevel],
            [1, cached.strengthLevel],
            [2, cached.defenceLevel],
            [3, cached.rangedLevel],
            [4, cached.magicLevel],
        ]) {
            if (value >= 0) stats[index] = value;
        }
        this.stats = stats;
        this.cacheHydrated = true;
    }
    
    public getId(): number {
        return this.id;
    }
    
    public getName(): string {
        return this.name;
    }
    
    /**
     * OSRS keeps NPC examine text server-side, so the cache carries none of it -
     * the real text comes from monsters-complete.json via NpcDefinitionLoader
     * (attackable NPCs only), npc-examines.json (every Infobox NPC page) or the
     * osrs-examines gap file. Everything none of them covers gets a generic line
     * rather than the bare name the examine packet used to echo back.
     */
    public getExamine(): string {
        if (this.examine) return this.examine;
        // Read on the first examine that needs it, not at boot. The gap file is lowest
        // precedence: it only holds ids the Wiki dump does not, which wins if it catches up.
        NpcDefinition.npcExamines ??= {
            ...JSON.parse(fs.readFileSync(path.resolve(EXAMINE_GAPS_FILE), "utf8")),
            ...JSON.parse(fs.readFileSync(path.resolve(EXAMINES_FILE), "utf8")),
        };
        const wiki = NpcDefinition.npcExamines![String(this.id)];
        if (wiki) return wiki;
        if (!this.name || this.name === "null") return "It's nothing special.";
        return `It's ${Misc.anOrA(this.name)} ${this.name}.`;
    }
    
    public getSize(): number {
        return this.size;
    }
    
    public getWalkRadius(): number {
        return this.walkRadius;
    }
    
    public isAttackable(): boolean {
        return this.attackable || (this.actions ?? []).some((action) => NpcDefinition.isCombatOption(action, this.id));
    }

    /**
     * Menu options that start a fight, as "Attack" does on every NPC: ones plugins add, each with the
     * NPC ids it counts for, such as the Nightmare's totems' "Charge". Other NPCs can have an option of
     * the same name that starts none (the Royal Titans' and the Great Olm's fires both have "Douse").
     */
    private static combatOptions = new Map<string, Set<number>>();

    public static addCombatOption(option: string, npcIds: readonly number[]): void {
        const name = option.toLowerCase();
        const ids = NpcDefinition.combatOptions.get(name) ?? new Set<number>();
        for (const id of npcIds) ids.add(id);
        NpcDefinition.combatOptions.set(name, ids);
    }

    /** Whether `option` starts a fight on this NPC (its definition's id, as the player sees it). */
    public static isCombatOption(option: string | null | undefined, npcId: number | undefined): boolean {
        const name = option?.toLowerCase();
        if (!name) return false;
        return name === "attack" || (npcId !== undefined && NpcDefinition.combatOptions.get(name)?.has(npcId) === true);
    }

    public getActions(): string[] {
        return this.actions;
    }
    
    public doesRetreat(): boolean {
        return this.retreats;
    }
    
    public isAggressive(): boolean {
        return this.aggressive;
    }

    public buildsAggressionTolerance(): boolean {
        return this.aggressiveTolerance;
    }
        
    public isPoisonous(): boolean {
        return this.poisonous;
    }
    
    public doesFightBack(): boolean {
        return this.fightsBack;
    }
    
    public getRespawn(): number {
        return this.respawn;
    }

    public setRespawn(respawn: number): void {
        this.respawn = Math.max(0, Math.trunc(respawn));
    }
    
    public getMaxHit(): number {
        return this.maxHit;
    }

    /** The Wiki's labelled max hits (getMaxHit() stays the one the dump gives); [] when none are listed. */
    public getMaxHits(): readonly NpcMaxHit[] {
        return this.maxHits;
    }
    
    public getHitpoints(): number {
        return this.hitpoints;
    }

    public setMaxHitpoints(hitpoints: number):void {
        this.hitpoints = hitpoints;
    }
    
    public getAttackSpeed(): number {
        return this.attackSpeed;
    }
    
    public getAttackAnim(): number {
        return this.attackAnim;
    }
    
    public getDefenceAnim(): number {
        return this.defenceAnim;
    }
    
    public getDeathAnim(): number {
        return this.deathAnim;
    }

    public getSpawnAnim(): number | null {
        return this.spawnAnim;
    }

    public getDeathSound(): number {
        return this.deathSound;
    }

    /** The sound its attacker hears as it takes a hit (npc-combat-defs.json `sounds.hit`), or -1. */
    public getHitSound(): number {
        return this.hitSound;
    }

    public getDeathTicks(): number {
        return this.deathTicks;
    }

    public getCombatLevel(): number {
        return this.combatLevel;
    }
    
    public getStats(): number[] {
        if (!this.stats) {
            return NpcDefinition.DEFAULT_STATS;
        }
    
        return this.stats;
    }
    
    public isVenomous(): boolean {
        return this.venomous;
    }

    public isPoisonImmune(): boolean {
        return this.immunePoison;
    }

    public isVenomImmune(): boolean {
        return this.immuneVenom;
    }

    public getFreezeResistance(): number {
        return this.freezeResistance;
    }

    public getCombatXpBonus(): number | null {
        return this.combatXpBonus;
    }

    public isDemon(): boolean {
        return this.demon;
    }

    public isUndead(): boolean {
        return this.hasAttribute("undead");
    }

    public getAttributes(): readonly string[] {
        return this.attributes;
    }

    public hasAttribute(attribute: string): boolean {
        return this.attributes.includes(attribute);
    }

    public isMembers(): boolean {
        return this.members;
    }

    /** Monster Examine's "Main attack style". */
    public getAttackStyle(): string {
        return this.attackStyle;
    }

    /** The player defence bonus this NPC's melee hits roll against; "" means the best of stab, slash and crush. */
    public getMeleeAttackStyle(): string {
        return this.meleeAttackStyle;
    }

    public getAttackType(): CombatType {
        return this.attackType;
    }

    public getProjectileId(): number {
        return this.projectileId;
    }

    /** The spotanim played on the npc with its ranged shot (npc-combat-defs.json `launchGraphic`), -1 for none. */
    public getLaunchGraphicId(): number {
        return this.launchGraphicId;
    }

    /** The height it plays at (npc-combat-defs.json `launchGraphicHeight`), an archer's drawn arrow's 96 when absent. */
    public getLaunchGraphicHeight(): number {
        return this.launchGraphicHeight;
    }

    /** The recorded flight of its ranged shot, or null for the shared NPC arrow flight. */
    public getProjectileArc(): NpcProjectileArc | null {
        return this.projectileArc;
    }

    /** How its attack on another npc differs (npc-combat-defs.json `againstNpcs`), or null when it doesn't. */
    public getAgainstNpcs(): NpcAgainstNpcs | null {
        return this.againstNpcs;
    }

    public getSlayerLevel(): number {
        return this.slayerLevel;
    }

    /** The Slayer XP of a kill on task from the dump; null when it has none, where live pays the hitpoints. */
    public getSlayerXp(): number | null {
        return this.slayerXp;
    }
    
    public getCombatFollowDistance(): number {
        return this.combatFollowDistance;
    }

    /**
     * The Wiki's aggression range: the NPC's max range plus its attack range, measured from
     * its static spawn (Aggressiveness#Aggression range). The caller measures to the spawn's
     * footprint, which already extends `size - 1` tiles north and east; the size must not be
     * added here as a symmetric radius (see `CombatRange.footprintDistance`).
     * `attackDistance` is the combat method's own reach (ranged and magic NPCs reach further).
     */
    public getAggressionRange(attackDistance: number): number {
        const reach = Number.isFinite(attackDistance) ? Math.max(1, Math.trunc(attackDistance)) : 1;
        return Math.max(0, this.combatFollowDistance) + reach;
    }

    public getHuntRange(): number {
        return this.huntRange;
    }

    /**
     * This NPC's own attack range, or `fallback` (its combat method's reach) when it has none. The attack
     * range is per NPC (Wiki Aggressiveness#Attack range); most here still use the method's 6 or 10.
     */
    public getAttackRange(fallback: number): number {
        return this.attackRange > 0 ? this.attackRange : fallback;
    }

    public setAttackRange(range: number): void {
        this.attackRange = Math.max(1, Math.trunc(range));
    }

    public getBlockWalk(): "npc" | "none" | "all" {
        return this.blockWalk;
    }

    public setBlockWalk(blockWalk: "npc" | "none" | "all"): void {
        this.blockWalk = blockWalk;
    }

    public setHuntRange(range: number): void {
        this.huntRange = Math.max(1, Math.trunc(range));
        this.huntRangeSet = true;
    }

    /**
     * How far this NPC searches for a target, given its combat method's reach. The hunt range is its own
     * value (Wiki Aggressiveness#Hunt range): a range set for the NPC is used as it is, however far it can
     * cast or shoot. Ours: an NPC without one still hunts as far as it can attack, never less than the
     * default 3 (docs/npc-hunt-range.md).
     */
    public getHuntRangeFor(attackDistance: number): number {
        if (this.huntRangeSet) return this.huntRange;
        return Math.max(this.huntRange, Number.isFinite(attackDistance) ? Math.trunc(attackDistance) : 1);
    }
}
