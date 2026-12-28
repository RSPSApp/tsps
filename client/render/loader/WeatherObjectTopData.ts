import { isKnownWaterTextureId } from "../../common/world/WaterTextureIds";
import { Scene } from "../../rs/scene/Scene";
import type { SceneTile } from "../../rs/scene/SceneTile";
import type { TextureLoader } from "../../rs/texture/TextureLoader";
import type { Model } from "../../rs/model/Model";
import type { SceneModel } from "../buffer/SceneBuffer";
import { getBridgeLinkedBelow } from "../../game/scene/BridgeTiles";
import { getForcedGroundTerrainTile, getRenderableTerrainTile } from "./FarScene";

export const OBJECT_TOP_RESOLUTION = 8;
export const WEATHER_SHELTER_RESOLUTION = 4;
export const WEATHER_FULL_SHELTER = (1 << WEATHER_SHELTER_RESOLUTION ** 2) - 1;
const MODEL_UNITS_PER_TILE = 128;
const LOC_WATER_TEXTURE = 24;
const CELL = 1 / OBJECT_TOP_RESOLUTION;
const UNITS_IN_TALL_PART = 58;
const CROWN_HEIGHT_BANDS = 24;
const CROWN_AREA_FRACTION = 0.14;
const NO_BASIN_FACES: ReadonlySet<number> = new Set();

export type WeatherTopModel = Pick<SceneModel, "model" | "sceneX" | "sceneZ" | "sceneHeight" | "heightOffset" | "weatherCanopy"> & {
    basinFaces?: ReadonlySet<number>;
    doubleSided?: boolean;
    level?: number;
    planeCullLevel?: number;
};

export function isWeatherLocWaterTexture(id: number): boolean {
    return id === LOC_WATER_TEXTURE || isKnownWaterTextureId(id);
}

