import fs = require("fs");
import path = require("path");
import { CacheDefinitions } from "../../../cache/CacheDefinitions";
import { GameConstants } from "../../../GameConstants";
import { NpcDefinition, NpcAgainstNpcs, NpcProjectileArc } from "../../NpcDefinition";
import { DefinitionLoader } from "../DefinitionLoader";
import { CombatType } from "../../../content/combat/CombatType";
import { loadMeasuredRegenRates } from "../../../entity/impl/npc/NpcRegenRates";
import {
    animationRoleByName,
    animationWords,
    CombatAnimationRole,
    isCastAnimationName,
    MOTION_WORDS,
    NON_COMBAT_WORDS,
} from "../../CombatAnimationRoles";

type CombatStats = {
    name?: string;
    examine?: string;
    hitpoints?: number;
    attackLevel?: number;
    strengthLevel?: number;
    defenceLevel?: number;
    rangedLevel?: number;
    magicLevel?: number;
    attackSpeed?: number;
    maxHit?: number;
    aggressive?: boolean;
    poisonous?: boolean;
    venomous?: boolean;
    demon?: boolean;
    attributes?: string[];
    members?: boolean;
    elementalWeaknessType?: number;
    elementalWeaknessPercent?: number;
    attackType?: CombatType;
    attackStyle?: string;
    meleeAttackStyle?: string;
    slayerLevel?: number;
    slayerXp?: number;
    attackBonuses?: {
        melee?: number;
        magic?: number;
        ranged?: number;
    };
    meleeStrengthBonus?: number;
    defenceBonuses?: {
        stab?: number;
        slash?: number;
        crush?: number;
        magic?: number;
        ranged?: number;
        light?: number;
        heavy?: number;
    };
};

type CombatAnimation = {
    anims?: { spawn?: number | null; attack?: number; block?: number; death?: number };
    sounds?: { death?: number; hit?: number };
    projectile?: number;
    /** The spotanim the npc plays on its own tick when it fires a ranged shot (an arrow drawn on a bow). */
    launchGraphic?: number;
    /** The height of that spotanim; 96, an archer's drawn arrow, when absent. */
    launchGraphicHeight?: number;
    /** Its ranged shot's recorded flight, where it differs from the shared NPC arrow flight. */
    projectileArc?: NpcProjectileArc;
    /** Its attack on another npc, where that was recorded differing from the one on a player. */
    againstNpcs?: NpcAgainstNpcs;
    /** Ticks from the death animation to the death itself; 2 when absent. */
    deathTicks?: number;
    /** Ticks from removal to respawn; 25 when absent, 0 to disable. */
    respawn?: number;
    /** Tiles an aggressive NPC searches for a target from its current south-west tile; 3 when absent. */
    huntRange?: number;
    /** Tiles its ranged or magic attack reaches; the combat method's 6 or 10 when absent. */
    attackRange?: number;
    /** Entity-collision flags it holds: "none" or "all"; the NPC flag alone when absent. */
    blockWalk?: string;
    /** Manager-authored combat values, applied only to cloned custom NPC IDs. */
    maxHit?: number;
    attackType?: string;
};

/** Words that make an animation a poor default for its role (`dragon_attack_special`). */
const VARIANT_WORDS = new Set(["special", "spec", "cutscene", "loop", "reverse", "fake", "quick", "fast", "transition"]);
/** Family names too broad to pick from: every human NPC shares `human_ready`, and the defaults are human. */
const BROAD_FAMILIES = new Set(["human"]);

let animationFamilies: Map<string, { id: number; name: string; words: string[]; role: CombatAnimationRole }[]> | null = null;

/**
 * Each missing role's animation for an NPC that nothing else covers, from the family its stand animation
 * names: `npc_kraken01_idle01` gives `npc_kraken01_melee01` and `npc_kraken01_death01`,
 * `zombie_update_ready_weapon` gives `zombie_update_attack_weapon`. A role first takes an
 * animation numbered like the stand's family words, since the number can be another model
 * (`npc_custodian_stalker04` does not move like `stalker02`), then the one with the fewest extra
 * words, so a weapon variant may differ from live; an animation of the right creature still beats
 * the human default. A name can also match another creature (`elemental_idle` and
 * `elemental_fire_attack`), so an animation on another frame map than the stand's is never taken:
 * it would distort the model. A role with only such animations gets -1, not the human default.
 */
