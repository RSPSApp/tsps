import type { VisualFloor } from "./VisualAssetBundle";
import type { VisualObject } from "./VisualObject";

/** Source-local scenery, separate from interactive OSRS objects. */
export interface VisualUnderwaterObject extends VisualObject {
    width: number;
    length: number;
    /** Native sequence reference. It is not an OSRS animation id. */
    sequenceId: number;
}

export type VisualUnderwaterLoc = [objectId: number, x: number, z: number, shape: number, rotation: number];

export interface VisualUnderwaterRegion {
    regionId: number;
    /** 64x64, X-major. Four bytes per tile: depth/8, native underlay+1, native overlay+1, shape<<2|rotation. */
    tiles: string;
    locs: VisualUnderwaterLoc[];
}

/** Original um/ul terrain and scenery. These ids never replace server gameplay definitions. */
export interface VisualUnderwater {
    regions: VisualUnderwaterRegion[];
    underlays: VisualFloor[];
    overlays: VisualFloor[];
    objects: VisualUnderwaterObject[];
}

export const UNDERWATER_REGION_SIZE = 64;
export const UNDERWATER_TILE_STRIDE = 4;
export const UNDERWATER_REGION_BYTES = UNDERWATER_REGION_SIZE ** 2 * UNDERWATER_TILE_STRIDE;
