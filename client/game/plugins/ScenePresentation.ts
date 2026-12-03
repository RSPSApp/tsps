/** Optional presentation beyond the normal playable scene. Never changes server visibility. */
export interface ScenerySettings {
    drawDistance: number;
    detailDistance: number;
    fog?: SceneryFog;
    /** Use these settings only when no scenery provider supplies an override. */
    fallback?: true;
}

export type SceneryFog = { mode: "off" } | { mode: "custom"; start: number; end: number };

/** Renderer distance ownership is separate from lighting or GPU quality settings. */
export interface ScenerySettingsPolicy {
    owner: string;
    mode: "shared" | "exclusive";
    /** An active renderer's choice takes precedence over general GPU quality settings. */
    renderer?: boolean;
}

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
