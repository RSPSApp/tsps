import { Direction } from "./Direction";

/** RuneLite's Angle: a turn as `actor.getOrientation()` gives it, 0 south, 512 west, 1024 north, 1536 east. */
export class Angle {
    constructor(private readonly angle: number) {}

    getAngle(): number {
        return this.angle;
    }

    /** A turn just between two directions is the next one clockwise. */
    getNearestDirection(): Direction {
        return [Direction.SOUTH, Direction.WEST, Direction.NORTH, Direction.EAST][((this.angle + 256) >> 9) & 3];
    }
}
