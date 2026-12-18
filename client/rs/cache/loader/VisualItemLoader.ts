import { VISUAL_ITEM_MODEL_FIELDS, VISUAL_ITEM_SCALAR_FIELDS, type VisualItem } from "../../../common/cache/VisualItem";
import { VISUAL_MODEL_NAMESPACE } from "../../../common/cache/VisualObject";
import { getCustomDefinitionKey, getCustomDefinitions } from "../../../custom/definitions/CustomDefinitionStore";
import { CustomItemRegistry } from "../../../custom/items/CustomItemRegistry";
import type { ObjType } from "../../config/objtype/ObjType";
import type { ObjTypeLoader } from "../../config/objtype/ObjTypeLoader";

/** Replace complete item visuals after normal item-link processing; preserve authored custom definitions. */
export function withVisualItems(base: ObjTypeLoader, rows: readonly VisualItem[],
    contexts: { inventory: boolean; wearables: boolean } = { inventory: true, wearables: true }): ObjTypeLoader {
    const replacements = new Map<number, VisualItem>();
    for (const row of rows) {
        const model = (id: number) => Number.isSafeInteger(id) && id >= VISUAL_MODEL_NAMESPACE && id < VISUAL_MODEL_NAMESPACE * 2;
        if (!Number.isSafeInteger(row.id) || row.id < 0 || replacements.has(row.id) || VISUAL_ITEM_MODEL_FIELDS.some(field =>
            !model(row[field]) && (field === "model" || row[field] !== -1))) throw new Error(`Invalid visual item models ${row.id}`);
        for (const [from, to, maximum] of [[row.recolorFrom, row.recolorTo, 65535], [row.retextureFrom, row.retextureTo, 32767]] as const) {
            if (!Array.isArray(from) || !Array.isArray(to) || from.length !== to.length ||
                [...from, ...to].some(id => !Number.isSafeInteger(id) || id < 0 || id > maximum)) throw new Error(`Invalid visual item colours ${row.id}`);
        }
        for (const field of VISUAL_ITEM_SCALAR_FIELDS) {
            const value = row[field];
            const min = field === "offsetX2d" || field === "offsetY2d" ? -32768 :
                field === "contrast" ? -640 : field === "ambient" || field.endsWith("Off") ? -128 : 0;
            const max = field === "offsetX2d" || field === "offsetY2d" ? 32767 :
                field === "contrast" ? 635 : field === "ambient" || field.endsWith("Off") ? 127 : 65535;
            if (!Number.isSafeInteger(value) || value < min || value > max) throw new Error(`Invalid visual item ${field} ${row.id}`);
        }
        replacements.set(row.id, row);
    }
    const inventory = new Map<number, ObjType>(), wearables = new Map<number, ObjType>();
    let customKey: string | undefined, customIds = new Set<number>();
    function load(id: number, wearable: boolean): ObjType {
        const current = getCustomDefinitionKey();
        if (current !== customKey) {
            customIds = new Set(getCustomDefinitions().filter(row => row.kind === "item").map(row => row.id));
            inventory.clear(); wearables.clear(); customKey = current;
        }
        const original = () => wearable && base.loadWearable ? base.loadWearable(id) : base.load(id);
        const row = replacements.get(id);
        if (!row || !(wearable ? contexts.wearables : contexts.inventory) || customIds.has(id) || CustomItemRegistry.has(id)) return original();
        const cache = wearable ? wearables : inventory;
        const cached = cache.get(id);
        if (cached) { cache.delete(id); cache.set(id, cached); return cached; }
        const source = original();
        const item: ObjType = Object.assign(Object.create(Object.getPrototypeOf(source)), source);
        for (const field of VISUAL_ITEM_MODEL_FIELDS) item[field] = row[field];
        for (const field of VISUAL_ITEM_SCALAR_FIELDS) item[field] = row[field];
        // Native primary wearable IDs have no separate legacy OSRS Y-offset.
        item.maleOffset = 0; item.femaleOffset = 0;
        item.recolorFrom = row.recolorFrom.slice(); item.recolorTo = row.recolorTo.slice();
        item.retextureFrom = row.retextureFrom.slice(); item.retextureTo = row.retextureTo.slice();
        cache.set(id, item);
        if (cache.size > 4096) cache.delete(cache.keys().next().value!);
        return item;
    }
    return {
        getCount: () => base.getCount(),
        clearCache() { inventory.clear(); wearables.clear(); base.clearCache(); },
        load(id: number) { return load(id, false); },
        loadWearable(id: number) { return load(id, true); },
    };
}
