import { Polygon } from "@runelite/awt/Shapes";

type Corner = readonly [number, number];

/** The smallest convex outline around the points (Andrew's monotone chain), or null when they span no area. */
export function convexHull(points: readonly Corner[]): Polygon | null {
    const sorted = [...points].sort((a, b) => a[0] - b[0] || a[1] - b[1]);
    const half = (from: readonly Corner[]): Corner[] => {
        const out: Corner[] = [];
        for (const point of from) {
            while (out.length >= 2 && turn(out[out.length - 2], out[out.length - 1], point) <= 0) out.pop();
            out.push(point);
        }
        out.pop();
        return out;
    };
    const hull = [...half(sorted), ...half(sorted.reverse())];
    return hull.length < 3 ? null : new Polygon(hull);
}

const turn = (o: Corner, a: Corner, b: Corner): number => (a[0] - o[0]) * (b[1] - o[1]) - (a[1] - o[1]) * (b[0] - o[0]);