/** Some basins use a blue model surface with translucent ripple geometry just above it. */
export function findWeatherBasinFaces(model: Model): ReadonlySet<number> {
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

/** Sparse near-scene atlas. Each cell has Y, dY/dX, dY/dZ and exposed solid confidence.
 * Water has negative confidence and blocks surfaces below it.
 */
export interface WeatherObjectTopData {
    width: number;
    cells: Uint32Array;
    samples: Float32Array;
    /** Planes with detailed water faces, indexed by level then tile Z then tile X. */
    terrainWaterTiles: Uint8Array;
    /** Source height planes that supply real terrain faces, stored as one bit per plane. */
    terrainSurfacePlanes?: Uint8Array;
    /** Visible terrain planes that cover only part of the tile. */
    terrainPartialPlanes?: Uint8Array;
    /** Solid upper terrain at sub-tile resolution, including roofs hidden by the view plane. */
    terrainRoofCoverage?: Uint16Array;
    /** Roof models above each floor, separate from the terrain's upper floors. */
    sceneryRoofCoverage?: Uint16Array;
    /** Deck and platform faces carried by upper-plane scenery. */
    sceneryOverhangCoverage?: Uint16Array;
    /** Steep solid scenery that meets a floor, indexed by source plane and tile. */
    terrainWallCoverage?: Uint16Array;
    /** Solid scenery edges with a narrow ground projection, indexed like cells. */
    sceneryEdges?: Uint32Array;
}

type TerrainInput = { scene: Scene; border: number; maxLevel: number };

/** A cell is covered when the roof triangle overlaps its interior. */
function terrainRoofFaceMask(
    ax: number, az: number, bx: number, bz: number, cx: number, cz: number,
): number {
    const scale = WEATHER_SHELTER_RESOLUTION / MODEL_UNITS_PER_TILE;
    ax *= scale; az *= scale; bx *= scale; bz *= scale; cx *= scale; cz *= scale;
    const area = (bx - ax) * (cz - az) - (cx - ax) * (bz - az);
    if (Math.abs(area) < 1e-6) return 0;
    const edges = [[ax, az, bx - ax, bz - az], [bx, bz, cx - bx, cz - bz], [cx, cz, ax - cx, az - cz]];
    const winding = Math.sign(area);
    const minX = Math.max(0, Math.floor(Math.min(ax, bx, cx)));
    const minZ = Math.max(0, Math.floor(Math.min(az, bz, cz)));
    const maxX = Math.min(WEATHER_SHELTER_RESOLUTION, Math.ceil(Math.max(ax, bx, cx)));
    const maxZ = Math.min(WEATHER_SHELTER_RESOLUTION, Math.ceil(Math.max(az, bz, cz)));
    let mask = 0;
    for (let z = minZ; z < maxZ; z++) {
        for (let x = minX; x < maxX; x++) {
            if (edges.some(([fromX, fromZ, dx, dz]) =>
                winding * (dx * (z + 0.5 - fromZ) - dz * (x + 0.5 - fromX)) + (Math.abs(dx) + Math.abs(dz)) * 0.5 <= 1e-6)) continue;
            mask |= 1 << (z * WEATHER_SHELTER_RESOLUTION + x);
        }
    }
    return mask;
}

function uprightCaps(model: Model, ys: ArrayLike<number>): (face: number) => number {
    const n = model.verticesCount ?? model.verticesX.length;
    let lowest = -Infinity, highest = Infinity;
    for (let i = 0; i < n; i++) {
        lowest = Math.max(lowest, ys[i]);
        highest = Math.min(highest, ys[i]);
    }
    if (lowest - highest < UNITS_IN_TALL_PART) return () => 1;

    const parents = new Int32Array(n);
    const spatial = new Map<string, number>();
    const find = (index: number): number => {
        while (parents[index] !== index) {
            parents[index] = parents[parents[index]];
            index = parents[index];
        }
        return index;
    };
    for (let i = 0; i < n; i++) {
        // Weld exact-position duplicates introduced by material and normal seams.
        const key = `${model.verticesX[i]}:${ys[i]}:${model.verticesZ[i]}`;
        parents[i] = spatial.get(key) ?? i;
        if (parents[i] === i) spatial.set(key, i);
    }
    for (let face = 0; face < model.faceCount; face++) {
        const a = find(model.indices1[face]);
        parents[find(model.indices2[face])] = a;
        parents[find(model.indices3[face])] = a;
    }
    const bounds = new Map<number, number[]>();
    for (let i = 0; i < n; i++) {
        const root = find(i);
        const x = model.verticesX[i], y = ys[i], z = model.verticesZ[i];
        const part = bounds.get(root);
        if (!part) {
            bounds.set(root, [x, x, y, y, z, z]);
            continue;
        }
        part[0] = Math.min(part[0], x); part[1] = Math.max(part[1], x);
        part[2] = Math.min(part[2], y); part[3] = Math.max(part[3], y);
        part[4] = Math.min(part[4], z); part[5] = Math.max(part[5], z);
    }
    const support = new Map<number, { area: Float64Array; weightedY: Float64Array; total: number }>();
    for (const [root, part] of bounds) {
        const height = part[3] - part[2];
        const width = Math.max(part[1] - part[0], part[5] - part[4]);
        if (height >= UNITS_IN_TALL_PART && height >= width * 1.43) {
            support.set(root, { area: new Float64Array(CROWN_HEIGHT_BANDS),
                weightedY: new Float64Array(CROWN_HEIGHT_BANDS), total: 0 });
        }
    }
    for (let face = 0; face < model.faceCount; face++) {
        const a = model.indices1[face], b = model.indices2[face], c = model.indices3[face];
        const root = find(a);
        const bins = support.get(root);
        if (!bins || model.faceColors3[face] === -2 || ((model.faceAlphas?.[face] ?? 0) & 255) > 22 ||
            isWeatherLocWaterTexture(model.faceTextures?.[face] ?? -1)) continue;
        const abX = model.verticesX[b] - model.verticesX[a], abZ = model.verticesZ[b] - model.verticesZ[a];
        const acX = model.verticesX[c] - model.verticesX[a], acZ = model.verticesZ[c] - model.verticesZ[a];
        const abY = ys[b] - ys[a], acY = ys[c] - ys[a];
        const area = abX * acZ - abZ * acX;
        const slope = Math.hypot(abY * acZ - acY * abZ, abX * acY - acX * abY);
        if (area <= 0 || slope > area * 1.5) continue;
        const part = bounds.get(root)!;
        const y = (ys[a] + ys[b] + ys[c]) / 3;
        const band = Math.min(CROWN_HEIGHT_BANDS - 1, Math.floor(
            (y - part[2]) / (part[3] - part[2]) * CROWN_HEIGHT_BANDS));
        bins.area[band] += area;
        bins.weightedY[band] += area * y;
        bins.total += area;
    }
    const crownY = new Map<number, number>();
    for (const [root, bins] of support) {
        // A few pixels of sword or finial do not outweigh a much broader cap below.
        let remaining = bins.total * CROWN_AREA_FRACTION;
        for (let band = 0; band < CROWN_HEIGHT_BANDS; band++) {
            const area = bins.area[band];
            if (area <= 0) continue;
            remaining -= area;
            if (remaining <= 0) {
                crownY.set(root, bins.weightedY[band] / area);
                break;
            }
        }
    }
    return (face: number) => {
        const a = model.indices1[face], b = model.indices2[face], c = model.indices3[face];
        const root = find(a);
        const crown = crownY.get(root);
        if (crown === undefined) return 1;
        const part = bounds.get(root)!;
        const height = Math.max(1, part[3] - crown);
        const top = (part[3] - (ys[a] + ys[b] + ys[c]) / 3) / height;
        // Tall ornaments expose their crowns. Suppress small upward folds on lower parts.
        const cap = Math.max(0, Math.min(1, (top - 0.68) / 0.27));
        return cap * cap * (3 - 2 * cap);
    };
}

/** Rasterize static model faces and shaped terrain water into vertical visibility columns. */
export function* buildWeatherObjectTops(
    models: readonly WeatherTopModel[], tileSpan: number, textures: Pick<TextureLoader, "isTransparent">,
    terrain?: TerrainInput,
): Generator<void, WeatherObjectTopData> {
    const width = tileSpan * OBJECT_TOP_RESOLUTION;
    const count = width ** 2, tilesPerPlane = tileSpan ** 2;
    const tops = new Float32Array(count * 4);
    const visibleHeights = new Float32Array(count).fill(Infinity);
    const centerHits = new Uint8Array(count);
    const terrainWaterTiles = new Uint8Array(tilesPerPlane * Scene.MAX_LEVELS);
    const terrainSurfacePlanes = terrain ? new Uint8Array(tilesPerPlane) : undefined;
    const terrainPartialPlanes = terrain ? new Uint8Array(tilesPerPlane) : undefined;
    const terrainRoofCoverage = terrain ? new Uint16Array(tilesPerPlane * Scene.MAX_LEVELS) : undefined;
    const sceneryRoofCoverage = terrain ? new Uint16Array(tilesPerPlane * Scene.MAX_LEVELS) : undefined;
    const sceneryOverhangCoverage = terrain ? new Uint16Array(tilesPerPlane * Scene.MAX_LEVELS) : undefined;
    const terrainWallCoverage = terrain ? new Uint16Array(tilesPerPlane * Scene.MAX_LEVELS) : undefined;
    const sceneryEdges = new Set<number>();

    function markSceneryEdge(ax: number, az: number, bx: number, bz: number): void {
        const steps = Math.ceil(2 * Math.hypot(bx - ax, bz - az) / CELL);
        for (let step = 0; step <= steps; step++) {
            const t = steps > 0 ? step / steps : 0;
            const x = Math.floor((ax + (bx - ax) * t) / CELL);
            const z = Math.floor((az + (bz - az) * t) / CELL);
            if (x >= 0 && z >= 0 && x < width && z < width) sceneryEdges.add(z * width + x);
        }
    }

    function markWallSlice(plane: number, slice: number, ax: number, ay: number, az: number,
        bx: number, by: number, bz: number, cx: number, cy: number, cz: number): void {
        if (!terrainWallCoverage || Math.max(ay, by, cy) < slice + 0.045 || Math.min(ay, by, cy) >= slice) return;
        const normalX = (by - ay) * (cz - az) - (cy - ay) * (bz - az);
        const normalY = (bx - ax) * (cz - az) - (cx - ax) * (bz - az);
        const normalZ = (bx - ax) * (cy - ay) - (cx - ax) * (by - ay);
        if (Math.hypot(normalX, normalZ) <= Math.abs(normalY) * 3) return;

        // Slice the face close to the floor. Elevated parapets and sloped overhangs
        // cannot block the wind path from the exterior into an opening below.
        const vertices = [[ax, ay, az], [bx, by, bz], [cx, cy, cz]];
        const ends: [number, number][] = [];
        for (let i = 0; i < 3; i++) {
            const [x0, y0, z0] = vertices[i], [x1, y1, z1] = vertices[(i + 1) % 3];
            if ((y0 < slice) === (y1 < slice)) continue;
            const t = (slice - y0) / (y1 - y0);
            ends.push([x0 + (x1 - x0) * t, z0 + (z1 - z0) * t]);
        }
        if (ends.length !== 2) return;
        const [[x, z], [endX, endZ]] = ends;
        markSceneryEdge(x, z, endX, endZ);
        const scale = WEATHER_SHELTER_RESOLUTION, max = scale * tileSpan;
        const steps = Math.max(1, Math.ceil(Math.hypot(endX - x, endZ - z) * scale * 3));
        for (let step = 0; step <= steps; step++) {
            const t = step / steps;
            const atX = (x + (endX - x) * t) * scale, atZ = (z + (endZ - z) * t) * scale;
            // Mark both sides of a face on an exact sample or map boundary.
            for (let j = Math.floor(atZ - 0.025); j <= Math.floor(atZ + 0.025); j++) {
                for (let i = Math.floor(atX - 0.025); i <= Math.floor(atX + 0.025); i++) {
                    if (i < 0 || j < 0 || i >= max || j >= max) continue;
                    const tile = plane * tilesPerPlane + Math.floor(j / scale) * tileSpan + Math.floor(i / scale);
                    terrainWallCoverage[tile] |= 1 << ((j % scale) * scale + (i % scale));
                }
            }
        }
    }

    function markSceneryRoof(x: number, z: number, y: number, roofPlane: number, coverage: Uint16Array): void {
        if (!terrain) return;
        const worldX = (x + 0.5) * CELL, worldZ = (z + 0.5) * CELL;
        const tileX = Math.floor(worldX), tileZ = Math.floor(worldZ);
        const fX = worldX - tileX, fZ = worldZ - tileZ;
        const sx = tileX + terrain.border, sz = tileZ + terrain.border;
        const bit = 1 << (Math.floor(fZ * WEATHER_SHELTER_RESOLUTION) * WEATHER_SHELTER_RESOLUTION +
            Math.floor(fX * WEATHER_SHELTER_RESOLUTION));
        for (let plane = roofPlane; plane >= 0; plane--) {
            const heights = terrain.scene.tileHeights[plane];
            const near = heights[sx][sz] + (heights[sx + 1][sz] - heights[sx][sz]) * fX;
            const far = heights[sx][sz + 1] + (heights[sx + 1][sz + 1] - heights[sx][sz + 1]) * fX;
            if ((near + (far - near) * fZ) / MODEL_UNITS_PER_TILE - y < 0.40) continue;
            coverage[plane * tilesPerPlane + tileZ * tileSpan + tileX] |= bit;
        }
    }

    function drawFace(ax: number, ay: number, az: number, bx: number, by: number, bz: number,
        cx: number, cy: number, cz: number, water: boolean, cap = 1, canopy = false, roofPlane = -1,
        roofCoverage?: Uint16Array): boolean {
        const abX = bx - ax, abZ = bz - az;
        const acX = cx - ax, acZ = cz - az;
        const projectedArea = abX * acZ - abZ * acX;
        if (Math.abs(projectedArea) < 1e-6) return false;
        const gradientX = ((by - ay) * acZ - (cy - ay) * abZ) / projectedArea;
        const gradientZ = (abX * (cy - ay) - acX * (by - ay)) / projectedArea;
        const grade = Math.hypot(gradientX, gradientZ);
        const castsCover = roofCoverage && roofPlane >= 0 && (roofCoverage === sceneryRoofCoverage || grade <= 1);
        // Model Y is negative up. Positive X/Z area means the normal points up.
        // Foliage cards can be double-sided. Vertical cards hold almost no snow.
        if (canopy && (cap < 0.08 || grade > 2.9)) return false;
        const confidence = water ? -1 : (projectedArea > 0 || canopy) && grade < (canopy ? 2.9 : 2.4)
            ? Math.max(0.25, 1 - grade * 0.26) * cap : 0;
        const pad = confidence > 0.08 ? CELL * 0.68 : 0;
        const minX = Math.max(0, Math.floor((Math.min(ax, bx, cx) - pad) / CELL));
        const maxX = Math.min(width - 1, Math.floor((Math.max(ax, bx, cx) + pad) / CELL));
        const minZ = Math.max(0, Math.floor((Math.min(az, bz, cz) - pad) / CELL));
        const maxZ = Math.min(width - 1, Math.floor((Math.max(az, bz, cz) + pad) / CELL));
        const area = Math.abs(projectedArea);
        const edgeU = pad > 0 ? area / Math.hypot(acX, acZ) : 0;
        const edgeV = pad > 0 ? area / Math.hypot(abX, abZ) : 0;
        const edgeW = pad > 0 ? area / Math.hypot(bx - cx, bz - cz) : 0;
        let covered = false;
        for (let z = minZ; z <= maxZ; z++) {
            const sampleZ = (z + 0.5) * CELL - az;
            for (let x = minX; x <= maxX; x++) {
                const sampleX = (x + 0.5) * CELL - ax;
                const u = (sampleX * acZ - sampleZ * acX) / projectedArea;
                const v = (abX * sampleZ - abZ * sampleX) / projectedArea;
                let sampleConfidence = confidence;
                const centerHit = u >= -0.0001 && v >= -0.0001 && u + v <= 1.0001;
                if (!centerHit) {
                    if (pad === 0) continue;
                    const distance = Math.max(-u * edgeU, -v * edgeV, (u + v - 1) * edgeW);
                    if (distance >= pad) continue;
                    sampleConfidence *= 0.75 * (1 - distance / pad);
                }
                covered = true;
                const y = ay + gradientX * sampleX + gradientZ * sampleZ;
                if (centerHit && castsCover) markSceneryRoof(x, z, y, roofPlane, roofCoverage);
                const cell = z * width + x, i = cell * 4;
                // A tiny feature near the ray can feather into adjacent samples, but an
                // intersected face owns the column ahead of any extrapolated plane.
                const priority = Number(centerHit) - centerHits[cell];
                if (priority < 0 || (priority === 0 && visibleHeights[cell] < y - 0.002)) continue;
                if (priority === 0 && Math.abs(y - visibleHeights[cell]) <= 0.002 &&
                    (tops[i + 3] < 0 || (sampleConfidence >= 0 && tops[i + 3] >= sampleConfidence))) continue;
                visibleHeights[cell] = y;
                centerHits[cell] = Number(centerHit);
                tops[i] = y;
                tops[i + 1] = gradientX;
                tops[i + 2] = gradientZ;
                tops[i + 3] = sampleConfidence;
            }
        }
        return covered;
    }

    if (terrain && terrainSurfacePlanes && terrainPartialPlanes) {
        const { scene, border, maxLevel } = terrain;
        const addTerrain = (tile: SceneTile | undefined, index: number) => {
            const model = tile?.tileModel;
            if (!tile || !model?.faces.length || model.floorHoleRimY !== undefined) return;
            const plane = tile.originalLevel;
            terrainSurfacePlanes[index] |= 1 << plane;
            let projectedArea = 0;
            for (const { vertices: [a, b, c] } of model.faces) {
                projectedArea += Math.abs((b.x - a.x) * (c.z - a.z) - (c.x - a.x) * (b.z - a.z));
                if (!isKnownWaterTextureId(a.textureId) && !isKnownWaterTextureId(b.textureId) && !isKnownWaterTextureId(c.textureId)) continue;
                const covered = drawFace(
                    a.x / MODEL_UNITS_PER_TILE - border, a.y / MODEL_UNITS_PER_TILE, a.z / MODEL_UNITS_PER_TILE - border,
                    b.x / MODEL_UNITS_PER_TILE - border, b.y / MODEL_UNITS_PER_TILE, b.z / MODEL_UNITS_PER_TILE - border,
                    c.x / MODEL_UNITS_PER_TILE - border, c.y / MODEL_UNITS_PER_TILE, c.z / MODEL_UNITS_PER_TILE - border,
                    true,
                );
                if (covered) terrainWaterTiles[plane * tilesPerPlane + index] = 1;
            }
            if (projectedArea < 2 * MODEL_UNITS_PER_TILE ** 2) terrainPartialPlanes[index] |= 1 << plane;
        };
        const addRoof = (tile: SceneTile | undefined, index: number, sx: number, sz: number) => {
            const model = tile?.tileModel;
            const plane = tile?.originalLevel ?? 0;
            if (plane === 0 || !model?.faces.length || model.floorHoleRimY !== undefined) return;
            const cell = plane * tilesPerPlane + index;
            const x0 = sx * MODEL_UNITS_PER_TILE, z0 = sz * MODEL_UNITS_PER_TILE;
            for (const { vertices: [a, b, c] } of model.faces) {
                terrainRoofCoverage![cell] |= terrainRoofFaceMask(a.x - x0, a.z - z0, b.x - x0, b.z - z0, c.x - x0, c.z - z0);
            }
        };
        for (let level = 0; level < scene.levels; level++) {
            for (let z = 0; z < tileSpan; z++) {
                for (let x = 0; x < tileSpan; x++) {
                    const sx = x + border, sz = z + border, index = z * tileSpan + x;
                    const forced = getForcedGroundTerrainTile(scene, level, sx, sz);
                    addTerrain(forced, index);
                    addRoof(forced, index, sx, sz);
                    const tile = getRenderableTerrainTile(scene, level, sx, sz, maxLevel);
                    addTerrain(tile, index);
                    if (level === 0) addTerrain(getBridgeLinkedBelow(tile), index);
                    // The roof stays physical when the renderer cuts it away to reveal the room.
                    const physical = tile ?? getRenderableTerrainTile(scene, level, sx, sz, scene.levels - 1);
                    addRoof(physical, index, sx, sz);
                    if (level === 0) addRoof(getBridgeLinkedBelow(physical), index, sx, sz);
                }
                yield;
            }
        }
    }

    const basinFacesByModel = new Map<Model, ReadonlySet<number>>();
    for (const loc of models) {
        const { model } = loc;
        let basinFaces = loc.basinFaces ?? basinFacesByModel.get(model);
        if (!basinFaces) {
            basinFaces = findWeatherBasinFaces(model);
            basinFacesByModel.set(model, basinFaces);
        }
        const ys = model.contourVerticesY ?? model.verticesY;
        let canopy = !!loc.weatherCanopy;
        let crownTop = Infinity, crownBase = -Infinity;
        if (canopy) {
            const vertexCount = model.usedVertexCount ?? model.verticesCount ?? ys.length;
            for (let i = 0; i < vertexCount; i++) {
                crownTop = Math.min(crownTop, ys[i]);
                crownBase = Math.max(crownBase, ys[i]);
            }
            canopy = crownBase - crownTop >= UNITS_IN_TALL_PART;
        }
        const capWeight = canopy ? undefined : uprightCaps(model, ys);
        const yOffset = loc.heightOffset ? -loc.heightOffset : loc.sceneHeight;
        const cullPlane = loc.planeCullLevel ?? loc.level ?? 0;
        // A roof that shows from below culls with the ground, but shelters from its own plane.
        const wallPlane = loc.doubleSided ? Math.max(cullPlane, loc.level ?? 0) : cullPlane;
        const wallSlice = loc.sceneHeight / MODEL_UNITS_PER_TILE - 0.25;
        for (let face = 0; face < model.faceCount; face++) {
            if (model.faceColors3[face] === -2) continue;
            const texture = model.faceTextures?.[face] ?? -1;
            const water = basinFaces.has(face) || isWeatherLocWaterTexture(texture);
            if (!water && ((model.faceAlphas?.[face] ?? 0) & 255) > 22) continue;
            const cutout = !water && texture >= 0 && textures.isTransparent(texture);
            if (!water && !canopy && cutout) continue;
            const a = model.indices1[face], b = model.indices2[face], c = model.indices3[face];
            const crown = canopy ? Math.min(1, Math.max(0,
                ((crownBase - (ys[a] + ys[b] + ys[c]) / 3) / (crownBase - crownTop) - 0.41) / 0.31)) : 0;
            const exposure = canopy ? crown * crown * (3 - 2 * crown) * (cutout ? 0.72 : 1) : capWeight!(face);
            const ax = (loc.sceneX + model.verticesX[a]) / MODEL_UNITS_PER_TILE;
            const az = (loc.sceneZ + model.verticesZ[a]) / MODEL_UNITS_PER_TILE;
            const bx = (loc.sceneX + model.verticesX[b]) / MODEL_UNITS_PER_TILE;
            const bz = (loc.sceneZ + model.verticesZ[b]) / MODEL_UNITS_PER_TILE;
            const cx = (loc.sceneX + model.verticesX[c]) / MODEL_UNITS_PER_TILE;
            const cz = (loc.sceneZ + model.verticesZ[c]) / MODEL_UNITS_PER_TILE;
            const projectedArea = Math.abs((bx - ax) * (cz - az) - (cx - ax) * (bz - az));
            if (!water && !cutout && !canopy && projectedArea < CELL * CELL &&
                Math.max(ys[a], ys[b], ys[c]) - Math.min(ys[a], ys[b], ys[c]) >= 16) {
                // Walls can be nearly vertical with too little projected area to register on the tops map.
                markSceneryEdge(ax, az, bx, bz);
                markSceneryEdge(bx, bz, cx, cz);
                markSceneryEdge(cx, cz, ax, az);
            }
            const ay = (yOffset + ys[a]) / MODEL_UNITS_PER_TILE;
            const by = (yOffset + ys[b]) / MODEL_UNITS_PER_TILE;
            const cy = (yOffset + ys[c]) / MODEL_UNITS_PER_TILE;
            if (!water && !cutout && !canopy && wallPlane >= 0 && wallPlane < Scene.MAX_LEVELS) {
                markWallSlice(wallPlane, wallSlice, ax, ay, az, bx, by, bz, cx, cy, cz);
            }
            // SceneLocs marks roof types as double-sided. Other opaque upper-plane
            // geometry such as decks only covers the floors below its own plane.
            const roofPlane = terrain ? Math.min(wallPlane, terrain.scene.levels - 1) - (loc.doubleSided ? 0 : 1) : -1;
            const roofCoverage = water || cutout || canopy ? undefined
                : loc.doubleSided ? sceneryRoofCoverage : sceneryOverhangCoverage;
            drawFace(ax, ay, az, bx, by, bz, cx, cy, cz, water, exposure, canopy && !water, roofPlane, roofCoverage);
        }
        yield;
    }

    let used = 0;
    for (let cell = 0; cell < count; cell++) {
        if (tops[cell * 4 + 3] !== 0) used++;
    }
    const cells = new Uint32Array(used);
    const samples = new Float32Array(used * 4);
    let output = 0;
    for (let cell = 0; cell < count; cell++) {
        const i = cell * 4;
        if (tops[i + 3] === 0) continue;
        cells[output] = cell;
        samples.set(tops.subarray(i, i + 4), output * 4);
        output++;
    }
    return { width, cells, samples, terrainWaterTiles, terrainSurfacePlanes, terrainPartialPlanes, terrainRoofCoverage,
        sceneryRoofCoverage, sceneryOverhangCoverage, terrainWallCoverage,
        sceneryEdges: sceneryEdges.size ? Uint32Array.from(sceneryEdges) : undefined };
}
