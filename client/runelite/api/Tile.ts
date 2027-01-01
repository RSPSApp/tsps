import type { LocalPoint } from "./coords/LocalPoint";
import type { WorldPoint } from "./coords/WorldPoint";
import type { Point } from "./Point";
import type { ItemLayer, TileItem } from "./TileItem";
import type { DecorativeObject, GameObject, GroundObject, WallObject } from "./TileObject";

/** RuneLite's `net.runelite.api.Tile`. Its objects are read when asked for, so they are always the current ones. */
export interface Tile {
    getPlane(): number;
    getWorldLocation(): WorldPoint;
    getSceneLocation(): Point;
    getLocalLocation(): LocalPoint;
    /** Everything standing on the tile, also a large object whose corner is on another tile. */
    getGameObjects(): GameObject[];
    getWallObject(): WallObject | null;
    getDecorativeObject(): DecorativeObject | null;
    getGroundObject(): GroundObject | null;
    /** Takes the ground object out of the scene, as `Scene.removeGameObject` does. Another one can't be set. */
    setGroundObject(object: null): void;
    /** The stacks lying on it, the most valuable first, or null when there are none. */
    getGroundItems(): TileItem[] | null;
    /** Null when nothing lies on it. */
    getItemLayer(): ItemLayer | null;
}
