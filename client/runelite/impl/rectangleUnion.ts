import { Polygon } from "@runelite/awt/Shapes";

/** A rectangle from its north-west corner to its south-east one. */
export type Box = readonly [x1: number, y1: number, x2: number, y2: number];

/**
 * The outlines of everything the rectangles cover together; an outline inside another is a hole.
 *
 * A line sweeps from left to right and keeps how many rectangles cover each row. Where a row starts
 * or stops being covered the outline has a vertical edge, and the ends of those on one row are
 * joined in pairs from left to right.
 */
export function rectangleUnion(boxes: readonly Box[]): Polygon[] {
    const solid = boxes.filter(([x1, y1, x2, y2]) => x2 > x1 && y2 > y1);
    const ys = [...new Set(solid.flatMap(([, y1, , y2]) => [y1, y2]))].sort((a, b) => a - b);
    const rowOf = new Map(ys.map((y, row) => [y, row]));
    const sides = new Map<number, Array<readonly [from: number, to: number, change: number]>>();
    for (const [x1, y1, x2, y2] of solid) {
        for (const [x, change] of [[x1, 1], [x2, -1]]) {
            let here = sides.get(x);
            if (!here) sides.set(x, here = []);
            here.push([rowOf.get(y1)!, rowOf.get(y2)!, change]);
        }
    }

    const covers = new Int32Array(ys.length);
    /** The ends of the vertical edges, two and two: `i ^ 1` is the other end. */
    const ends: Array<readonly [number, number]> = [];
    const endsOnRow: number[][] = ys.map(() => []);
    for (const x of [...sides.keys()].sort((a, b) => a - b)) {
        const here = sides.get(x)!;
        let first = covers.length, last = 0;
        for (const [from, to] of here) {
            first = Math.min(first, from);
            last = Math.max(last, to);
        }
        const before = covers.slice(first, last);
        for (const [from, to, change] of here) for (let row = from; row < to; row++) covers[row] += change;
        let isEdge = false;
        for (let row = first; row <= last; row++) {
            const changes = row < last && covers[row] > 0 !== before[row - first] > 0;
            if (changes !== isEdge) endsOnRow[row].push(ends.push([x, ys[row]]) - 1);
            isEdge = changes;
        }
    }

    const joined = new Int32Array(ends.length);
    for (const row of endsOnRow) {
        for (let i = 0; i < row.length; i += 2) {
            joined[row[i]] = row[i + 1];
            joined[row[i + 1]] = row[i];
        }
    }
    const seen = new Uint8Array(ends.length);
    const outlines: Polygon[] = [];
    for (let first = 0; first < ends.length; first++) {
        if (seen[first]) continue;
        const points: Array<readonly [number, number]> = [];
        for (let end = first; !seen[end]; end = joined[end ^ 1]) {
            seen[end] = seen[end ^ 1] = 1;
            points.push(ends[end], ends[end ^ 1]);
        }
        outlines.push(new Polygon(points));
    }
    return outlines;
}

/** What of a polygon lies inside a convex one (Sutherland-Hodgman), or null when that is nothing. */
export function clipToConvex(polygon: Polygon, convex: Polygon): Polygon | null {
    const border = convex.points;
    const turn = (a: readonly [number, number], b: readonly [number, number], p: readonly [number, number]): number =>
        (b[0] - a[0]) * (p[1] - a[1]) - (b[1] - a[1]) * (p[0] - a[0]);
    let area = 0;
    border.forEach((point, i) => { area += turn(border[0], point, border[(i + 1) % border.length]); });
    const way = Math.sign(area);
    let points = polygon.points;
    border.forEach((from, i) => {
        const to = border[(i + 1) % border.length];
        const kept: Array<readonly [number, number]> = [];
        points.forEach((end, j) => {
            const start = points[(j + points.length - 1) % points.length];
            const a = turn(from, to, start) * way, b = turn(from, to, end) * way;
            if (a * b < 0) {
                const part = a / (a - b);
                kept.push([start[0] + (end[0] - start[0]) * part, start[1] + (end[1] - start[1]) * part]);
            }
            if (b >= 0) kept.push(end);
        });
        points = kept;
    });
    return points.length < 3 ? null : new Polygon(points);
}
