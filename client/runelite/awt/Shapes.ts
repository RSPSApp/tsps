/** java.awt geometry for ported plugins: points, sizes, rectangles and polygons in canvas pixels. */

export interface Point {
    readonly x: number;
    readonly y: number;
}

export interface Dimension {
    readonly width: number;
    readonly height: number;
}

/** A shape an overlay can outline, fill or hit-test (java.awt.Shape, as far as plugins use it). */
export interface Shape {
    contains(x: number, y: number): boolean;
    getBounds(): Rectangle;
}

export class Rectangle implements Shape {
    constructor(
        public x: number = 0,
        public y: number = 0,
        public width: number = 0,
        public height: number = 0,
    ) {}

    contains(px: number, py: number): boolean {
        return this.width > 0 && this.height > 0 && px >= this.x && py >= this.y && px < this.x + this.width && py < this.y + this.height;
    }

    getBounds(): Rectangle {
        return new Rectangle(this.x, this.y, this.width, this.height);
    }

    /** java.awt.Rectangle.contains(Rectangle): the other rectangle lies entirely inside this one. */
    containsRect(other: Rectangle): boolean {
        if (this.width <= 0 || this.height <= 0 || other.width <= 0 || other.height <= 0) return false;
        return other.x >= this.x && other.y >= this.y && other.x + other.width <= this.x + this.width && other.y + other.height <= this.y + this.height;
    }

    /** java.awt.Rectangle.intersects: the two rectangles share any area. */
    intersects(other: Rectangle): boolean {
        if (this.width <= 0 || this.height <= 0 || other.width <= 0 || other.height <= 0) return false;
        return other.x < this.x + this.width && other.x + other.width > this.x && other.y < this.y + this.height && other.y + other.height > this.y;
    }

    /** The four corners, clockwise from the top left, for drawing as a polygon. */
    corners(): ReadonlyArray<readonly [number, number]> {
        return [
            [this.x, this.y],
            [this.x + this.width, this.y],
            [this.x + this.width, this.y + this.height],
            [this.x, this.y + this.height],
        ];
    }

    setLocation(x: number, y: number): void {
        this.x = x;
        this.y = y;
    }

    setSize(width: number, height: number): void {
        this.width = width;
        this.height = height;
    }
}

export class Polygon implements Shape {
    constructor(public readonly points: ReadonlyArray<readonly [number, number]>) {}

    /** Even-odd ray casting, as java.awt.Polygon.contains. */
    contains(px: number, py: number): boolean {
        const pts = this.points;
        let inside = false;
        for (let i = 0, j = pts.length - 1; i < pts.length; j = i++) {
            const [xi, yi] = pts[i], [xj, yj] = pts[j];
            if ((yi > py) !== (yj > py) && px < ((xj - xi) * (py - yi)) / (yj - yi) + xi) inside = !inside;
        }
        return inside;
    }

    getBounds(): Rectangle {
        if (this.points.length === 0) return new Rectangle();
        let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
        for (const [x, y] of this.points) {
            minX = Math.min(minX, x);
            minY = Math.min(minY, y);
            maxX = Math.max(maxX, x);
            maxY = Math.max(maxY, y);
        }
        return new Rectangle(minX, minY, maxX - minX, maxY - minY);
    }
}

/** Several shapes as one (RuneLite's `net.runelite.api.geometry.Shapes`). Filled, one that lies inside another is a hole. */
export class Shapes<T extends Shape = Shape> implements Shape {
    constructor(private readonly shapes: readonly T[]) {}

    getShapes(): readonly T[] {
        return this.shapes;
    }

    /** Inside any of them, so inside a hole too. */
    contains(x: number, y: number): boolean {
        return this.shapes.some((shape) => shape.contains(x, y));
    }

    getBounds(): Rectangle {
        return new Polygon(this.shapes.flatMap((shape) => shape.getBounds().corners())).getBounds();
    }
}

export type Outline = ReadonlyArray<readonly [number, number]>;

/** A shape's outlines as points, for the renderer's polyline and polygon calls. */
export function shapeOutlines(shape: Shape): Outline[] {
    if (shape instanceof Shapes) return shape.getShapes().flatMap(shapeOutlines);
    return [shape instanceof Polygon ? shape.points : shape.getBounds().corners()];
}

/** Convex pieces that cover what the outlines enclose (even-odd, as Java fills): the renderer can only fill those. */
export function convexPieces(outlines: readonly Outline[]): Outline[] {
    if (outlines.length === 1 && isConvex(outlines[0])) return [outlines[0]];
    type Edge = { x: number; y: number; endY: number; slope: number };
    const edges: Edge[] = [];
    for (const points of outlines) {
        points.forEach((from, i) => {
            const to = points[(i + 1) % points.length];
            if (from[1] === to[1]) return;
            const [top, end] = from[1] < to[1] ? [from, to] : [to, from];
            edges.push({ x: top[0], y: top[1], endY: end[1], slope: (end[0] - top[0]) / (end[1] - top[1]) });
        });
    }
    edges.sort((a, b) => a.y - b.y);
    const rows = [...new Set(edges.flatMap(({ y, endY }) => [y, endY]))].sort((a, b) => a - b);
    const at = (edge: Edge, y: number): number => edge.x + (y - edge.y) * edge.slope;
    const pieces: Outline[] = [];
    const fillRow = (across: Edge[], top: number, bottom: number): void => {
        const middle = (top + bottom) / 2;
        const sorted = [...across].sort((a, b) => at(a, middle) - at(b, middle));
        for (let i = 0; i + 1 < sorted.length; i++) {
            const a = sorted[i], b = sorted[i + 1];
            if (at(a, top) <= at(b, top) + 1e-6 && at(a, bottom) <= at(b, bottom) + 1e-6) continue;
            // An outline that crosses itself: cut the row there too.
            const cut = top + (at(b, top) - at(a, top)) / (a.slope - b.slope);
            if (!(cut > top && cut < bottom)) continue;
            fillRow(sorted, top, cut);
            fillRow(sorted, cut, bottom);
            return;
        }
        for (let i = 0; i + 1 < sorted.length; i += 2) {
            const left = sorted[i], right = sorted[i + 1];
            pieces.push([[at(left, top), top], [at(right, top), top], [at(right, bottom), bottom], [at(left, bottom), bottom]]);
        }
    };
    let crossed: Edge[] = [], next = 0;
    for (let row = 0; row + 1 < rows.length; row++) {
        const top = rows[row], bottom = rows[row + 1];
        crossed = crossed.filter((edge) => edge.endY > top);
        while (next < edges.length && edges[next].y <= top) crossed.push(edges[next++]);
        fillRow(crossed, top, bottom);
    }
    return pieces;
}

/** Whether it turns one way all along, once around. */
function isConvex(points: Outline): boolean {
    let turned = 0, flips = 0, lastX = 0;
    for (let i = 0; i < points.length; i++) {
        const [ax, ay] = points[i], [bx, by] = points[(i + 1) % points.length], [cx, cy] = points[(i + 2) % points.length];
        const turn = Math.sign((bx - ax) * (cy - by) - (by - ay) * (cx - bx));
        if (turn && turned && turn !== turned) return false;
        turned ||= turn;
        const goesX = Math.sign(bx - ax);
        if (goesX && lastX && goesX !== lastX) flips++;
        lastX = goesX || lastX;
    }
    // A star turns one way too, but goes back and forth more than once.
    return flips <= 2;
}
