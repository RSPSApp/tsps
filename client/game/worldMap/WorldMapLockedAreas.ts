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

/** Draws each rect, cut to the map's window. A rect with a corner outside the shown map is skipped. */
export function drawLockedAreas(context: LockedAreaContext, rects: readonly LockedAreaRect[]): void {
    const { bounds, renderer } = context;
    for (const [minX, minY, maxX, maxY] of rects) {
        // The far tiles are included: their far edge is one tile on, taken a hair inside so a
        // rect on the shown map's edge still projects.
        const a = context.worldToScreen(minX, minY, 0);
        const b = context.worldToScreen(maxX + 0.999, maxY + 0.999, 0);
        if (!a || !b) continue;
        const left = Math.max(Math.min(a.x, b.x), bounds.x);
        const right = Math.min(Math.max(a.x, b.x), bounds.x + bounds.w);
        const top = Math.max(Math.min(a.y, b.y), bounds.y);
        const bottom = Math.min(Math.max(a.y, b.y), bounds.y + bounds.h);
        if (right > left && bottom > top) renderer.drawRect(left, top, right - left, bottom - top, LOCKED_SHADE);
    }
}
