import { Frustum } from "../game/Frustum";
import { DrawRange } from "./DrawRange";
import { mapAreaAt } from "./MapAreas";

const box = [[0, 0, 0], [0, 0, 0]];
interface SceneryCullBounds {
    length: number;
    bounds?: number[];
    chunks?: number[]; // min X/Z, max X/Z of 8-tile chunk origins
}

// Draw range arrays belong to a geometry upload. Animated poses change only the
// index span; their bounds already include all frames. Rebuilds replace the arrays.
const cullBounds = new WeakMap<readonly DrawRange[], SceneryCullBounds>();

/** Bounds of ranges `from`..`to` (exclusive); undefined where any range lacks them. */
function rangeBounds(ranges: readonly DrawRange[], from: number, to: number): SceneryCullBounds {
    let bounds = ranges[from]?.bounds?.slice();
    const first = ranges[from]?.chunk;
    let chunks = first ? [first[0], first[1], first[0], first[1]] : undefined;
    for (let i = from + 1; i < to; i++) {
        const next = ranges[i]?.bounds;
        if (!next) bounds = undefined;
        if (bounds && next) {
            for (let axis = 0; axis < 3; axis++) {
                bounds[axis] = Math.min(bounds[axis], next[axis]);
                bounds[axis + 3] = Math.max(bounds[axis + 3], next[axis + 3]);
            }
        }
        const chunk = ranges[i]?.chunk;
        if (!chunk) chunks = undefined;
        if (chunks && chunk) {
            chunks[0] = Math.min(chunks[0], chunk[0]);
            chunks[1] = Math.min(chunks[1], chunk[1]);
            chunks[2] = Math.max(chunks[2], chunk[0]);
            chunks[3] = Math.max(chunks[3], chunk[1]);
        }
        if (!bounds && !chunks) break;
    }
    return { bounds, chunks, length: to - from };
}

function sceneryBatchBounds(ranges: readonly DrawRange[]): SceneryCullBounds {
    const cached = cullBounds.get(ranges);
    if (cached?.length === ranges.length) return cached;
    const result = rangeBounds(ranges, 0, ranges.length);
    cullBounds.set(ranges, result);
    return result;
}

/** Ranges per culling block: the draw bundles' size, so a block never splits a merged draw. */
export const SCENERY_CULL_BLOCK = 32;
const blockBounds = new WeakMap<readonly DrawRange[], { length: number; blocks: SceneryCullBounds[] }>();

function sceneryBlockBounds(ranges: readonly DrawRange[], block: number): SceneryCullBounds {
    let cached = blockBounds.get(ranges);
    if (cached?.length !== ranges.length) {
        cached = { length: ranges.length, blocks: [] };
        blockBounds.set(ranges, cached);
    }
    const from = block * SCENERY_CULL_BLOCK;
    return (cached.blocks[block] ??= rangeBounds(ranges, from, Math.min(ranges.length, from + SCENERY_CULL_BLOCK)));
}

/** Whether a range stands in the area drawn (MapAreas.ts). One that records no place stays. */
export function sceneryRangeInArea(range: DrawRange, baseX: number, baseZ: number, area: number): boolean {
    const { chunk, bounds } = range;
    if (chunk) return mapAreaAt(baseX + chunk[0], baseZ + chunk[1]) === area;
    return !bounds || mapAreaAt(baseX + (bounds[0] + bounds[3]) / 2, baseZ + (bounds[2] + bounds[5]) / 2) === area;
}

export function sceneryRangeVisible(range: DrawRange, baseX: number, baseZ: number,
    playerX: number, playerZ: number, distance: number, lodDistance: number, lod: boolean,
    camera: Frustum, shadow?: Frustum, boundsContained = false): boolean {
    if (!shadow && range.chunk) {
        const x = range.chunk[0] + baseX, z = range.chunk[1] + baseZ;
        const near = Math.max(x - playerX, playerX - x - 8, z - playerZ, playerZ - z - 8, 0);
        if ((near > lodDistance) !== lod) return false;
    }
    const bounds = range.bounds;
    // Animation ranges without bounds stay conservative rather than disappearing.
    if (!bounds || boundsContained) return true;
    return sceneryBoundsVisible(bounds, baseX, baseZ, playerX, playerZ, distance, camera, shadow);
}