function familyRoles(standAnimation: number, missing: CombatAnimationRole[]): NonNullable<CombatAnimation["anims"]> {
    const standName = standAnimation >= 0 ? CacheDefinitions.getSeqName(standAnimation) : null;
    if (!standName) return {};
    const family = animationWords(standName).filter((word) => !MOTION_WORDS.has(word) && !/^(ready|idle)/.test(word));
    if (family.length === 0 || (family.length === 1 && BROAD_FAMILIES.has(family[0]))) return {};
    if (!animationFamilies) {
        animationFamilies = new Map();
        for (const [id, name] of CacheDefinitions.getSeqNames()) {
            const role = animationRoleByName(name);
            if (!role) continue;
            const words = animationWords(name);
            const members = animationFamilies.get(words[0]) ?? [];
            members.push({ id, name, words, role });
            animationFamilies.set(words[0], members);
        }
    }
    const numbered = standName.split("_").filter((word) => /\D\d+$/.test(word) && family.includes(word.replace(/\d+$/, "")));
    const candidates: Record<CombatAnimationRole, { id: number; own: number; extra: number }[]> = { attack: [], block: [], death: [] };
    for (const { id, name, words, role } of animationFamilies.get(family[0]) ?? []) {
        if (!family.every((word) => words.includes(word))) continue;
        const extra = words.length - family.length + (words.some((word) => VARIANT_WORDS.has(word)) ? 3 : 0);
        if (extra > 2) continue;
        const raw = name.split("_");
        const own = numbered.filter((word) => raw.includes(word)).length;
        candidates[role].push({ id, own, extra });
    }
    const roles: NonNullable<CombatAnimation["anims"]> = {};
    for (const role of missing) {
        if (candidates[role].length === 0) continue;
        candidates[role].sort((a, b) => b.own - a.own || a.extra - b.extra || a.id - b.id);
        // The family's own words, numbers and just the role (`elemental_death`) name this creature.
        // Reading frames is slow (bzip2), so only a looser match is checked, best first.
        roles[role] = candidates[role].find(({ id, own, extra }) => (extra <= 1 && own === numbered.length)
            || !CacheDefinitions.haveDifferentFrameMaps(standAnimation, id))?.id ?? -1;
    }
    return roles;
}

/**
 * The human defaults an NPC must not keep: -1 for each missing attack or death when its stand
 * animation is on another frame map than the human one, which cannot move its model.
 */
function nonHumanRoles(npcId: number, standAnimation: number, missing: CombatAnimationRole[]): NonNullable<CombatAnimation["anims"]> {
    const roles: NonNullable<CombatAnimation["anims"]> = {};
    const definition = NpcDefinition.forId(npcId);
    for (const role of missing) {
        // The block default is already human only on a human rig (NpcDefinition.hydrateFromCache).
        if (role === "block") continue;
        const human = role === "attack" ? definition.getAttackAnim() : definition.getDeathAnim();
        if (CacheDefinitions.haveDifferentFrameMaps(standAnimation, human)) roles[role] = -1;
    }
    return roles;
}

/**
 * An NPC's fights in live captures: `hits` is [hits taken, hits with no animation of its own],
 * `seen` is animation id -> sightings as [death, block, attack, other] by hit timing.
 */
type CapturedAnimations = {
    hits?: [number, number];
    seen?: Record<string, [number, number, number, number]>;
};

/** One NPC's row in npc-captured-death-ticks.json: its death animation and the ticks live keeps it after. */
type CapturedDeath = { seq?: number; ticks?: number; seen?: number };

/** Captured NPCs that must agree on a death animation's timing before it is lent to NPCs never captured. */
const DEATH_SEQUENCE_MIN_NPCS = 2;

/**
 * Ticks from the death animation to the removal for each death animation, where every captured NPC
 * that plays it (at least DEATH_SEQUENCE_MIN_NPCS) agrees. NPCs sharing an animation mostly share
 * the timing in captures, but not always (War Guild cyclopes 2, other giants 4), so a split one
 * lends none.
 */
function deathTicksBySequence(captured: Record<string, CapturedDeath>): Map<number, number> {
    const seen = new Map<number, Set<number>>();
    const npcs = new Map<number, number>();
    for (const entry of Object.values(captured)) {
        if (!Number.isInteger(entry?.seq) || !isDeathTicks(entry?.ticks)) continue;
        const seq = entry.seq as number;
        if (!seen.has(seq)) seen.set(seq, new Set());
        seen.get(seq)!.add(entry.ticks as number);
        npcs.set(seq, (npcs.get(seq) ?? 0) + 1);
    }
    const result = new Map<number, number>();
    for (const [seq, ticks] of seen) {
        if (ticks.size === 1 && (npcs.get(seq) ?? 0) >= DEATH_SEQUENCE_MIN_NPCS) result.set(seq, [...ticks][0]);
    }
    return result;
}

