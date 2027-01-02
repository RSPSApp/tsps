import type { Scene } from "@runelite/api/Scene";
import type { Tile } from "@runelite/api/Tile";
import type { GameObject } from "@runelite/api/TileObject";
import type { WorldView } from "@runelite/api/WorldView";
import type { Scenes } from "./Scenes";
import { TileObjectImpl } from "./TileObjectImpl";

export class SceneImpl implements Scene {
    constructor(
        private readonly scenes: Scenes,
        private readonly view: WorldView,
    ) {}

    getTiles(): Tile[][][] {
        return this.scenes.tiles(this.view);
    }

    getExtendedTiles(): Tile[][][] {
        return this.scenes.extendedTiles(this.view);
    }

    getExtendedTileSettings(): ArrayLike<number>[][] {
        return this.scenes.ground(this.view).settings;
    }

    getTileHeights(): ArrayLike<number>[][] {
        return this.scenes.ground(this.view).heights;
    }

    removeGameObject(object: GameObject): void {
        if (object instanceof TileObjectImpl) this.scenes.remove(object);
    }

    getBaseX(): number {
        return this.view.getBaseX();
    }

    getBaseY(): number {
        return this.view.getBaseY();
    }

    getWorldViewId(): number {
        return this.view.getId();
    }

    isInstance(): boolean {
        return this.view.isInstance();
    }

    getInstanceTemplateChunks(): number[][][] {
        return this.view.getInstanceTemplateChunks();
    }
}
