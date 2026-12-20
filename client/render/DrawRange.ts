import type { SceneryVisibility } from "./loc/SceneryVariants";

// Local map coordinates in tiles, retained by structured-clone worker messages.
export type DrawRange = [number, number, number] & {
    batchKey?: number; // identical terrain instance data, for contiguous batching
    bounds?: number[]; // min XYZ, max XYZ
    chunk?: [number, number]; // 8-tile chunk origin
    /** Placement tile of upper-plane geometry, for local roof plane limits. */
    roofTile?: [number, number];
    hdTerrainGap?: true; // Render-only HD terrain caps.
    /** Switches this stock-opaque subset to the alpha pass when the HD image is ready. */
    hdBlendSlot?: number;
    /** Reversed faces authored for the HD renderer. */
    hdBackfaces?: true;
    visibility?: SceneryVisibility;
};

export function newDrawRange(offset: number, elements: number, instances: number = 1): DrawRange {
    return [offset, elements, instances];
}

export const NULL_DRAW_RANGE = newDrawRange(0, 0, 0);

/** The packed material word allows slots 1–1023. This bit is only used in worker route keys. */
export const HD_BACKFACES_ROUTE = 1 << 10;
export function hdBlendSlotForRoute(route: number): number {
    return route & (HD_BACKFACES_ROUTE - 1);
}

export function hdSceneryPassMatches(range: DrawRange, alpha: boolean, isReady: (slot: number) => boolean,
    hdEnabled: () => boolean): boolean {
    if (range.hdBackfaces && !hdEnabled()) return false;
    const slot = range.hdBlendSlot;
    return slot === undefined || isReady(slot) === alpha;
}
