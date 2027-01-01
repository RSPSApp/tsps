import type { Actor } from "./Client";
import type { LocalPoint } from "./coords/LocalPoint";
import type { WorldPoint } from "./coords/WorldPoint";

/**
 * RuneLite's `net.runelite.api.Projectile`: a spot animation on its way from one tile to another.
 * Its source and target stay as the server sent them; `getX()`, `getY()` and `getZ()` are where it is now.
 */
export interface Projectile {
    getId(): number;
    getSourceLevel(): number;
    getSourcePoint(): WorldPoint;
    /** Who fired it, or null when that is a tile or somebody out of view. */
    getSourceActor(): Actor | null;
    getTargetLevel(): number;
    getTargetPoint(): WorldPoint;
    getTargetActor(): Actor | null;
    /** `getTargetActor()`. */
    getInteracting(): Actor | null;
    /** The centre of the target's tile, or null when the scene doesn't have it. */
    getTarget(): LocalPoint | null;
    /** The centre of the source's tile, in the main scene's local units. */
    getX1(): number;
    getY1(): number;
    /** `getSourceLevel()`. */
    getFloor(): number;
    /** `getStartHeight()`. */
    getHeight(): number;
    /** How far above the ground it starts and ends, in local units. */
    getStartHeight(): number;
    getEndHeight(): number;
    /** The client cycles it leaves and lands on, as `client.getGameCycle()` counts them. */
    getStartCycle(): number;
    getEndCycle(): number;
    /** A cycle that has passed takes it out of the world before it is drawn again. */
    setEndCycle(cycle: number): void;
    getRemainingCycles(): number;
    getSlope(): number;
    /** How far from its source it appears, in local units. */
    getStartPos(): number;
    getX(): number;
    getY(): number;
    /** Its height, negative upwards. */
    getZ(): number;
    /** The way it flies, 0-2047 from south, clockwise. */
    getOrientation(): number;
    getAnimationFrame(): number;
}
