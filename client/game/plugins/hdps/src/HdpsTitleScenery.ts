import { TITLE_SCENERY_NAMESPACE, type VisualObject, type VisualSceneryMorph } from "../../../../common/cache/VisualObject";
import type { GeometryPluginHooks } from "../../GeometryPluginHooks";
import type { LocType } from "../../../../rs/config/loctype/LocType";
import { decodeHdosMergedScenery, encodeTitleScenery, FLOOR_DECORATION_SHAPE, originalFloorDecorationPositions,
    originalSceneryKeys, sceneryPlacementKey, type HdosPlacement } from "./HdosMergedScenery";

export function hasPlacementModel(row: VisualObject, attributes: number): boolean {
    const shape = attributes >> 2;
    // SceneBuilder requests the straight base mesh for diagonals and wall decoration variants.
    const modelType = shape === 11 ? 10 : shape >= 4 && shape <= 8 ? 4 : shape;
    const index = row.types ? row.types.indexOf(modelType) : modelType === 10 ? 0 : -1;
    return index >= 0 && !!row.models[index]?.length;
}

function hasCompatibleMorph(morph: VisualSceneryMorph, original: LocType, attributes: number,
    definitions: ReadonlyMap<number, VisualObject>): boolean {
    const { locIds, varbit, varp } = morph;
    const originalIds = original.transforms;
    if (!originalIds || originalIds.length !== locIds.length ||
        original.transformVarbit !== varbit || original.transformVarp !== varp) return false;
    const fallback = locIds[locIds.length - 1];
    const originalFallback = originalIds[originalIds.length - 1];
    let hasModel = false;
    for (const [index, id] of locIds.entries()) {
        const missing = id === -1 && fallback === -1;
        if (missing !== (originalIds[index] === -1 && originalFallback === -1)) return false;
        if (id === -1) continue;
        const child = definitions.get(id);
        if (!child || child.titlePlacement?.morph || !hasPlacementModel(child, attributes)) return false;
        hasModel = true;
    }
    return hasModel;
}

export const createHdpsTitleScenery: NonNullable<GeometryPluginHooks["createTitleScenery"]> = (bundle, caches, factory) => {
    const nativeDefinitions = new Map((bundle.objects ?? []).filter(row => row.titlePlacement).map(row => [row.id, row]));
    if (!nativeDefinitions.size) return;

    const memo = new WeakMap<Int8Array, { x: number; z: number; scenery?: Int8Array }>();
    return (x, z, original) => {
        const saved = memo.get(original);
        if (saved?.x === x && saved.z === z) return saved.scenery;
        let scenery: Int8Array | undefined;
        try {
            const archive = caches.readNamedFile("hdps", 5, `ml${x}_${z}`, 0);
            const placements = archive && decodeHdosMergedScenery(archive, original);
            if (placements) {
                const rows: Array<HdosPlacement & { id: number }> = [];
                let originalKeys: Set<number> | undefined;
                let missing = false;
                let translated = false;
                for (const placement of placements) {
                    const { originalId, nativeId, position, attributes } = placement;
                    const alias = nativeId === undefined ? -1 : TITLE_SCENERY_NAMESPACE + nativeId;
                    const definition = nativeDefinitions.get(alias);
                    const morph = definition?.titlePlacement?.morph;
                    const direct = definition && !morph && hasPlacementModel(definition, attributes);
                    const fallback = direct ? undefined : originalId ?? (nativeId !== undefined &&
                        (originalKeys ??= originalSceneryKeys(original)).has(sceneryPlacementKey(nativeId, position, attributes)) ? nativeId : undefined);
                    if (direct || (morph && fallback !== undefined &&
                        hasCompatibleMorph(morph, factory.getLocTypeLoader().load(fallback), attributes, nativeDefinitions))) {
                        rows.push({ ...placement, id: alias });
                        translated = true;
                    } else if (fallback !== undefined) {
                        rows.push({ ...placement, id: fallback });
                    } else {
                        missing = true;
                    }
                }
                if (translated || !missing) scenery = encodeTitleScenery(rows);
            }
        } catch {
            // Keep the original location stream if the archive fails to decode.
        }
        memo.set(original, { x, z, scenery });
        return scenery;
    };
};

export const createHdpsSceneryDecorations: NonNullable<GeometryPluginHooks["createSceneryDecorations"]> = (bundle, caches) => {
    const definitions = new Map((bundle.objects ?? []).filter(row => row.titlePlacement?.staticFloorDecoration)
        .map(row => [row.id, row]));
    if (!definitions.size) return;
    type Decoration = { id: number; position: number; rotation: number };
    const memo = new WeakMap<Int8Array, { x: number; z: number; decorations?: readonly Decoration[] }>();
    return (x, z, original) => {
        const saved = memo.get(original);
        if (saved?.x === x && saved.z === z) return saved.decorations;
        let decorations: Decoration[] | undefined;
        try {
            const archive = caches.readNamedFile("hdps", 5, `ml${x}_${z}`, 0);
            const placements = archive && decodeHdosMergedScenery(archive, original);
            if (placements) {
                const counts = new Map<number, number>();
                for (const { position, attributes } of placements) {
                    if ((attributes >> 2) === FLOOR_DECORATION_SHAPE) counts.set(position, (counts.get(position) ?? 0) + 1);
                }
                const occupied = originalFloorDecorationPositions(original);
                for (const { originalId, nativeId, position, attributes } of placements) {
                    if (originalId !== undefined || nativeId === undefined || (attributes >> 2) !== FLOOR_DECORATION_SHAPE ||
                        counts.get(position) !== 1 || occupied.has(position)) continue;
                    const id = TITLE_SCENERY_NAMESPACE + nativeId;
                    const definition = definitions.get(id);
                    if (!definition || !hasPlacementModel(definition, attributes)) continue;
                    (decorations ??= []).push({ id, position, rotation: attributes & 3 });
                }
            }
        } catch {
            // Incompatible scenery archives never add gameplay-region decorations.
            decorations = undefined;
        }
        memo.set(original, { x, z, decorations });
        return decorations;
    };
};
