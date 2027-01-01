/** A canvas position in pixels (RuneLite's net.runelite.api.Point). */
export class Point {
    constructor(
        readonly x: number,
        readonly y: number,
    ) {}

    getX(): number {
        return this.x;
    }

    getY(): number {
        return this.y;
    }

    /** In a straight line, rounded down. */
    distanceTo(other: PointLike): number {
        return Math.trunc(Math.hypot(this.x - other.x, this.y - other.y));
    }

    equals(other: unknown): boolean {
        return other instanceof Point && other.x === this.x && other.y === this.y;
    }
}

/** A position a plugin passes in: a Point, or any object with both numbers. */
export type PointLike = Pick<Point, "x" | "y">;
