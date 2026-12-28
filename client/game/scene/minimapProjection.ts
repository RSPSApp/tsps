import type { MinimapGeometry } from './SceneGeometry';

/** cos and sin * 65536 of a camera yaw in 1/2048 turns, at the client's 14-bit precision. */
export function minimapRotation(cameraYaw: number): { yaw14: number; cos16: number; sin16: number } {
    // OSRS: angle / 326.11 = radians, negative for minimap rotation
    const radians = -cameraYaw / 326.11;
    const yaw14 = Math.round((radians * 8192) / Math.PI) & 16383;
    const yaw = (yaw14 * Math.PI) / 8192;
    return { yaw14, cos16: Math.trunc(Math.cos(yaw) * 65536), sin16: Math.trunc(Math.sin(yaw) * 65536) };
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
