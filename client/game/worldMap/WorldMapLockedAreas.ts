/**
 * The world map's shading of ground a league character has not unlocked. The server sends the
 * locked ground (`leagueLockedAreas`, tile rects); live's shade is drawn by its own client, which
 * no recording shows, so the colour here is ours.
 */
/** [minX, minY, maxX, maxY], inclusive tiles on the surface. */
export type LockedAreaRect = [number, number, number, number];

export const LOCKED_SHADE: [number, number, number, number] = [0.12, 0.12, 0.12, 0.55];

type Point = { x: number; y: number };

export type LockedAreaContext = {
    renderer: { drawRect(x: number, y: number, w: number, h: number, color: [number, number, number, number]): void };
    bounds: { x: number; y: number; w: number; h: number };
    worldToScreen(x: number, y: number, plane: number): Point | undefined;
};

/**
 * The furthest value along one axis, from `from` towards `to`, that still has a place on the map:
 * a locked square can run past the drawable map (the server sends whole squares), so the part
 * that is on it is found by halving. `at(v)` is the map position of that value, or undefined.
 */
function lastOnMap(from: number, to: number, at: (v: number) => Point | undefined): number | undefined {
    if (!at(from)) return undefined;
    if (at(to)) return to;
    let near = from, far = to;
    for (let i = 0; i < 16; i++) {
        const mid = (near + far) / 2;
        if (at(mid)) near = mid;
        else far = mid;
    }
    return near;
}

/** Draws each rect, cut to the map's window and to the part of it that is on the map. */
export function drawLockedAreas(context: LockedAreaContext, rects: readonly LockedAreaRect[]): void {
    const { bounds, renderer } = context;
    for (const [minX, minY, maxX, maxY] of rects) {
        // The far tiles are included: their far edge is one tile on.
        const farX = lastOnMap(minX, maxX + 1, (v) => context.worldToScreen(v, minY, 0));
        if (farX === undefined) continue;
        const farY = lastOnMap(minY, maxY + 1, (v) => context.worldToScreen(minX, v, 0));
        if (farY === undefined) continue;
        const a = context.worldToScreen(minX, minY, 0);
        const b = context.worldToScreen(farX, farY, 0);
        if (!a || !b) continue;
        const left = Math.max(Math.min(a.x, b.x), bounds.x);
        const right = Math.min(Math.max(a.x, b.x), bounds.x + bounds.w);
        const top = Math.max(Math.min(a.y, b.y), bounds.y);
        const bottom = Math.min(Math.max(a.y, b.y), bounds.y + bounds.h);
        if (right > left && bottom > top) renderer.drawRect(left, top, right - left, bottom - top, LOCKED_SHADE);
    }
}
