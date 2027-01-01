import type { Tile } from "./Tile";
import type { GameObject } from "./TileObject";

/** RuneLite's `net.runelite.api.Scene`: the tiles of a world view. */
export interface Scene {
    /** `[plane][sceneX][sceneY]`. Ask again after a region load: the scene has other tiles then. */
    getTiles(): Tile[][][];
    /**
     * The same with the 40 tiles around it that are drawn too: scene tile (x, y) is at
     * `[x + 40][y + 40]`. Nothing posts the objects out there. In an instance those tiles are empty; a boat has only its own.
     */
    getExtendedTiles(): Tile[][][];
    /**
     * Takes an object out of the picture until the scene is loaded again: it isn't drawn, can't be
     * clicked and isn't on its tile, but still blocks the way. Plugins see it despawn.
     */
    removeGameObject(object: GameObject): void;
    getBaseX(): number;
    getBaseY(): number;
    getWorldViewId(): number;
    isInstance(): boolean;
    getInstanceTemplateChunks(): number[][][];
}
