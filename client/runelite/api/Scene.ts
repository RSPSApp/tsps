import type { Tile } from "./Tile";

/** RuneLite's `net.runelite.api.Scene`: the tiles of a world view. */
export interface Scene {
    /** `[plane][sceneX][sceneY]`. Ask again after a region load: the scene has other tiles then. */
    getTiles(): Tile[][][];
    /**
     * The same with the 40 tiles around it that are drawn too: scene tile (x, y) is at
     * `[x + 40][y + 40]`. Nothing posts the objects out there. An instance or boat has no more than its scene.
     */
    getExtendedTiles(): Tile[][][];
    getBaseX(): number;
    getBaseY(): number;
    getWorldViewId(): number;
    isInstance(): boolean;
    getInstanceTemplateChunks(): number[][][];
}