function isDeathTicks(value: unknown): value is number {
    return Number.isInteger(value) && (value as number) >= 1;
}

/**
 * Hits an NPC must take in captures before it counts as having no block animation, when at least
 * half of them show no animation (an NPC that blocks leaves under a third unanswered).
 */
const CAPTURED_NO_BLOCK_HITS = 10;

/**
 * Each role's animation from an NPC's captures. Hit timing cannot tell an attack from a block
 * (an NPC trading hits attacks the tick before the player's hitsplat too), so the name gives the
 * role and the captures say which of the NPC's animations it really plays. Timing alone decides
 * only the clear cases: a death (health bar emptied, then removed) and an animation seen almost
 * only on hits (the abyssal demon's blink). An NPC hit often that mostly does not animate has no block.
 */
function capturedRoles(entry: CapturedAnimations): NonNullable<CombatAnimation["anims"]> {
    const best: Partial<Record<CombatAnimationRole, { id: number; count: number }>> = {};
    for (const [key, [death, block, attack]] of Object.entries(entry.seen ?? {})) {
        const id = Number(key);
        const role = animationRoleByName(CacheDefinitions.getSeqName(id))
            ?? (death >= 2 && death >= block + attack ? "death"
                : block >= 5 && block >= 9 * (attack + death) ? "block" : null);
        if (!role) continue;
        const count = role === "death" ? death : block + attack;
        if ((best[role]?.count ?? -1) < count) best[role] = { id, count };
    }
    const roles: NonNullable<CombatAnimation["anims"]> = {};
    for (const role of ["attack", "block", "death"] as const) {
        if (best[role]) roles[role] = best[role]!.id;
    }
    const [hits = 0, unanswered = 0] = entry.hits ?? [];
    if (roles.block === undefined && hits >= CAPTURED_NO_BLOCK_HITS && unanswered >= hits / 2) roles.block = -1;
    return roles;
}

const normalizeName = (value?: string) => (value ?? "").replace(/\s+/g, " ").trim().toLowerCase();

/** Custom NPC attack types the editor accepts that name an element, not a combat style: they resolve to melee. */
const ELEMENT_ONLY_ATTACK_TYPES = new Set(["fire", "water", "earth", "air", "dragonfire"]);

/** Dump attack_type tokens that mean "this thing can hit you in melee". */
const MELEE_ATTACK_TYPES = new Set(["stab", "slash", "crush", "melee"]);

export class NpcDefinitionLoader extends DefinitionLoader {
    /** A custom ID may change its own damage and style; its cache base never changes. */
    public static applyCustomCombat(id: number, definition: NpcDefinition, entry?: CombatAnimation): void {
        if (!CacheDefinitions.hasCustomDefinition("npc", id) || !entry) return;
        const target = definition as any;
        const maxHit = entry.maxHit;
        if (typeof maxHit === "number" && Number.isSafeInteger(maxHit) && maxHit >= 0 && maxHit <= 10000) {
            target.maxHit = maxHit;
        }
        const style = typeof entry.attackType === "string" ? entry.attackType.trim().toLowerCase() : "";
        if (["crush", "slash", "stab", "melee", "ranged", "magic", "fire", "water", "earth", "air", "dragonfire"].includes(style)) {
            target.attackType = NpcDefinitionLoader.resolveAttackType([style]);
            target.attackStyle = style;
            target.meleeAttackStyle = NpcDefinitionLoader.meleeAttackStyle([style]);
            if (ELEMENT_ONLY_ATTACK_TYPES.has(style)) {
                // Accepted as before, but no combat method reads it: the NPC still attacks in melee.
                console.warn(`[npc-definitions] custom npc ${id}: attackType "${style}" has no combat style of its own; it attacks in melee (use "magic" or "ranged")`);
            }
        }
    }

