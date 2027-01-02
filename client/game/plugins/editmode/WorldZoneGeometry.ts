import type { EditModeWorldZone, ZonePolygon } from "./types";

// Edits replace the points array. Reuse the validated rows for hit testing and terrain overlays.
const cache = new WeakMap<ZonePolygon, ReturnType<typeof geometry>>();

function geometry(polygon: ZonePolygon) {
    const xs = polygon.map(p => p[0]), ys = polygon.map(p => p[1]);
    const bounds = {
        minX: Math.min(...xs), maxX: Math.max(...xs) - 1,
        minY: Math.min(...ys), maxY: Math.max(...ys) - 1,
    };
    const rows = new Map<number, number[]>();
    function cuts(y: number) {
        const cached = rows.get(y);
        if (cached) return cached;
        const result: number[] = [];
        const center = y + 0.5;
        for (let i = 0, j = polygon.length - 1; i < polygon.length; j = i++) {
            const [x1, y1] = polygon[i], [x2, y2] = polygon[j];
            if ((y1 > center) !== (y2 > center)) {
                result.push(Math.ceil(x1 + (x2 - x1) * (center - y1) / (y2 - y1) - 0.5));
            }
        }
        result.sort((a, b) => a - b);
        let end = 0;
        for (let i = 0; i < result.length; i += 2) {
            if (result[i] < result[i + 1]) {
                result[end++] = result[i];
                result[end++] = result[i + 1];
            }
        }
        result.length = end;
        rows.set(y, result);
        return result;
    }
    return { bounds, cuts };
}

export function polygonGeometry(polygon: ZonePolygon) {
    let value = cache.get(polygon);
    if (!value) cache.set(polygon, value = geometry(polygon));
    return value;
}

export function polygonContains(polygon: ZonePolygon, x: number, y: number): boolean {
    const { bounds, cuts } = polygonGeometry(polygon);
    if (x < bounds.minX || x > bounds.maxX || y < bounds.minY || y > bounds.maxY) return false;
    const row = cuts(y);
    for (let i = 0; i < row.length; i += 2) {
        if (x < row[i]) return false;
        if (x < row[i + 1]) return true;
    }
    return false;
}

export function zoneContains(zone: EditModeWorldZone, x: number, y: number): boolean {
    if (zone.polygon) return polygonContains(zone.polygon, x, y);
    return zone.minX === undefined || (x >= zone.minX && x <= zone.maxX && y >= zone.minY && y <= zone.maxY);
}

export function hasValidCoverage(polygon: ZonePolygon): boolean {
    const { bounds, cuts } = polygonGeometry(polygon);
    // Match the server's limit on nonempty horizontal runs.
    let runs = 0;
    for (let y = bounds.minY; y <= bounds.maxY; y++) {
        runs += cuts(y).length / 2;
        if (runs > 32768) return false;
    }
    return runs > 0;
}
