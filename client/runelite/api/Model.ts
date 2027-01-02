import type { Renderable } from "./Renderable";

/** The box around a model that is turned some way, in local units (RuneLite's AABB). `Extreme` is half its size. */
export interface AABB {
    getCenterX(): number;
    /** Negative upwards, as all heights. */
    getCenterY(): number;
    getCenterZ(): number;
    getExtremeX(): number;
    getExtremeY(): number;
    getExtremeZ(): number;
}

/**
 * The corners and faces of something in the scene as they are now (RuneLite's `net.runelite.api.Model`).
 * Ask for it again each frame. The numbers are the client's own, so they can only be read, but for
 * the face colours. What is written to an object's shows a moment later, until the object goes. An actor's are a copy.
 * After writing to those of a model of your own, give it to `setModel()` again.
 *
 * X is east, Z north and Y height, negative upwards, in local units around its middle. An actor's
 * faces south until it is turned by `getCurrentOrientation()`; an object's has its rotation already,
 * except for the last part, `getModelOrientation()`.
 */
export interface Model extends Renderable {
    getVerticesCount(): number;
    getVerticesX(): ArrayLike<number>;
    getVerticesY(): ArrayLike<number>;
    getVerticesZ(): ArrayLike<number>;
    getFaceCount(): number;
    /** For each face, the numbers of its three corners. */
    getFaceIndices1(): ArrayLike<number>;
    getFaceIndices2(): ArrayLike<number>;
    getFaceIndices3(): ArrayLike<number>;
    /** The colour at each face's first corner, packed as the game does. */
    getFaceColors1(): Int32Array;
    getFaceColors2(): Int32Array;
    /** Also -1 for a face with one colour, and -2 for a hidden one. */
    getFaceColors3(): Int32Array;
    /** As a signed byte: 0 is solid, and -2 and -1 (254 and 255) can't be seen. Null when all of it is solid. */
    getFaceTransparencies(): ArrayLike<number> | null;
    /** @param orientation how far it is turned, 0-2047 */
    getAABB(orientation: number): AABB;
    /** Whether the game tests a click against the box alone: players, and NPCs of one tile. */
    useBoundingBox(): boolean;
}
