import recorded from "./mousePaths.json";

/**
 * Recorded human mouse paths, replayed between two screen points.
 *
 * The paths are a SmartMouseV2 recording (tools/pointer/pack-mouse-paths.mjs): for each distance
 * and each of eight directions, the offsets of a real movement from the straight line and the
 * real time between its samples. A move picks a path recorded for about its distance and
 * direction, lays the offsets over the straight line to its target and keeps the timing.
 */
export type PathPoint = { x: number; y: number; at: number };

type Recording = { distances: number[]; directions: string[]; paths: number[][][][] };
const DATA = recorded as Recording;

/** The recorded direction of a move, in screen coordinates (y down): 0 = E, 1 = NE, ... 7 = SE. */
export function directionIndex(dx: number, dy: number): number {
    const degrees = ((Math.atan2(-dy, dx) * 180) / Math.PI + 360) % 360;
    return Math.floor(((degrees + 22.5) % 360) / 45);
}

/** The first recorded distance that covers `distance`; the longest for anything farther. */
export function distanceIndex(distance: number, distances: readonly number[] = DATA.distances): number {
    const index = distances.findIndex((threshold) => distance <= threshold);
    return index < 0 ? distances.length - 1 : index;
}

/**
 * The points of a move from `from` to `to` with the time (ms from the start) each is reached.
 * `within` squeezes a longer move into that many ms; `random` picks the recording and varies
 * its timing by 5% either way, so no two moves are the same.
 */
export function mousePath(
    from: { x: number; y: number },
    to: { x: number; y: number },
    options: { within?: number; random?: () => number; data?: Recording } = {},
): PathPoint[] {
    const random = options.random ?? Math.random;
    const data = options.data ?? DATA;
    const dx = to.x - from.x, dy = to.y - from.y;
    const distance = Math.hypot(dx, dy);
    if (distance < 1) return [{ x: to.x, y: to.y, at: 0 }];
    const choices = data.paths[distanceIndex(distance, data.distances)]?.[directionIndex(dx, dy)] ?? [];
    const flat = choices[Math.min(choices.length - 1, Math.floor(random() * choices.length))];
    // Nothing recorded for this move: straight there.
    if (!flat || flat.length < 3) return [{ x: to.x, y: to.y, at: Math.min(options.within ?? 50, 50) }];

    const samples = flat.length / 3;
    let offsetX = 0, offsetY = 0;
    for (let i = 0; i < samples; i++) { offsetX += flat[i * 3]; offsetY += flat[i * 3 + 1]; }
    // The recording's own net movement is taken out, so the path ends on the target exactly.
    const lineX = dx - offsetX, lineY = dy - offsetY;
    const points: PathPoint[] = [];
    let x = 0, y = 0, at = 0;
    for (let i = 0; i < samples; i++) {
        x += flat[i * 3];
        y += flat[i * 3 + 1];
        at += flat[i * 3 + 2] * (0.95 + random() * 0.1);
        const t = (i + 1) / samples;
        points.push({ x: from.x + lineX * t + x, y: from.y + lineY * t + y, at });
    }
    points[points.length - 1] = { x: to.x, y: to.y, at };
    if (options.within !== undefined && at > options.within) {
        const squeeze = options.within / at;
        for (const point of points) point.at *= squeeze;
    }
    return points;
}

/** Where a move is `elapsed` ms in: between the two samples around that time. */
export function pathPosition(points: readonly PathPoint[], from: { x: number; y: number }, elapsed: number): { x: number; y: number; done: boolean } {
    const last = points[points.length - 1];
    if (elapsed >= last.at) return { x: last.x, y: last.y, done: true };
    let before = { x: from.x, y: from.y, at: 0 };
    for (const point of points) {
        if (elapsed < point.at) {
            const t = point.at > before.at ? (elapsed - before.at) / (point.at - before.at) : 1;
            return { x: before.x + (point.x - before.x) * t, y: before.y + (point.y - before.y) * t, done: false };
        }
        before = point;
    }
    return { x: last.x, y: last.y, done: true };
}
