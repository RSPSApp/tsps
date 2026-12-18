import type { VisualKit } from "../../../common/cache/VisualKit";
import { VISUAL_MODEL_NAMESPACE } from "../../../common/cache/VisualObject";
import type { IdkType } from "../../config/idktype/IdkType";
import type { IdkTypeLoader } from "../../config/idktype/IdkTypeLoader";

/** Replace complete native kit references, so modern OSRS parts cannot mix with older HD limbs. */
export function withVisualKits(base: IdkTypeLoader, rows: readonly VisualKit[]): IdkTypeLoader {
    const replacements = new Map<number, VisualKit>();
    for (const row of rows) {
        const modelId = (id: number) => Number.isSafeInteger(id) && id >= VISUAL_MODEL_NAMESPACE && id < VISUAL_MODEL_NAMESPACE * 2;
        if (!Number.isSafeInteger(row.id) || row.id < 0 || replacements.has(row.id) || !Array.isArray(row.modelIds) ||
            row.modelIds.some(id => !modelId(id)) || !Array.isArray(row.ifModelIds) || row.ifModelIds.some(id => id !== -1 && !modelId(id))) {
            throw new Error(`Invalid visual kit models ${row.id}`);
        }
        for (const [from, to, maximum] of [[row.recolorFrom, row.recolorTo, 65535], [row.retextureFrom, row.retextureTo, 32767]] as const) {
            if (!Array.isArray(from) || !Array.isArray(to) || from.length !== to.length ||
                [...from, ...to].some(id => !Number.isSafeInteger(id) || id < 0 || id > maximum)) throw new Error(`Invalid visual kit colours ${row.id}`);
        }
        replacements.set(row.id, row);
    }
    const cache = new Map<number, IdkType>();
    return {
        getCount: () => base.getCount(),
        clearCache() { cache.clear(); base.clearCache(); },
        load(id: number) {
            const row = replacements.get(id);
            if (!row) return base.load(id);
            const existing = cache.get(id);
            if (existing) return existing;
            const original = base.load(id);
            const kit: IdkType = Object.assign(Object.create(Object.getPrototypeOf(original)), original);
            kit.modelIds = row.modelIds.slice(); kit.ifModelIds = row.ifModelIds.slice();
            kit.recolorFrom = row.recolorFrom.slice(); kit.recolorTo = row.recolorTo.slice();
            kit.retextureFrom = row.retextureFrom.slice(); kit.retextureTo = row.retextureTo.slice();
            cache.set(id, kit);
            return kit;
        },
    };
}