    /**
     * Translates one osrsreboxed monsters-complete.json entry into the internal
     * stats shape. Undefined (rather than 0) is used wherever the dump has no
     * usable value, so the `?? existing` fallbacks below leave the definition's
     * own default alone.
     */
    public static fromMonsterDump(monster: any): CombatStats {
        const weaknessType = Number.isInteger(monster.elemental_weakness_type) && monster.elemental_weakness_type >= 1 && monster.elemental_weakness_type <= 4
            ? monster.elemental_weakness_type : 0;
        const weaknessPercent = Number.isFinite(monster.elemental_weakness_percent) && monster.elemental_weakness_percent >= 0
            ? Math.floor(monster.elemental_weakness_percent) : 0;
        return {
            name: monster.name,
            // The cache has no NPC examine text (OSRS sends it from the server),
            // so the dump is the only source for it.
            examine: typeof monster.examine === "string" ? monster.examine : undefined,
            hitpoints: monster.hitpoints,
            attackLevel: monster.attack_level,
            strengthLevel: monster.strength_level,
            defenceLevel: monster.defence_level,
            magicLevel: monster.magic_level,
            rangedLevel: monster.ranged_level,
            attackSpeed: monster.attack_speed,
            // null on ~141 entries of the dump.
            maxHit: typeof monster.max_hit === "number" ? monster.max_hit : undefined,
            aggressive: monster.aggressive === true,
            poisonous: monster.poisonous === true,
            venomous: monster.venomous === true,
            demon: Array.isArray(monster.attributes) && monster.attributes.includes("demon"),
            attributes: Array.isArray(monster.attributes) ? monster.attributes.map(String) : undefined,
            members: monster.members === true,
            elementalWeaknessType: weaknessType,
            elementalWeaknessPercent: weaknessType ? weaknessPercent : 0,
            attackType: NpcDefinitionLoader.resolveAttackType(monster.attack_type),
            attackStyle: Array.isArray(monster.attack_type) && monster.attack_type.length > 0
                ? String(monster.attack_type[0]).toLowerCase() : undefined,
            meleeAttackStyle: NpcDefinitionLoader.meleeAttackStyle(monster.attack_type),
            slayerLevel:
                monster.slayer_monster === true && monster.slayer_level > 0
                    ? monster.slayer_level
                    : undefined,
            slayerXp: Number.isFinite(monster.slayer_xp) && monster.slayer_xp >= 0 ? monster.slayer_xp : undefined,
            attackBonuses: {
                // Accuracy only - damage comes from maxHit, so the dump's
                // magic and ranged damage bonuses are deliberately unread.
                melee: monster.attack_bonus,
                magic: monster.attack_magic,
                ranged: monster.attack_ranged,
            },
            // The combat XP bonus formula needs it (NPC.getCombatXpMultiplier).
            meleeStrengthBonus: monster.strength_bonus,
            defenceBonuses: {
                stab: monster.defence_stab,
                slash: monster.defence_slash,
                crush: monster.defence_crush,
                magic: monster.defence_magic,
                ranged: monster.defence_ranged_standard,
                light: monster.defence_ranged_light,
                heavy: monster.defence_ranged_heavy,
            },
        };
    }

    /**
     * Picks the single default combat style for an NPC from the dump's attack_type
     * list. An NPC gets one CombatMethod, so hybrids have to pick a side: anything
     * that can melee keeps meleeing, because standing a hybrid off at range would
     * break it more thoroughly than walking a pure ranger into melee ever did.
     * Only pure ranged/magic monsters switch. `dragonfire` and `typeless` are not
     * styles this engine models, so they fall through to melee.
     */
    public static resolveAttackType(attackTypes: unknown): CombatType {
        const types = Array.isArray(attackTypes)
            ? attackTypes.map((type) => String(type).toLowerCase())
            : [];
        if (types.some((type) => MELEE_ATTACK_TYPES.has(type))) return CombatType.MELEE;
        if (types.includes("ranged")) return CombatType.RANGED;
        if (types.includes("magic")) return CombatType.MAGIC;
        return CombatType.MELEE;
    }

    /**
     * An NPC's observed animations with the casts moved to the style they fit: last for an NPC that
     * attacks in melee (the Chaos druid's human_castentangle after its human_unarmedpunch), first for
     * one that attacks with magic. Each role takes the first animation that has it, so a melee NPC
     * whose list also holds its spell no longer swings with the cast. The order is otherwise kept.
     */
    public static byStyleFit(observed: number[], monster: any): number[] {
        const magic = monster != null && NpcDefinitionLoader.resolveAttackType(monster.attack_type) === CombatType.MAGIC;
        const fits = (id: number) => isCastAnimationName(CacheDefinitions.getSeqName(id)) === magic;
        return [...observed.filter(fits), ...observed.filter((id) => !fits(id))];
    }

    /**
     * The melee style an NPC's hits roll against: the one of stab, slash and crush anywhere in its
     * attack types (Yama's "melee, slash, ..."). None, or more than one (Tekton's stab, slash and
     * crush), gives "", the best of the three.
     */
    public static meleeAttackStyle(attackTypes: unknown): string {
        const types = Array.isArray(attackTypes) ? attackTypes.map((type) => String(type).toLowerCase()) : [];
        const styles = ["stab", "slash", "crush"].filter((style) => types.includes(style));
        return styles.length === 1 ? styles[0] : "";
    }

