import type { NPC, Player } from "./Client";
import type { CollisionData } from "./CollisionData";
import type { LocalPoint } from "./coords/LocalPoint";
import type { WorldPoint } from "./coords/WorldPoint";
import type { GraphicsObject } from "./GraphicsObject";
import type { Scene } from "./Scene";
import type { Tile } from "./Tile";
import type { WorldEntity } from "./WorldEntity";

/** RuneLite's WorldView.TOPLEVEL: the id of the main world, not a boat. */
export const TOPLEVEL_WORLD_VIEW = 0;

/** RuneLite's IndexedObjectSet: actors by server index, boats and their views by world view id. */
export interface IndexedObjectSet<T> extends Iterable<T> {
    byIndex(index: number): T | null;
    /** All of them, where RuneLite's gives a Java stream. */
    stream(): T[];
}

/** RuneLite's `net.runelite.api.WorldView`, cut down to what we provide. */
export interface WorldView {
    getId(): number;
    isTopLevel(): boolean;
    getPlane(): number;
    /** The world tile of the scene's south-west corner. */
    getBaseX(): number;
    getBaseY(): number;
    /** The scene's size in tiles. */
    getSizeX(): number;
    getSizeY(): number;
    /** Whether the point is in this view's scene. A WorldPoint must also be on its plane. */
    contains(point: WorldPoint | LocalPoint): boolean;
    getScene(): Scene;
    /** By plane. */
    getCollisionMaps(): CollisionData[];
    /** The tile under the mouse, or under the open menu, or null when it is on none of this view's. */
    getSelectedSceneTile(): Tile | null;
    /** Whether the scene is copied together from other places, as a boat's always is. */
    isInstance(): boolean;
    /** The ids of the map regions the scene shows; an instance's are the ones it is copied from. */
    getMapRegions(): number[];
    /** `[plane][x][y]` in 8x8 chunks: where each is copied from, packed, or -1. Empty when it is no instance. */
    getInstanceTemplateChunks(): number[][][];
    /** The NPCs in this view: those on a boat are only in the boat's. */
    npcs(): IndexedObjectSet<NPC>;
    players(): IndexedObjectSet<Player>;
    /** The boats on the water. A boat's own view has none. */
    worldEntities(): IndexedObjectSet<WorldEntity>;
    /** The views of `worldEntities()`. */
    worldViews(): IndexedObjectSet<WorldView>;
    /** The graphics on its tiles that haven't ended. */
    getGraphicsObjects(): Iterable<GraphicsObject>;
}
