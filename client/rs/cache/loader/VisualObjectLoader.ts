import { TITLE_SCENERY_NAMESPACE, VISUAL_MODEL_NAMESPACE, type VisualObject } from "../../../common/cache/VisualObject";
import { isVisualSequenceId } from "../../../common/cache/VisualAssetBundle";
import { getCustomDefinitionKey, getCustomDefinitions } from "../../../custom/definitions/CustomDefinitionStore";
import type { LocType } from "../../config/loctype/LocType";
import type { LocTypeLoader } from "../../config/loctype/LocTypeLoader";

function validate(row: VisualObject): void {
    const integer = (value: number) => Number.isSafeInteger(value);
    if (!integer(row.id) || row.id < 0 || !Array.isArray(row.models) ||
        row.models.some(group => !Array.isArray(group) || group.some(id => !integer(id) || id < VISUAL_MODEL_NAMESPACE || id >= VISUAL_MODEL_NAMESPACE * 2)) ||
        (row.types && (row.types.length !== row.models.length || row.types.some(type => !integer(type) || type < 0 || type > 22)))) {
        throw new Error(`Invalid visual object models ${row.id}`);
    }
    if (row.visualSequenceId !== undefined && !isVisualSequenceId(row.visualSequenceId)) {
        throw new Error(`Invalid visual object animation ${row.id}`);
    }
    const title = row.titlePlacement;
    if (title && (row.id < TITLE_SCENERY_NAMESPACE || row.id >= TITLE_SCENERY_NAMESPACE * 2 ||
        ![title.sizeX, title.sizeY].every(size => integer(size) && size >= 1 && size <= 255) ||
        !integer(title.decorDisplacement) || title.decorDisplacement < 0 || title.decorDisplacement > 65535 ||
        typeof title.clipped !== "boolean" || typeof title.seqRandomStart !== "boolean" ||
        (title.staticFloorDecoration !== undefined && typeof title.staticFloorDecoration !== "boolean"))) {
        throw new Error(`Invalid title scenery ${row.id}`);
    }
    const morph = title?.morph;
    if (morph && (![morph.varbit, morph.varp].every(id => integer(id) && id >= -1 && id < 65535) ||
        !Array.isArray(morph.locIds) || morph.locIds.length < 2 || morph.locIds.length > 257 ||
        !morph.locIds.every(id => id === -1 || integer(id) && id >= TITLE_SCENERY_NAMESPACE && id < TITLE_SCENERY_NAMESPACE * 2))) {
        throw new Error(`Invalid title scenery morph ${row.id}`);
    }
    for (const [from, to, maximum] of [[row.recolorFrom, row.recolorTo, 65535], [row.retextureFrom, row.retextureTo, 32767]] as const) {
        if (!Array.isArray(from) || !Array.isArray(to) || from.length !== to.length ||
            [...from, ...to].some(id => !integer(id) || id < 0 || id > maximum)) throw new Error(`Invalid visual object colours ${row.id}`);
    }
    for (const key of ["modelSizeX", "modelSizeHeight", "modelSizeY", "offsetX", "offsetHeight", "offsetY", "ambient", "contrast",
        "contouredGround", "contourGroundType", "contourGroundParam"] as const) {
        if (!integer(row[key])) throw new Error(`Invalid visual object field ${key}`);
    }
    if (row.contourGroundType < 0 || row.contourGroundType > (title ? 5 : 2) || typeof row.isRotated !== "boolean" || typeof row.mergeNormals !== "boolean") {
        throw new Error(`Unsupported visual object flags ${row.id}`);
    }
}

/** Replace only rendering fields on cloned OSRS definitions. Server-authored locs take precedence. */
export function withVisualObjects(base: LocTypeLoader, rows: readonly VisualObject[],
    modelAliases: ReadonlyMap<number, number> = new Map(), modelAliasExclusions: ReadonlySet<number> = new Set()): LocTypeLoader {
    const replacements = new Map<number, VisualObject>();
    for (const row of rows) {
        validate(row);
        if (replacements.has(row.id)) throw new Error(`Duplicate visual object ${row.id}`);
        replacements.set(row.id, row);
    }
    const cache = new Map<number, LocType>();
    let customKey: string | undefined;
    let customIds = new Set<number>();
    const syncCustom = () => {
        const current = getCustomDefinitionKey();
        if (current === customKey) return;
        customIds = new Set(getCustomDefinitions().filter(row => row.kind === "loc").map(row => row.id));
        cache.clear();
        customKey = current;
    };
    return {
        getCount: () => base.getCount(),
        clearCache() { cache.clear(); base.clearCache(); },
        load(id: number) {
            syncCustom();
            const row = replacements.get(id);
            if (customIds.has(id) || (!row && (!modelAliases.size || modelAliasExclusions.has(id)))) return base.load(id);
            const cached = cache.get(id);
            if (cached) { cache.delete(id); cache.set(id, cached); return cached; }
            const original = base.load(id);
            if (!row && !original.models?.some(group => group.some(model => modelAliases.has(model)))) return original;
            const result: LocType = Object.assign(Object.create(Object.getPrototypeOf(original)), original);
            if (row) {
                result.models = row.models.map(group => group.slice());
                result.types = row.types?.slice();
                result.visualSequenceId = row.visualSequenceId;
                result.recolorFrom = row.recolorFrom.slice(); result.recolorTo = row.recolorTo.slice();
                result.retextureFrom = row.retextureFrom.slice(); result.retextureTo = row.retextureTo.slice();
                for (const key of ["modelSizeX", "modelSizeHeight", "modelSizeY", "offsetX", "offsetHeight", "offsetY", "isRotated",
                    "ambient", "contrast", "mergeNormals", "contouredGround", "contourGroundType", "contourGroundParam"] as const) {
                    (result[key] as number | boolean) = row[key];
                }
            } else {
                result.models = original.models.map(group => group.map(model => modelAliases.get(model) ?? model));
            }
            if (row?.titlePlacement) {
                const { sizeX, sizeY, clipped, decorDisplacement, seqRandomStart, morph } = row.titlePlacement;
                result.sizeX = sizeX;
                result.sizeY = sizeY;
                result.clipped = clipped;
                result.decorDisplacement = decorDisplacement;
                result.seqRandomStart = seqRandomStart;
                result.visualOnly = true;
                result.isInteractive = 0;
                result.clipType = 0;
                result.blocksProjectile = false;
                if (morph) {
                    result.transformVarbit = morph.varbit;
                    result.transformVarp = morph.varp;
                    result.transforms = morph.locIds.slice();
                }
            }
            cache.set(id, result);
            if (cache.size > 4096) cache.delete(cache.keys().next().value!);
            return result;
        },
    };
}
