import type { Graphics2D } from "@runelite/awt/Graphics2D";
import type { Polygon, Shape } from "@runelite/awt/Shapes";
import type { LocalPoint } from "./coords/LocalPoint";
import type { WorldPoint } from "./coords/WorldPoint";
import type { Point } from "./Point";
import type { Renderable } from "./Renderable";
import type { WorldView } from "./WorldView";

/**
 * RuneLite's `net.runelite.api.TileObject`: an object on a tile. It is the same object from its
 * spawn event to its despawn event, so it can be kept in a Set.
 */
export interface TileObject {
    /** World view, id, interactable, kind, plane and scene tile, packed as RuneLite packs them. */
    getHash(): bigint;
    /** The middle of the object in local units, and the ground's height there (negative upwards). */
    getX(): number;
    getY(): number;
    getZ(): number;
    getPlane(): number;
    getWorldView(): WorldView;
    /** The id in the scene. A multiloc's current form is `client.getObjectDefinition(id).getImpostor()`. */
    getId(): number;
    /** The object's tile, or the middle one of a larger object (rounded to the south-west). */
    getWorldLocation(): WorldPoint;
    getLocalLocation(): LocalPoint;
    getCanvasLocation(zOffset?: number): Point | null;
    getCanvasTilePoly(): Polygon | null;
    getCanvasTextLocation(graphics: Graphics2D, text: string, zOffset: number): Point | null;
    getMinimapLocation(): Point | null;
    /** Around everything the mouse can hit; both halves of a corner wall. */
    getClickbox(): Shape | null;
    /** The name the server gave this option (0-4), or null. */
    getOpOverride(index: number): string | null;
    /** A `DynamicObject` tells its animation. */
    getRenderable(): Renderable;
    /** Whether the server lets this option (0-4) show. */
    isOpShown(index: number): boolean;
}

/** An object that stands on the ground, 1x1 or larger: a tree, a bank booth, a diagonal wall, a roof. */
export interface GameObject extends TileObject {
    /** Tiles on each side as it is placed, so a turned object's are swapped. */
    sizeX(): number;
    sizeY(): number;
    /** The south-west and north-east tiles it covers, in scene tiles. */
    getSceneMinLocation(): Point;
    getSceneMaxLocation(): Point;
    getConvexHull(): Shape | null;
    /** The angle, 0-2047. */
    getOrientation(): number;
    getModelOrientation(): number;
    /** Shape in the low 6 bits, rotation in the next 2. */
    getConfig(): number;
}

export interface WallObject extends TileObject {
    /** The sides it stands on, one bit each: west 1, north 2, east 4, south 8, then the corners from 16. */
    getOrientationA(): number;
    /** The second side of a corner wall, or 0. */
    getOrientationB(): number;
    getConfig(): number;
    getConvexHull(): Shape | null;
    /** The second half of a corner wall, or null. */
    getConvexHull2(): Shape | null;
}

/** Something on a wall: a torch, a painting, a window. */
export interface DecorativeObject extends TileObject {
    getConfig(): number;
    getConvexHull(): Shape | null;
    /** The second half of a two-sided diagonal decoration, or null. */
    getConvexHull2(): Shape | null;
}

/** Something flat on the ground: flowers, a trapdoor. */
export interface GroundObject extends TileObject {
    getConfig(): number;
    getConvexHull(): Shape | null;
}
