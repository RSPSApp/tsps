import type { GeometryPluginHooks } from "../../GeometryPluginHooks";
import type { VisualAssetBundle } from "../../../../common/cache/VisualAssetBundle";
import type { Model } from "../../../../rs/model/Model";
import { HDOS_ENVIRONMENT_DEFAULTS } from "./HdpsEnvironmentDefaults";

type Mesh = Pick<Model, "verticesCount" | "faceCount" | "verticesX" | "verticesY" | "verticesZ" |
    "indices1" | "indices2" | "indices3" | "faceAlphas">;
type Anchor = { x: number; y: number; height: number };
type ShadowMask = NonNullable<ReturnType<NonNullable<GeometryPluginHooks["buildTerrainShadow"]>>>;
type SunProjection = readonly [number, number];

const PIXELS_PER_TILE = 16;
const PADDING = 2;
const suns = new WeakMap<VisualAssetBundle, Map<number, SunProjection>>();

function projection(sun: readonly [number, number, number]): SunProjection {
    const divisor = Math.abs(sun[1]) < 0.001 ? (sun[1] < 0 ? -0.001 : 0.001) : sun[1];
    const ratio = (value: number) => Math.max(-32768, Math.min(32767, Math.trunc(value * 256 / divisor)));
    return [ratio(sun[0]), ratio(sun[2])];
}

const defaultProjection = projection(HDOS_ENVIRONMENT_DEFAULTS.sun);

function isMesh(entity: unknown): entity is Mesh {
    return entity !== null && typeof entity === "object" && "indices1" in entity && "verticesX" in entity;
}

function spanX(x0: number, z0: number, x1: number, z1: number, z: number): number {
    return z >= Math.min(z0, z1) && z < Math.max(z0, z1) ? x0 + (z - z0) * (x1 - x0) / (z1 - z0) : NaN;
}

function fillSpan(coverage: Uint8Array, start: number, end: number): void {
    for (; start < end && (start & 7); ++start) coverage[start >> 3] |= 1 << (start & 7);
    const endByte = end >> 3;
    if (start >> 3 < endByte) {
        coverage.fill(255, start >> 3, endByte);
        start = endByte << 3;
    }
    for (; start < end; ++start) coverage[start >> 3] |= 1 << (start & 7);
}

/** FtQ projects opaque front faces, then fills the silhouette in shadow pixels. */
function drawTriangle(mask: Uint8Array, size: number, x0: number, z0: number, x1: number, z1: number,
    x2: number, z2: number): boolean {
    if ((x1 - x0) * (z2 - z0) - (z1 - z0) * (x2 - x0) <= 0) return false;
    if (Math.min(x0, x1, x2) >= size || Math.max(x0, x1, x2) < 0) return false;
    let filled = false;
    for (let y = Math.max(0, Math.min(z0, z1, z2)); y < Math.min(size, Math.max(z0, z1, z2)); ++y) {
        const z = y + 0.5;
        const a = spanX(x0, z0, x1, z1, z), b = spanX(x1, z1, x2, z2, z), c = spanX(x2, z2, x0, z0, z);
        const left = Math.min(Number.isNaN(a) ? Infinity : a, Number.isNaN(b) ? Infinity : b, Number.isNaN(c) ? Infinity : c);
        const right = Math.max(Number.isNaN(a) ? -Infinity : a, Number.isNaN(b) ? -Infinity : b, Number.isNaN(c) ? -Infinity : c);
        const start = Math.max(0, Math.ceil(left - 0.5)), end = Math.min(size, Math.ceil(right - 0.5));
        if (start >= end) continue;
        fillSpan(mask, y * size + start, y * size + end);
        filled = true;
    }
    return filled;
}

function floorHeight(heights: Int32Array[], x: number, z: number): number {
    const tileX = x >> 7, tileZ = z >> 7;
    const east = x & 127, north = z & 127;
    const a = heights[tileX], b = heights[tileX + 1];
    if (!a || !b || tileZ < 0 || tileZ + 1 >= a.length) return 0;
    const south = a[tileZ] + ((b[tileZ] - a[tileZ]) * east >> 7);
    const end = a[tileZ + 1] + ((b[tileZ + 1] - a[tileZ + 1]) * east >> 7);
    return south + ((end - south) * north >> 7);
}

export const buildHdpsTerrainShadow: NonNullable<GeometryPluginHooks["buildTerrainShadow"]> = (
    bundle, scene, mapX, mapZ, border, coreSize, maxLevel,
): ShadowMask | undefined => {
    if (!bundle.objects?.length && !bundle.worldModelAliases?.length) return;
    let lookup = suns.get(bundle);
    if (!lookup) {
        lookup = new Map(bundle.environments?.map(row => [row.regionId, projection(row.sun)]));
        suns.set(bundle, lookup);
    }
    const size = coreSize * PIXELS_PER_TILE + PADDING * 2;
    const coverage = new Uint8Array(Math.ceil(size * size / 8));
    const floor = scene.tileHeights[0];
    const seen = new Set<object>();
    let filled = false;
    let xs = new Int32Array(0), zs = new Int32Array(0);
    const add = (anchor: Anchor, entity: unknown, level: number) => {
        if (!isMesh(entity)) return;
        const regionX = (mapX * 64 + (anchor.x >> 7) - border) >> 6;
        const regionZ = (mapZ * 64 + (anchor.y >> 7) - border) >> 6;
        const [sx, sz] = lookup.get((regionX << 8) | regionZ) ?? defaultProjection;
        const y = level === 0 ? 0 : anchor.height - floorHeight(floor, anchor.x, anchor.y);
        const x0 = ((anchor.x - border * 128 - (y * sx >> 8)) >> 3) + PADDING;
        const z0 = ((anchor.y - border * 128 - (y * sz >> 8)) >> 3) + PADDING;
        if (xs.length < entity.verticesCount) {
            xs = new Int32Array(entity.verticesCount);
            zs = new Int32Array(entity.verticesCount);
        }
        for (let i = 0; i < entity.verticesCount; ++i) {
            const h = entity.verticesY[i] | 0;
            xs[i] = x0 + ((entity.verticesX[i] - (h * sx >> 8)) >> 3);
            zs[i] = z0 + ((entity.verticesZ[i] - (h * sz >> 8)) >> 3);
        }
        for (let i = 0; i < entity.faceCount; ++i) {
            if (((entity.faceAlphas?.[i] ?? 0) & 255) > 128) continue;
            const a = entity.indices1[i], b = entity.indices2[i], c = entity.indices3[i];
            filled = drawTriangle(coverage, size, xs[a], zs[a], xs[b], zs[b], xs[c], zs[c]) || filled;
        }
    };
    for (let level = 0; level <= Math.min(maxLevel, scene.levels - 1); ++level) {
        for (const column of scene.tiles[level]) for (const entry of column) {
            for (let tile: typeof entry | undefined = entry; tile; tile = tile.linkedBelow) {
                if (tile.wall) {
                    add(tile.wall, tile.wall.entity0, tile.originalLevel);
                    add(tile.wall, tile.wall.entity1, tile.originalLevel);
                }
                const decoration = tile.renderFloorDecoration;
                if (decoration) add(decoration, decoration.entity, tile.originalLevel);
                for (const loc of tile.locs) {
                    if (seen.has(loc)) continue;
                    seen.add(loc);
                    add(loc, loc.entity, tile.originalLevel);
                }
            }
        }
    }
    return filled ? { size, coverage } : undefined;
};
