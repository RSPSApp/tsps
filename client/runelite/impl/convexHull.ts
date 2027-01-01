import { Polygon } from "@runelite/awt/Shapes";
import type { OsrsClient } from "../../game/OsrsClient";

type Corner = readonly [number, number];
type ScenePoint = readonly [number, number, number];

/** The hull of scene points (x, height, y) on the canvas, without those behind the camera. */
export function projectedHull(client: OsrsClient, points: Iterable<ScenePoint>): Polygon | null {
    const corners: Corner[] = [];
    for (const [x, height, y] of points) {
        const at = client.sceneGeometry?.worldToScreen(x, height, y);
        if (at) corners.push(at);
    }
    return convexHull(corners);
}

/** The smallest convex outline around the points (Andrew's monotone chain), or null when they span no area. */
export function convexHull(points: readonly Corner[]): Polygon | null {
    const sorted = outerPoints(points).sort((a, b) => a[0] - b[0] || a[1] - b[1]);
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

/** Without the points between the outermost of eight directions: few of a model's are left, and sorting is most of the work. */
function outerPoints(points: readonly Corner[]): Corner[] {
    if (points.length < 32) return [...points];
    const ring: Corner[] = [];
    for (const [dx, dy] of [[1, 0], [1, 1], [0, 1], [-1, 1], [-1, 0], [-1, -1], [0, -1], [1, -1]]) {
        let far = points[0], best = -Infinity;
        for (const point of points) {
            const reach = point[0] * dx + point[1] * dy;
            if (reach > best) [far, best] = [point, reach];
        }
        if (far !== ring[ring.length - 1] && far !== ring[0]) ring.push(far);
    }
    return points.filter((point) => ring.some((from, i) => turn(from, ring[(i + 1) % ring.length], point) <= 0));
}

const turn = (o: Corner, a: Corner, b: Corner): number => (a[0] - o[0]) * (b[1] - o[1]) - (a[1] - o[1]) * (b[0] - o[0]);
