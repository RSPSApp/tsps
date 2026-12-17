import type { RoofTile } from "../game/roof/RoofVisibility";
import type { MapManager, MapSquare } from "../game/MapManager";
import { Scene } from "../rs/scene/Scene";
import type { DrawRange } from "./DrawRange";

/** Map-local rows of the first hidden plane. Zero leaves the whole column visible. */
export interface RoofPlaneMask {
    readonly span: number;
    readonly planes: Uint8Array;
}

/** Apply the native plane cutoff to a single draw range. */
export function roofRangeVisible(
    range: DrawRange,
    plane: number,
    planeLimit: number,
    mask?: RoofPlaneMask,
): boolean {
    if (plane > planeLimit) return false;
    if (!mask || plane === 0) return true;
    const tile = range.roofTile;
    if (!tile) return true;
    const [x, y] = tile;
    if (x < 0 || y < 0 || x >= mask.span || y >= mask.span) return true;
    const hiddenPlane = mask.planes[y * mask.span + x];
    return hiddenPlane === 0 || plane < hiddenPlane;
}

export class RoofCutaway<T extends MapSquare> {
    private masks = new Map<T, RoofPlaneMask>();
    revision = 0;

    getMask(map: T): RoofPlaneMask | undefined {
        return this.masks.get(map);
    }

    update(manager: MapManager<T>, tiles: readonly RoofTile[] | undefined): void {
        if (!tiles?.length && this.masks.size === 0) return;

        const masks = new Map<T, RoofPlaneMask>();
        for (const { x, y, plane } of tiles ?? []) {
            const map = manager.getMapForWorldTile(x, y);
            if (!map || map.farOnly) continue;
            const span = map.getLocalTileSpan?.() ?? Scene.MAP_SQUARE_SIZE;
            const localX = x - (map.getRenderBaseTileX?.() ?? map.mapX * Scene.MAP_SQUARE_SIZE);
            const localY = y - (map.getRenderBaseTileY?.() ?? map.mapY * Scene.MAP_SQUARE_SIZE);
            if (localX < 0 || localY < 0 || localX >= span || localY >= span) continue;
            let mask = masks.get(map);
            if (!mask) {
                mask = { span, planes: new Uint8Array(span * span) };
                masks.set(map, mask);
            }
            const index = localY * span + localX;
            const firstHiddenPlane = plane + 1;
            const previous = mask.planes[index];
            mask.planes[index] = previous ? Math.min(previous, firstHiddenPlane) : firstHiddenPlane;
        }

        let changed = masks.size !== this.masks.size;
        for (const [map, mask] of masks) {
            const previous = this.masks.get(map);
            if (!previous || mask.span !== previous.span ||
                mask.planes.some((plane, i) => plane !== previous.planes[i])) changed = true;
        }
        if (changed) {
            this.masks = masks;
            this.revision++;
        }
    }
}
