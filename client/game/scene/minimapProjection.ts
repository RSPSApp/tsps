import type { MinimapGeometry } from './SceneGeometry';

export type MinimapRotation = { yaw14: number; cos16: number; sin16: number };

/** cos and sin * 65536 of a camera yaw in 1/2048 turns, at the client's 14-bit precision. */
export function minimapRotation(cameraYaw: number): MinimapRotation {
    // OSRS: angle / 326.11 = radians, negative for minimap rotation
    return minimapRotation14(Math.round((-cameraYaw / 326.11) * 8192 / Math.PI) & 16383);
}

export function minimapRotation14(yaw14: number): MinimapRotation {
    const yaw = (yaw14 * Math.PI) / 8192;
    return { yaw14, cos16: Math.trunc(Math.cos(yaw) * 65536), sin16: Math.trunc(Math.sin(yaw) * 65536) };
}

/**
 * The world tile a click on the minimap means, by the client's own sums. From MouldyToast's
 * Python_RS (web/game/scene/minimapProjection.js), as is minimapHeadingAt; the licence is in
 * widgets/gl/minimapRaster.ts.
 * @param dx Whole interface pixels right of the click mask's middle, and `dy` below it
 * @param fineX The world position at the middle, in 1/128 tiles
 */
export function minimapTileAt(
    { cos16, sin16 }: MinimapRotation, pixelsPerTile: number, fineX: number, fineY: number, dx: number, dy: number,
): { x: number; y: number } {
    const scale = pixelsPerTile / 128;
    const east = (cos16 * dx + sin16 * dy) >> 16;
    const south = (cos16 * dy - sin16 * dx) >> 16;
    return {
        x: (fineX + Math.trunc(Math.fround(east / scale))) >> 7,
        y: (fineY - Math.trunc(Math.fround(south / scale))) >> 7,
    };
}

/** The helm heading (0-15) a click on the minimap sets: where it is from the middle. */
export function minimapHeadingAt({ yaw14 }: MinimapRotation, dx: number, dy: number): number {
    const direction = Math.round(Math.fround(Math.fround(Math.atan2(dy, dx)) * Math.fround(325.9493)));
    return ((direction - 512 - (yaw14 >> 3) + 64) & 2047) >> 7;
}

export type MinimapProjectionInput = {
    plane: number;
    /** Device pixels per minimap pixel. */
    scale: number;
    /** Minimap pixels per tile. */
    zoom: number;
    worldX: number;
    worldY: number;
    centerX: number;
    centerY: number;
    project(relX: number, relY: number): { x: number; y: number };
    /** Device-pixel hit test against the same mask the minimap paints through. */
    contains(x: number, y: number): boolean;
    now?: number;
};

/** Shared projection for visible pins and off-map direction indicators, at any zoom. */
export function createMinimapGeometry(input: MinimapProjectionInput): MinimapGeometry {
    const inside = (x: number, y: number, padding: number) =>
        [[0, 0], [-padding, -padding], [-padding, padding], [padding, -padding], [padding, padding]]
            .every(([dx, dy]) => input.contains(x + dx, y + dy));
    // RuneLite: 20 tiles at 4 pixels a tile, so 80 minimap pixels at every zoom.
    const reach = Math.trunc((20 * 128 * 4) / input.zoom);
    const project = (x: number, y: number) => input.project((x - input.worldX) * 4, (input.worldY - y) * 4);
    return {
        drawnAt: input.now ?? performance.now(), plane: input.plane, scale: input.scale,
        worldToMinimap(x, y) {
            const fineX = (x - input.worldX) * 128;
            const fineY = (y - input.worldY) * 128;
            if (fineX * fineX + fineY * fineY >= reach * reach) return undefined;
            // Not cut to whole pixels as in RuneLite: Quest Helper takes its arrow's direction from
            // two of these points a few pixels apart.
            const p = project(x, y);
            return [p.x, p.y];
        },
        projectMarker(x, y, padding = 6 * input.scale) {
            const p = project(x, y);
            if (!Number.isFinite(p.x) || !Number.isFinite(p.y)) return undefined;
            const dx = p.x - input.centerX, dy = p.y - input.centerY;
            const angle = Math.atan2(dy, dx);
            if (inside(p.x, p.y, padding)) return { ...p, edge: false, angle };
            if (!inside(input.centerX, input.centerY, padding)) return undefined;
            let low = 0, high = 1;
            for (let i = 0; i < 20; i++) {
                const t = (low + high) / 2;
                if (inside(input.centerX + dx * t, input.centerY + dy * t, padding)) low = t;
                else high = t;
            }
            return { x: input.centerX + dx * low, y: input.centerY + dy * low, edge: true, angle };
        },
    };
}