    /** Status rules have one canonical source, independent of combat-stat snapshots. */
    /** A `projectileArc` entry with its finite numbers only; null when it gives none. */
    public static projectileArc(source: any): NpcProjectileArc | null {
        if (!source || typeof source !== "object") return null;
        const arc: Record<string, number | true> = {};
        for (const key of ["startHeight", "endHeight", "angle", "progress", "delay", "end", "perTile", "minEnd"]) {
            if (Number.isFinite(source[key])) arc[key] = source[key];
        }
        if (source.hitsOnLandingTick === true) arc.hitsOnLandingTick = true;
        return Object.keys(arc).length ? Object.freeze(arc) as NpcProjectileArc : null;
    }

    public static applyStatusImmunities(definition: NpcDefinition, cacheName: string, source: any): void {
        if (!source || typeof source.name !== "string" || normalizeName(source.name) !== normalizeName(cacheName)) return;
        Object.assign(definition, {
            immunePoison: source.immune_poison === true,
            immuneVenom: source.immune_venom === true,
            // Additive field of the same export: a whole percentage, anything else is no resistance.
            freezeResistance: Number.isInteger(source.freeze_resistance)
                ? Math.min(100, Math.max(0, source.freeze_resistance)) : 0,
        });
    }

    /** Every labelled max hit the Wiki lists (npc-max-hits.json), name-guarded like the status rules. */
    public static applyMaxHits(definition: NpcDefinition, cacheName: string, source: any): void {
        if (!source || typeof source.name !== "string" || normalizeName(source.name) !== normalizeName(cacheName)) return;
        if (!Array.isArray(source.max_hits)) return;
        const maxHits = source.max_hits
            .filter((entry: any) => entry && typeof entry.value === "string")
            .map((entry: any) => Object.freeze({
                value: entry.value,
                label: typeof entry.label === "string" ? entry.label : null,
                maxHit: Number.isInteger(entry.max_hit) ? entry.max_hit : null,
            }));
        Object.assign(definition, { maxHits: Object.freeze(maxHits) });
    }

    /** A hand-set combat XP bonus (npc-combat-xp-bonuses.json, docs/combat-xp-bonus.md), name-guarded like the status rules. */
    public static applyCombatXpBonus(definition: NpcDefinition, cacheName: string, source: any): boolean {
        if (!source || typeof source.name !== "string" || normalizeName(source.name) !== normalizeName(cacheName)) return false;
        if (!Number.isFinite(source.bonus) || source.bonus < -100) return false;
        Object.assign(definition, { combatXpBonus: source.bonus });
        return true;
    }

