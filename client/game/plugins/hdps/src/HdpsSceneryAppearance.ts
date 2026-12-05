import { TITLE_SCENERY_NAMESPACE } from "../../../../common/cache/VisualObject";
import type { GeometryPluginHooks, SceneryAppearance } from "../../GeometryPluginHooks";
import type { SceneryPlacement } from "../../../../rs/scene/SceneBuilder";
import { countSceneryPlacements, decodeHdosMergedScenery, FLOOR_DECORATION_SHAPE, sceneryPlacementKey } from "./HdosMergedScenery";
import { hasPlacementModel } from "./HdpsTitleScenery";

function layoutKey(position: number, attributes: number): number {
    const shape = attributes >> 2;
    const slot = shape < 4 ? 0 : shape < 9 ? 1 : shape < 12 ? 2 : 3;
    // Adjacent planes in a column can exchange pieces of the same scenery.
    return (position & 4095) * 4 + slot;
}

/** Resolve unchanged aliases and structural edits in the same authored map stream. */
export const createHdpsSceneryAppearance: NonNullable<GeometryPluginHooks["createSceneryAppearance"]> =
    (bundle, caches) => {
        const definitions = new Map((bundle.objects ?? [])
            .filter(row => row.titlePlacement && !row.titlePlacement.morph && row.visualSequenceId === undefined)
            .map(row => [row.id, row]));
        if (!definitions.size) return;

        const memo = new WeakMap<Int8Array, { x: number; z: number; resolve?: SceneryAppearance }>();
        return (x, z, original) => {
            const previous = memo.get(original);
            if (previous?.x === x && previous.z === z) return previous.resolve;
            let resolve: SceneryAppearance | undefined;
            try {
                const archive = caches.readNamedFile("hdps", 5, `ml${x}_${z}`, 0);
                const merged = archive && decodeHdosMergedScenery(archive, original);
                if (merged) {
                    const base = countSceneryPlacements(original);
                    const matches = new Map<number, { alias: number; count: number }>();
                    const edits = new Map<number, {
                        originals: SceneryPlacement[];
                        removed: SceneryPlacement[];
                        added: SceneryPlacement[];
                        unsupported?: boolean;
                    }>();
                    const editFor = (position: number, attributes: number) => {
                        const key = layoutKey(position, attributes);
                        let edit = edits.get(key);
                        if (!edit) {
                            edit = { originals: [], removed: [], added: [] };
                            edits.set(key, edit);
                        }
                        return edit;
                    };
                    for (const { originalId, nativeId, position, attributes } of merged) {
                        const sourceId = originalId ?? nativeId;
                        const key = sourceId === undefined ? -1 : sceneryPlacementKey(sourceId, position, attributes);
                        const alias = nativeId === undefined ? -1 : TITLE_SCENERY_NAMESPACE + nativeId;
                        const definition = definitions.get(alias);
                        const supported = definition && hasPlacementModel(definition, attributes) ? alias : -1;
                        if (!base.has(key)) {
                            if ((attributes >> 2) === FLOOR_DECORATION_SHAPE) continue;
                            const edit = editFor(position, attributes);
                            if (supported < 0) edit.unsupported = true;
                            else edit.added.push({ id: alias, position, attributes });
                            continue;
                        }
                        const match = matches.get(key);
                        if (match) {
                            match.count++;
                            if (match.alias !== supported) match.alias = -1;
                        } else {
                            matches.set(key, { alias: supported, count: 1 });
                        }
                    }
                    const aliases = new Map<number, number>();
                    for (const [key, match] of matches) {
                        if (match.alias >= 0 && base.get(key)?.count === match.count) aliases.set(key, match.alias);
                    }
                    for (const [key, { originalId: id, position, attributes, count }] of base) {
                        if ((attributes >> 2) === FLOOR_DECORATION_SHAPE) continue;
                        const match = matches.get(key);
                        if (match?.count === count) continue;
                        const edit = editFor(position, attributes);
                        if (match) edit.unsupported = true;
                        else edit.removed.push({ id, position, attributes });
                    }
                    for (const { originalId: id, position, attributes } of base.values()) {
                        if ((attributes >> 2) === FLOOR_DECORATION_SHAPE) continue;
                        edits.get(layoutKey(position, attributes))?.originals.push({ id, position, attributes });
                    }
                    const layout = [...edits.values()].filter(edit => !edit.unsupported);
                    if (aliases.size || layout.length) {
                        resolve = (id, position, attributes) => aliases.get(sceneryPlacementKey(id, position, attributes));
                        if (layout.length) resolve.layout = layout;
                    }
                }
            } catch {
                // An unsupported archive leaves the gameplay scene on its regular model path.
            }
            memo.set(original, { x, z, resolve });
            return resolve;
        };
    };
