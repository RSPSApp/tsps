import type { Tile } from "./Tile";

/** RuneLite's `net.runelite.api.Scene`: the tiles of a world view. */
export interface Scene {
    /** `[plane][sceneX][sceneY]`. Ask again after a region load: the scene has other tiles then. */
    getTiles(): Tile[][][];
    getBaseX(): number;
    getBaseY(): number;
    getWorldViewId(): number;
    isInstance(): boolean;
    getInstanceTemplateChunks(): number[][][];
}