    load(): boolean {
        NpcDefinition.definitions.clear();
        const directory = path.resolve(GameConstants.DEFINITIONS_DIRECTORY);
        // Combat stats, including aggression, come straight from the vendored dump.
        // Animations are not in it and keep coming from the files below.
        const monsters = this.readOptional(directory, "monsters-complete.json") ?? {};
        const statusSource = this.readOptional(directory, "npc-status-immunities.json");
        if (statusSource && statusSource.schema_version !== 1) throw new Error("Unsupported NPC status immunity schema");
        const statusImmunities = statusSource?.npcs ?? {};
        const maxHitSource = this.readOptional(directory, "npc-max-hits.json");
        if (maxHitSource?.npcs && maxHitSource.schema_version !== 1) throw new Error("Unsupported NPC max hit schema");
        const maxHits = maxHitSource?.npcs ?? {};
        // Measured regen intervals of ordinary monsters (hand-curated; NPC.ts applies them on spawn).
        const regenFile = path.join(directory, "npc-regen-rates.json");
        loadMeasuredRegenRates(fs.existsSync(regenFile) ? JSON.parse(fs.readFileSync(regenFile, "utf8")) : null);
        const xpBonusSource = this.readOptional(directory, "npc-combat-xp-bonuses.json");
        if (xpBonusSource && xpBonusSource.schema_version !== 1) throw new Error("Unsupported NPC combat XP bonus schema");
        const xpBonuses = xpBonusSource?.npcs ?? {};
        const animationFile = this.read(directory, "npc-combat-defs.json");
        const observedAnimations = this.read(directory, "npc-animations.json") as Record<string, number[]>;
        const animations: Record<string, CombatAnimation> = {};

        for (const row of animationFile.refs?.npcs ?? []) {
            const [id, attack, block, death] = row;
            animations[String(id)] = { anims: { attack, block, death } };
        }
        const projectiles: Record<string, number> = {};
        const launchGraphics: Record<string, number> = {};
        const projectileArcs: Record<string, NpcProjectileArc> = {};
        for (const [id, entry] of Object.entries((animationFile.npcs ?? {}) as Record<string, CombatAnimation>)) {
            if (entry?.anims) animations[id] = entry;
            if (Number.isInteger(entry?.projectile)) projectiles[id] = entry.projectile as number;
            if (Number.isInteger(entry?.launchGraphic)) launchGraphics[id] = entry.launchGraphic as number;
            const arc = NpcDefinitionLoader.projectileArc(entry?.projectileArc);
            if (arc) projectileArcs[id] = arc;
        }
        // Only hand-made entries stop the guess below; captures leave a role open when they do not settle it.
        const configuredAnimationIds = new Set(Object.keys(animations));
        // Animations seen in live captures fill what a hand-made entry leaves out.
        const captured = this.readOptional(directory, "npc-captured-animations.json")?.npcs ?? {};
        // How long live keeps each NPC after its death animation (rsprox captures).
        const capturedDeaths = (this.readOptional(directory, "npc-captured-death-ticks.json")?.npcs ?? {}) as Record<string, CapturedDeath>;
        const deathTicksBySeq = deathTicksBySequence(capturedDeaths);
        // Ticks from removal to return, measured in recordings (docs/npc-respawns.md).
        const capturedRespawns = (this.readOptional(directory, "npc-captured-respawns.json")?.npcs ?? {}) as Record<string, { ticks?: number }>;
        let capturedDeathTicks = 0;
        let sequenceDeathTicks = 0;
        let capturedAnimations = 0;
        for (const [id, entry] of Object.entries(captured as Record<string, CapturedAnimations>)) {
            const roles = capturedRoles(entry ?? {});
            capturedAnimations += Object.keys(roles).length;
            if (Object.keys(roles).length === 0) continue;
            animations[id] = { ...animations[id], anims: { ...roles, ...animations[id]?.anims } };
        }

        const roleByAnimation = new Map<number, CombatAnimationRole>();
        for (const animation of Object.values(animations)) {
            for (const role of ["attack", "block", "death"] as const) {
                const id = animation.anims?.[role];
                if (Number.isInteger(id)) roleByAnimation.set(id!, role);
            }
        }
        let inferredAnimations = 0;
        let namedAnimations = 0;
        let guessedAnimations = 0;
        for (const [npcId, observed] of Object.entries(observedAnimations)) {
            if (!Array.isArray(observed) || observed.length === 0) continue;
            // An observed list has no order to trust: a role comes from the same animation's role
            // in a configured or captured entry, then from the animation's cache name, and only
            // then by guess. Where two animations could both be the attack, the one fitting the NPC's
            // own style is looked at first (byStyleFit).
            const fitted = NpcDefinitionLoader.byStyleFit(observed, monsters[npcId]);
            const inferred: NonNullable<CombatAnimation["anims"]> = {};
            for (const animationId of fitted) {
                const role = roleByAnimation.get(animationId);
                if (role && inferred[role] === undefined) inferred[role] = animationId;
            }
            const namedRoles = new Map<number, CombatAnimationRole>();
            for (const animationId of fitted) {
                const role = animationRoleByName(CacheDefinitions.getSeqName(animationId));
                if (role) namedRoles.set(animationId, role);
            }
            const inferredUsed = new Set(Object.values(inferred));
            for (const [animationId, role] of namedRoles) {
                if (inferred[role] !== undefined || inferredUsed.has(animationId)) continue;
                inferred[role] = animationId;
                inferredUsed.add(animationId);
                namedAnimations++;
            }
            const explicit = animations[npcId]?.anims ?? {};
            const resolved = { ...inferred, ...explicit };
            inferredAnimations += Object.keys(inferred).length;
            if (!configuredAnimationIds.has(npcId)) {
                // A named animation never fills another role: a death is not guessed as an attack.
                const ids = Array.from(new Set(observed.filter((id) => {
                    if (!Number.isInteger(id) || id < 0 || namedRoles.has(id)) return false;
                    const name = CacheDefinitions.getSeqName(id);
                    return !name || !animationWords(name).some((word) => NON_COMBAT_WORDS.has(word));
                })));
                const indexes = ids.map((_, index) => index);
                const preferences: Record<CombatAnimationRole, number[]> = {
                    attack: ids.length <= 2 ? indexes : [1, ...indexes.filter((index) => index !== 1)],
                    block: indexes,
                    death: ids.length >= 3 ? [...indexes].reverse() : [],
                };
                const used = new Set(Object.values(resolved));
                for (const role of ["attack", "block", "death"] as const) {
                    if (resolved[role] !== undefined) continue;
                    const guess = preferences[role].map((index) => ids[index]).find((id) => !used.has(id));
                    if (guess === undefined) continue;
                    resolved[role] = guess;
                    used.add(guess);
                    guessedAnimations++;
                }
            }
            if (Object.keys(resolved).length > 0) animations[npcId] = { ...animations[npcId], anims: resolved };
        }

        // Last, an attackable NPC's roles that nothing above covers come from its stand animation's family.
        let familyAnimations = 0;
        const npcCount = CacheDefinitions.getCounts().npcs;
        for (let id = 0; id < npcCount; id++) {
            const cached = CacheDefinitions.getNpc(id);
            if (!cached?.actions?.some((action) => action === "Attack")) continue;
            const current = animations[id]?.anims ?? {};
            const missing = (["attack", "block", "death"] as const).filter((role) => current[role] === undefined);
            if (missing.length === 0) continue;
            const family = familyRoles(cached.idleSeqId, missing);
            familyAnimations += Object.keys(family).length;
            const filled = {
                ...nonHumanRoles(id, cached.idleSeqId, missing.filter((role) => family[role] === undefined)),
                ...family,
                ...current,
            };
            if (Object.keys(filled).length > Object.keys(current).length) {
                animations[id] = { ...animations[id], anims: filled };
            }
        }

        const ids = new Set([
            ...Object.keys(monsters),
            ...Object.keys(statusImmunities),
            ...Object.keys(maxHits),
            ...Object.keys(xpBonuses),
            ...Object.keys(animationFile.npcs ?? {}),
            ...Object.keys(animations), ...Object.keys(observedAnimations),
            ...Object.keys(projectiles),
            ...Object.keys(launchGraphics),
            ...Object.keys(projectileArcs),
            ...Object.keys(capturedDeaths),
            ...Object.keys(capturedRespawns),
        ]);
        let applied = 0;
        let mismatched = 0;
        let xpBonusesDropped = 0;
        const count = CacheDefinitions.getCounts().npcs;
        for (const key of ids) {
            const id = Number(key);
            if (!Number.isInteger(id) || id < 0 || id >= count) continue;
            const cached = CacheDefinitions.getNpc(id);
            const definition = NpcDefinition.forId(id) as any;
            const stat = monsters[key]
                ? NpcDefinitionLoader.fromMonsterDump(monsters[key])
                : undefined;
            // Name-guarded: a dump keyed to a different cache revision is dropped,
            // not applied to whatever monster happens to sit at that id here.
            if (stat && normalizeName(stat.name) === normalizeName(cached.name)) {
                const levels = definition.getStats().slice();
                for (const [index, value] of [
                    [0, stat.attackLevel], [1, stat.strengthLevel], [2, stat.defenceLevel],
                    [3, stat.rangedLevel], [4, stat.magicLevel],
                    [5, stat.attackBonuses?.melee], [6, stat.meleeStrengthBonus], [7, stat.attackBonuses?.magic],
                    [9, stat.attackBonuses?.ranged],
                    [10, stat.defenceBonuses?.stab], [11, stat.defenceBonuses?.slash],
                    [12, stat.defenceBonuses?.crush], [13, stat.defenceBonuses?.magic],
                    [14, stat.defenceBonuses?.ranged],
                ]) {
                    if (Number.isFinite(value)) levels[index] = Math.trunc(value as number);
                }
                Object.assign(definition, {
                    stats: levels,
                    rangedDefenceBonuses: { light: stat.defenceBonuses?.light, heavy: stat.defenceBonuses?.heavy },
                      elementalWeaknessType: stat.elementalWeaknessType ?? 0,
                      elementalWeaknessPercent: stat.elementalWeaknessPercent ?? 0,
                    // getExamine() falls back to a generic line, so keep the raw field here.
                    examine: stat.examine ?? definition.examine,
                    hitpoints: stat.hitpoints ?? definition.getHitpoints(),
                    attackSpeed: stat.attackSpeed ?? definition.getAttackSpeed(),
                    maxHit: stat.maxHit ?? definition.getMaxHit(),
                    aggressive: stat.aggressive ?? definition.isAggressive(),
                    poisonous: stat.poisonous ?? definition.isPoisonous(),
                    venomous: stat.venomous ?? definition.isVenomous(),
                    demon: stat.demon ?? definition.isDemon(),
                    attributes: stat.attributes ?? definition.getAttributes(),
                    members: stat.members ?? definition.isMembers(),
                    attackType: stat.attackType ?? definition.getAttackType(),
                    attackStyle: stat.attackStyle ?? definition.getAttackStyle(),
                    meleeAttackStyle: stat.meleeAttackStyle ?? definition.getMeleeAttackStyle(),
                    slayerLevel: stat.slayerLevel ?? definition.getSlayerLevel(),
                    slayerXp: stat.slayerXp ?? definition.getSlayerXp(),
                });
                applied++;
            } else if (stat) {
                mismatched++;
            }

            NpcDefinitionLoader.applyStatusImmunities(definition, cached.name, statusImmunities[key]);
            NpcDefinitionLoader.applyMaxHits(definition, cached.name, maxHits[key]);
            if (xpBonuses[key] && !NpcDefinitionLoader.applyCombatXpBonus(definition, cached.name, xpBonuses[key])) xpBonusesDropped++;

            if (Number.isInteger(projectiles[key])) {
                definition.projectileId = projectiles[key];
            }
            if (Number.isInteger(launchGraphics[key])) {
                definition.launchGraphicId = launchGraphics[key];
                const height = animationFile.npcs?.[key]?.launchGraphicHeight;
                if (Number.isInteger(height)) definition.launchGraphicHeight = height;
            }
            if (projectileArcs[key]) definition.projectileArc = projectileArcs[key];
            const againstNpcs = animationFile.npcs?.[key]?.againstNpcs;
            if (againstNpcs) definition.againstNpcs = Object.freeze({ ...againstNpcs });

            // A hand-set respawn wins, then the recorded one; the definition's 25 otherwise.
            const respawn = animationFile.npcs?.[key]?.respawn ?? capturedRespawns[key]?.ticks;
            if (Number.isInteger(respawn) && respawn >= 0) definition.setRespawn(respawn);

            const huntRange = animationFile.npcs?.[key]?.huntRange;
            if (Number.isInteger(huntRange) && huntRange >= 1) definition.setHuntRange(huntRange);

            const blockWalk = animationFile.npcs?.[key]?.blockWalk;
            if (blockWalk === "none" || blockWalk === "all") definition.setBlockWalk(blockWalk);

            const attackRange = animationFile.npcs?.[key]?.attackRange;
            if (Number.isInteger(attackRange) && attackRange >= 1) definition.setAttackRange(attackRange);

            const animation = animations[key];
            if (animation) {
                Object.assign(definition, {
                    attackAnim: animation.anims?.attack ?? definition.getAttackAnim(),
                    defenceAnim: animation.anims?.block ?? definition.getDefenceAnim(),
                    deathAnim: animation.anims?.death ?? definition.getDeathAnim(),
                    spawnAnim: animation.anims?.spawn ?? definition.getSpawnAnim(),
                    deathSound: animation.sounds?.death ?? definition.getDeathSound(),
                    hitSound: animation.sounds?.hit ?? definition.getHitSound(),
                });
            }
            // A hand-set deathTicks wins, then this NPC's captured timing, then the timing every
            // captured NPC with its death animation shares; 2 otherwise.
            const configuredDeathTicks = animationFile.npcs?.[key]?.deathTicks;
            const capturedDeath = capturedDeaths[key];
            if (isDeathTicks(configuredDeathTicks)) {
                definition.deathTicks = configuredDeathTicks;
            } else if (isDeathTicks(capturedDeath?.ticks)) {
                definition.deathTicks = capturedDeath.ticks;
                capturedDeathTicks++;
            } else if (deathTicksBySeq.has(definition.getDeathAnim())) {
                definition.deathTicks = deathTicksBySeq.get(definition.getDeathAnim());
                if (definition.deathTicks !== 2) sequenceDeathTicks++;
            }
            NpcDefinitionLoader.applyCustomCombat(id, definition, animationFile.npcs?.[key]);
        }
        (mismatched > 0 ? console.warn : console.debug)(
            `[npc-definitions] cache-backed; configured stats applied=${applied}, mismatched=${mismatched}, ` +
            `combat XP bonuses dropped=${xpBonusesDropped}, service animations captured=${capturedAnimations}, inferred=${inferredAnimations} (by name=${namedAnimations}), guessed=${guessedAnimations}, by family=${familyAnimations}; death ticks captured=${capturedDeathTicks}, by death animation=${sequenceDeathTicks}`
        );
        return true;
    }

    file(): string {
        return GameConstants.DEFINITIONS_DIRECTORY;
    }

    private read(directory: string, name: string): any {
        return JSON.parse(fs.readFileSync(path.join(directory, name), "utf8"));
    }

    /** The monster dump is a large vendored file; boot without it rather than crash. */
    private readOptional(directory: string, name: string): any {
        const file = path.join(directory, name);
        if (!fs.existsSync(file)) {
            console.warn(`[npc-definitions] ${name} missing - NPC combat stats will fall back to defaults`);
            return null;
        }
        return JSON.parse(fs.readFileSync(file, "utf8"));
    }
}
