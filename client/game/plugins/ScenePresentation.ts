/** Optional presentation beyond the normal playable scene. Never changes server visibility. */
export interface ScenerySettings {
    drawDistance: number;
    detailDistance: number;
    fog?: SceneryFog;
    fogHeight?: number;
    /** Optional performance.now() deadline for retaining ready terrain after a distance cut. */
    retainReducedSceneryUntil?: number;
    /** Release warm geometry outside the visible footprint while managing the geometry budget. */
    trimOffscreenScenery?: boolean;
    /** Use these settings only when no scenery provider supplies an override. */
    fallback?: true;
}

/** Renderer distance ownership is separate from lighting or GPU quality settings. */
export interface ScenerySettingsPolicy {
    owner: string;
    mode: "shared" | "exclusive";
    /** An active renderer's choice takes precedence over general GPU quality settings. */
    renderer?: boolean;
}

export const DEFAULT_FOG_HEIGHT_TILES = 16;
export const MAX_FOG_HEIGHT_TILES = 128;

export type SceneryFog =
    | { mode: "off" }
    | { mode: "custom"; start: number; end: number }
    | { mode: "relative"; endFraction: number; fadeFraction: number };

/** An independently owned cosmetic actor. Its key is never a server NPC index. */
export interface CosmeticNpc {
    key: string;
    typeId: number;
    x: number;
    y: number;
    plane: number;
    rotation: number;
    seqId: number;
    frameId: number;
}
