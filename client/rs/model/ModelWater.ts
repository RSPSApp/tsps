import { isKnownWaterTextureId } from "../../common/world/WaterTextureIds";
import type { Model } from "./Model";

const MODEL_WATER_TEXTURE = 24;
const TILE_SIZE = 128;
const HALF_TILE_SIZE = TILE_SIZE / 2;
const NO_BASIN_FACES: ReadonlySet<number> = new Set();

export function isModelWaterTexture(id: number): boolean {
    return id === MODEL_WATER_TEXTURE || isKnownWaterTextureId(id);
}

/** Some basins use a blue model surface with translucent ripple geometry just above it. */
export function findModelBasinFaces(model: Model): ReadonlySet<number> {
    const xs = model.verticesX, ys = model.verticesY, zs = model.verticesZ;
    const ripples: { x: number; y: number; z: number }[] = [];
    const planes = new Map<string, { face: number; hits: number; vertices: number[] }[]>();
    if (!model.faceAlphas) return NO_BASIN_FACES;

    for (let face = 0; face < model.faceCount; face++) {
        const a = model.indices1[face], b = model.indices2[face], c = model.indices3[face];
        const y = ys[a];
        if (ys[b] !== y || ys[c] !== y || model.faceColors3[face] === -2) continue;
        const alpha = model.faceAlphas[face] & 255;
        if (alpha >= 48 && alpha <= 224) {
            ripples.push({ x: (xs[a] + xs[b] + xs[c]) / 3, y, z: (zs[a] + zs[b] + zs[c]) / 3 });
        }
    }
    if (ripples.length < 3) return NO_BASIN_FACES;

    for (let face = 0; face < model.faceCount; face++) {
        const a = model.indices1[face], b = model.indices2[face], c = model.indices3[face];
        const y = ys[a], texture = model.faceTextures?.[face] ?? -1;
        const color = model.faceColors1[face] & 0xff80;
        const hue = color >> 10;
        if (ys[b] !== y || ys[c] !== y || model.faceColors3[face] === -2 || texture >= 0 ||
            (model.faceAlphas[face] & 255) > 22 || hue < 24 || hue > 45 || (color & 0x380) === 0) continue;
        const abX = xs[b] - xs[a], abZ = zs[b] - zs[a];
        const acX = xs[c] - xs[a], acZ = zs[c] - zs[a];
        const area = abX * acZ - abZ * acX;
        if (area <= 0) continue;
        let hits = 0;
        for (const ripple of ripples) {
            const gap = y - ripple.y;
            if (gap <= 0 || gap > 3) continue;
            const dx = ripple.x - xs[a], dz = ripple.z - zs[a];
            const u = dx * acZ - dz * acX, v = abX * dz - abZ * dx;
            if (u >= 0 && v >= 0 && u + v <= area) hits++;
        }
        const key = `${y}:${color}`;
        let group = planes.get(key);
        if (!group) planes.set(key, group = []);
        group.push({ face, hits, vertices: [a, b, c] });
    }

    const basinFaces = new Set<number>();
    for (const group of planes.values()) {
        if (!group.some(entry => entry.hits > 0)) continue;
        const vertexKey = (i: number) => `${xs[i]}:${zs[i]}`;
        const neighbors = new Map<string, typeof group>();
        for (const candidate of group) {
            for (const vertex of candidate.vertices) {
                const key = vertexKey(vertex);
                let adjacent = neighbors.get(key);
                if (!adjacent) neighbors.set(key, adjacent = []);
                adjacent.push(candidate);
            }
        }
        const visited = new Set<number>();
        for (const seed of group) {
            if (seed.hits === 0 || visited.has(seed.face)) continue;
            const component = [seed];
            visited.add(seed.face);
            let hits = 0;
            for (const candidate of component) {
                hits += candidate.hits;
                for (const vertex of candidate.vertices) {
                    const key = vertexKey(vertex);
                    for (const adjacent of neighbors.get(key) ?? []) {
                        if (visited.has(adjacent.face)) continue;
                        visited.add(adjacent.face);
                        component.push(adjacent);
                    }
                    neighbors.delete(key);
                }
            }
            if (hits >= 3) for (const { face } of component) basinFaces.add(face);
        }
    }
    return basinFaces;
}

type FootprintPoint = Readonly<{ x: number; z: number }>;

function trianglesOverlap(a: readonly FootprintPoint[], b: readonly FootprintPoint[]): boolean {
    function separates(edges: readonly FootprintPoint[], points: readonly FootprintPoint[]): boolean {
        for (let i = 0; i < 3; i++) {
            const start = edges[i], end = edges[(i + 1) % 3];
            const dx = end.x - start.x, dz = end.z - start.z;
            const side = (point: FootprintPoint) => dx * (point.z - start.z) - dz * (point.x - start.x);
            const inside = Math.sign(side(edges[(i + 2) % 3]));
            if (inside === 0 || points.every(point => inside * side(point) <= 0)) return true;
        }
        return false;
    }
    return !separates(a, b) && !separates(b, a);
}

/** Whether the model supplies a level water surface inside this terrain opening. */
export function modelWaterOverlapsFloorHole(
    model: Model, basinFaces: ReadonlySet<number>, centerX: number, centerZ: number,
    minY: number, maxY: number, opening?: readonly FootprintPoint[],
): boolean {
    const xs = model.verticesX;
    const ys = model.contourVerticesY ?? model.verticesY;
    const zs = model.verticesZ;
    if (!basinFaces.size && !model.faceTextures?.some(isModelWaterTexture)) return false;

    const left = centerX - HALF_TILE_SIZE, right = centerX + HALF_TILE_SIZE;
    const south = centerZ - HALF_TILE_SIZE, north = centerZ + HALF_TILE_SIZE;
    const outsideEdge = (a: number, b: number) => {
        const dx = xs[b] - xs[a], dz = zs[b] - zs[a];
        // Maximum signed distance numerator across the four tile corners.
        return dx * (centerZ - zs[a]) - dz * (centerX - xs[a]) +
            HALF_TILE_SIZE * (Math.abs(dx) + Math.abs(dz)) <= 0;
    };
    for (let face = 0; face < model.faceCount; face++) {
        if (model.faceColors3[face] === -2 ||
            (!basinFaces.has(face) && !isModelWaterTexture(model.faceTextures?.[face] ?? -1))) continue;
        const a = model.indices1[face], b = model.indices2[face], c = model.indices3[face];
        const y = ys[a];
        if (y < minY || y >= maxY || ys[b] !== y || ys[c] !== y) continue;
        if (Math.max(xs[a], xs[b], xs[c]) <= left || Math.min(xs[a], xs[b], xs[c]) >= right ||
            Math.max(zs[a], zs[b], zs[c]) <= south || Math.min(zs[a], zs[b], zs[c]) >= north) continue;
        const area = (xs[b] - xs[a]) * (zs[c] - zs[a]) - (zs[b] - zs[a]) * (xs[c] - xs[a]);
        if (area <= 0 || outsideEdge(a, b) || outsideEdge(b, c) || outsideEdge(c, a)) continue;
        if (!opening || trianglesOverlap([a, b, c].map(i => ({ x: xs[i], z: zs[i] })), opening)) return true;
    }
    return false;
}
