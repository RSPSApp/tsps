import type { NpcType } from "../../rs/config/npctype/NpcType";
import type { NpcTypeLoader } from "../../rs/config/npctype/NpcTypeLoader";
import { npcModelOverrideFor } from "./NpcModelOverrideRegistry";

/** What `like` takes from the other type: how it looks, not how it moves or what it is called. */
const LOOK = [
    "modelIds", "recolorFrom", "recolorTo", "retextureFrom", "retextureTo", "ambient", "contrast", "widthScale", "heightScale",
] as const;

/**
 * Wrapping NpcTypeLoader that resolves the synthetic ids registered by
 * NpcModelOverrideRegistry: a clone of the base type with the overridden model slots replaced,
 * then the type customisation's whole model list, recolours, name and combat level. Everything
 * else (size, animations, actions) stays the cache's.
 */
export class CustomNpcTypeLoader implements NpcTypeLoader {
    private readonly customCache = new Map<number, NpcType>();

    constructor(private readonly base: NpcTypeLoader) {}

    load(id: number): NpcType {
        const override = npcModelOverrideFor(id);
        if (!override) {
            return this.base.load(id);
        }
        const cached = this.customCache.get(id);
        if (cached) {
            return cached;
        }
        console.info("[npc-models] resolving synthetic type", id, "base", override.baseId, "models", JSON.stringify(override.models));
        const baseType = this.base.load(override.baseId);
        const clone = Object.assign(Object.create(Object.getPrototypeOf(baseType)), baseType) as NpcType;
        const models = (baseType.modelIds ?? []).slice();
        for (const entry of override.models) {
            if (entry.slot >= 0 && entry.slot < models.length) {
                models[entry.slot] = entry.modelId | 0;
            }
        }
        clone.modelIds = models;
        const type = override.type;
        if (type?.like !== undefined) {
            const look = this.base.load(type.like);
            for (const field of LOOK) (clone as any)[field] = look[field];
        }
        if (type?.size !== undefined) {
            clone.widthScale = Math.round(clone.widthScale * type.size);
            clone.heightScale = Math.round(clone.heightScale * type.size);
        }
        if (type?.models) clone.modelIds = type.models.map((model) => model | 0);
        if (type?.recolours) {
            clone.recolorFrom = type.recolours.map((pair) => pair.from | 0);
            clone.recolorTo = type.recolours.map((pair) => pair.to | 0);
        }
        if (type?.name !== undefined) clone.name = type.name;
        if (type?.combatLevel !== undefined) clone.combatLevel = type.combatLevel | 0;
        if (type?.noOps) clone.actions = [];
        // A multi NPC shows another type per player (a varbit picks it), so the name and level
        // have to follow it there: live renames Scrambled!'s egg this way.
        if (baseType.transforms && (type?.name !== undefined || type?.combatLevel !== undefined || type?.noOps)) {
            clone.transform = (varManager, loader) => {
                const form = baseType.transform(varManager, loader);
                if (!form) return form;
                const shown = Object.assign(Object.create(Object.getPrototypeOf(form)), form) as NpcType;
                if (type.name !== undefined) shown.name = type.name;
                if (type.combatLevel !== undefined) shown.combatLevel = type.combatLevel | 0;
                if (type.noOps) shown.actions = [];
                return shown;
            };
        }
        (clone as { id: number }).id = id | 0;
        this.customCache.set(id, clone);
        return clone;
    }

    getCount(): number {
        return this.base.getCount();
    }

    clearCache(): void {
        this.customCache.clear();
        this.base.clearCache();
    }
}