export function sceneryBoundsVisible(bounds: readonly number[], baseX: number, baseZ: number,
    playerX: number, playerZ: number, distance: number, camera: Frustum, shadow?: Frustum): boolean {
    box[0][0] = bounds[0] + baseX; box[0][1] = bounds[1]; box[0][2] = bounds[2] + baseZ;
    box[1][0] = bounds[3] + baseX; box[1][1] = bounds[4]; box[1][2] = bounds[5] + baseZ;
    if (shadow) return shadow.intersectsBox(box);
    const near = Math.max(box[0][0] - playerX, playerX - box[1][0], box[0][2] - playerZ, playerZ - box[1][2], 0);
    return near <= distance && camera.intersectsBox(box);
}

/** Classify a batch, using the exact same volume as the individual range filter. */
function sceneryBoundsVisibility(bounds: readonly number[] | undefined, baseX: number, baseZ: number,
    playerX: number, playerZ: number, distance: number, camera: Frustum, shadow?: Frustum): -1 | 0 | 1 {
    if (!bounds) return 0;
    box[0][0] = bounds[0] + baseX; box[0][1] = bounds[1]; box[0][2] = bounds[2] + baseZ;
    box[1][0] = bounds[3] + baseX; box[1][1] = bounds[4]; box[1][2] = bounds[5] + baseZ;
    let withinDistance = true;
    if (!shadow) {
        const near = Math.max(box[0][0] - playerX, playerX - box[1][0], box[0][2] - playerZ, playerZ - box[1][2], 0);
        if (near > distance) return -1;
        const far = Math.max(playerX - box[0][0], box[1][0] - playerX, playerZ - box[0][2], box[1][2] - playerZ);
        withinDistance = far <= distance;
    }
    const frustum = shadow ?? camera;
    const visible = frustum.classifyBox?.(box) ?? (frustum.intersectsBox(box) ? 0 : -1);
    return visible === 1 && !withinDistance ? 0 : visible;
}

/** Reject a whole batch of the wrong detail tier or avoid repeated contained bounds tests. */
export function sceneryBatchVisibility(ranges: readonly DrawRange[], baseX: number, baseZ: number,
    playerX: number, playerZ: number, distance: number, lodDistance: number, lod: boolean,
    camera: Frustum, shadow?: Frustum): -1 | 0 | 1 {
    if (ranges.length <= 1) return 0;
    return sceneryCullVisibility(sceneryBatchBounds(ranges), baseX, baseZ, playerX, playerZ, distance,
        lodDistance, lod, camera, shadow);
}

/**
 * The same classification for one block of SCENERY_CULL_BLOCK ranges, for batches that straddle
 * the view: a block wholly outside is skipped, and one wholly inside skips its ranges' tests.
 */
export function sceneryBlockVisibility(ranges: readonly DrawRange[], block: number, baseX: number, baseZ: number,
    playerX: number, playerZ: number, distance: number, lodDistance: number, lod: boolean,
    camera: Frustum, shadow?: Frustum): -1 | 0 | 1 {
    const bounds = sceneryBlockBounds(ranges, block);
    if (bounds.length <= 1) return 0;
    return sceneryCullVisibility(bounds, baseX, baseZ, playerX, playerZ, distance, lodDistance, lod, camera, shadow);
}

function sceneryCullVisibility({ bounds, chunks }: SceneryCullBounds, baseX: number, baseZ: number,
    playerX: number, playerZ: number, distance: number, lodDistance: number, lod: boolean,
    camera: Frustum, shadow?: Frustum): -1 | 0 | 1 {
    if (!shadow && chunks) {
        const x = playerX - baseX, z = playerZ - baseZ;
        const near = Math.max(chunks[0] - x, x - chunks[2] - 8, chunks[1] - z, z - chunks[3] - 8, 0);
        const far = Math.max(chunks[2] - x, x - chunks[0] - 8, chunks[3] - z, z - chunks[1] - 8, 0);
        if (lod ? far <= lodDistance : near > lodDistance) return -1;
    }
    return sceneryBoundsVisibility(bounds, baseX, baseZ, playerX, playerZ, distance, camera, shadow);
}
