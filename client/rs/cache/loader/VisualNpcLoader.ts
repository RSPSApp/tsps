import type { VisualNpc } from "../../../common/cache/VisualNpc";
import { isVisualSequenceId } from "../../../common/cache/VisualAssetBundle";
import { VISUAL_MODEL_NAMESPACE } from "../../../common/cache/VisualObject";
import { getCustomDefinitionKey, getCustomDefinitions } from "../../../custom/definitions/CustomDefinitionStore";
import type { NpcType } from "../../config/npctype/NpcType";
import type { NpcTypeLoader } from "../../config/npctype/NpcTypeLoader";

export function withVisualNpcs(base: NpcTypeLoader, rows: readonly VisualNpc[],
    modelAliases: ReadonlyMap<number, number> = new Map(), modelAliasExclusions: ReadonlySet<number> = new Set()): NpcTypeLoader {
    const replacements = new Map<number, VisualNpc>();
    for (const row of rows) {
        const model = (id: number) => Number.isSafeInteger(id) && id >= VISUAL_MODEL_NAMESPACE && id < VISUAL_MODEL_NAMESPACE * 2;
        if (!Number.isSafeInteger(row.id) || row.id < 0 || replacements.has(row.id) ||
            !Array.isArray(row.modelIds) || row.modelIds.some(id => !model(id)) ||
            !Array.isArray(row.chatheadModelIds) || row.chatheadModelIds.some(id => !model(id))) throw new Error(`Invalid visual NPC models ${row.id}`);
        for (const sequence of [row.visualIdleSequenceId, row.visualWalkSequenceId]) {
            if (sequence !== undefined && (!row.modelIds.length || !isVisualSequenceId(sequence))) {
                throw new Error(`Invalid visual NPC sequence ${row.id}`);
            }
        }
        if (row.modelOffsets && (row.modelOffsets.length !== row.modelIds.length || row.modelOffsets.some(offset => offset !== null &&
            (!Array.isArray(offset) || offset.length !== 3 || offset.some(value => !Number.isInteger(value) || value < -128 || value > 127))))) {
            throw new Error(`Invalid visual NPC model offsets ${row.id}`);
        }
        for (const [from, to, maximum] of [[row.recolorFrom, row.recolorTo, 65535], [row.retextureFrom, row.retextureTo, 32767]] as const) {
            if (!Array.isArray(from) || !Array.isArray(to) || from.length !== to.length ||
                [...from, ...to].some(id => !Number.isSafeInteger(id) || id < 0 || id > maximum)) throw new Error(`Invalid visual NPC colours ${row.id}`);
        }
        if (![row.widthScale, row.heightScale, row.ambient, row.contrast].every(Number.isSafeInteger)) throw new Error(`Invalid visual NPC scale ${row.id}`);
        replacements.set(row.id, row);
    }
    const cache = new Map<number, NpcType>();
    let customKey: string | undefined, customIds = new Set<number>();
    return {
        getCount: () => base.getCount(),
        clearCache() { cache.clear(); base.clearCache(); },
        load(id: number) {
            const current = getCustomDefinitionKey();
            if (current !== customKey) {
                customIds = new Set(getCustomDefinitions().filter(row => row.kind === "npc").map(row => row.id));
                cache.clear(); customKey = current;
            }
            const row = replacements.get(id);
            if (customIds.has(id) || (!row && (!modelAliases.size || modelAliasExclusions.has(id)))) return base.load(id);
            const cached = cache.get(id);
            if (cached) { cache.delete(id); cache.set(id, cached); return cached; }
            const original = base.load(id);
            if (!row && !original.modelIds?.some(model => modelAliases.has(model)) &&
                !original.chatheadModelIds?.some(model => modelAliases.has(model))) return original;
            const npc: NpcType = Object.assign(Object.create(Object.getPrototypeOf(original)), original);
            if (row) {
                npc.modelIds = row.modelIds.slice(); npc.chatheadModelIds = row.chatheadModelIds.slice();
                npc.visualIdleSequenceId = row.visualIdleSequenceId;
                npc.visualWalkSequenceId = row.visualWalkSequenceId;
                npc.modelOffsets = row.modelOffsets?.map(offset => offset ? [...offset] : null);
                npc.recolorFrom = row.recolorFrom.slice(); npc.recolorTo = row.recolorTo.slice();
                npc.retextureFrom = row.retextureFrom.slice(); npc.retextureTo = row.retextureTo.slice();
                npc.widthScale = row.widthScale; npc.heightScale = row.heightScale; npc.ambient = row.ambient; npc.contrast = row.contrast;
            } else {
                const model = (id: number) => modelAliases.get(id) ?? id;
                npc.modelIds = original.modelIds?.map(model);
                npc.chatheadModelIds = original.chatheadModelIds?.map(model);
            }
            cache.set(id, npc);
            if (cache.size > 4096) cache.delete(cache.keys().next().value!);
            return npc;
        },
    };
}
