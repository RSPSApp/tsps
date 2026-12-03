import { unpackTemplateChunk } from "../../../common/instance/InstanceTypes";
import type { EnvironmentHost } from "../../../render/render/environment";
import { hdTileInsideBounds, type HdTileBounds } from "./HdSkyAreas";
import rawMasks from "./areaHiding.json";

// 117HD/RLHD at 828a758e, AreaManager + SceneContext.findSceneBase. The importer
// preserves overlapping areas in source order. See public/images/water/LICENSE-117HD.txt.
type AreaMask = readonly [name: string, selection: readonly HdTileBounds[], unhide: readonly HdTileBounds[], fillGaps?: true];
type Origin = readonly [x: number, z: number, plane: number];
const masks = rawMasks as unknown as readonly AreaMask[];
const gapBounds = masks.flatMap(([, bounds, , fillGaps]) => fillGaps ? bounds : []);
const identity: Origin = [0, 0, 0];
const candidatesByRegion = new Map<number, readonly AreaMask[]>();
const sourceOrigins = new WeakMap<number[][][], Origin | null>();
export const HD_AREA_BOX_COUNT = Math.max(...masks.map(([, selection, unhide]) => selection.length + unhide.length));
export const HD_AREA_UNIFORM_VECTORS = 1 + HD_AREA_BOX_COUNT * 2;
export const HD_AREA_UNIFORM_FLOATS = HD_AREA_UNIFORM_VECTORS * 4;

function candidatesAt(x: number, z: number): readonly AreaMask[] {
    const key = ((x >> 6) << 16) + (z >> 6);
    let candidates = candidatesByRegion.get(key);
    if (!candidates) {
        const minX = x & ~63, minZ = z & ~63;
        candidates = masks.filter(([, bounds]) => bounds.some(([left, bottom, right, top]) =>
            left <= minX + 63 && minX <= right && bottom <= minZ + 63 && minZ <= top));
        candidatesByRegion.set(key, candidates);
    }
    return candidates;
}

function findArea(x: number, z: number, plane: number): AreaMask | undefined {
    return candidatesAt(x, z).find(([, bounds]) => bounds.some(box => hdTileInsideBounds(box, x, z, plane)));
}

/** An arbitrary or rotated instance cannot share an upstream area mask with its source. */
function uncachedSourceOrigin(chunks: number[][][]): Origin | undefined {
    let origin: Origin | undefined;
    for (const [p, planes] of chunks.entries()) {
        for (const [x, column] of planes.entries()) {
            for (const [z, packed] of column.entries()) {
                if (packed === -1) continue;
                const source = unpackTemplateChunk(packed);
                if (source.rotation !== 0) return undefined;
                const start: Origin = [(source.chunkX - x) * 8, (source.chunkY - z) * 8, source.plane - p];
                if (!origin) origin = start;
                else if (origin[0] !== start[0] || origin[1] !== start[1] || origin[2] !== start[2]) return undefined;
            }
        }
    }
    return origin;
}

function sourceOrigin(chunks: number[][][]): Origin | undefined {
    let origin = sourceOrigins.get(chunks);
    if (origin === undefined) {
        origin = uncachedSourceOrigin(chunks) ?? null;
        sourceOrigins.set(chunks, origin);
    }
    return origin ?? undefined;
}

/** Gap caps can only be baked where the instance has one consistent source translation. */
export function hdTerrainGapFilter(
    baseX: number, baseZ: number, sizeX: number, sizeZ: number, chunks?: number[][][],
): ((x: number, z: number) => boolean) | undefined {
    const origin = chunks ? sourceOrigin(chunks) : [baseX, baseZ, 0];
    if (!origin) return undefined;
    const [x, z, plane] = origin;
    const relevant = gapBounds.filter(([left, bottom, right, top, low, high]) =>
        left < x + sizeX && x <= right && bottom < z + sizeZ && z <= top && low <= plane && plane <= high);
    if (!relevant.length) return undefined;
    return (localX, localZ) => {
        if (chunks && (chunks[0]?.[localX >> 3]?.[localZ >> 3] ?? -1) === -1) return false;
        return relevant.some(box => hdTileInsideBounds(box, x + localX, z + localZ, plane));
    };
}

export function hdTerrainGapsActive(
    host: EnvironmentHost, playerX: number, playerZ: number, plane: number,
    settings?: { readonly hideUnrelatedAreas?: boolean; readonly fillGapsInTerrain?: boolean },
): boolean {
    if (!settings?.hideUnrelatedAreas || !settings.fillGapsInTerrain) return false;
    if (host.instanceActive) {
        const chunks = host.instanceTemplateChunks;
        const origin = chunks && sourceOrigin(chunks);
        if (!origin) return false;
        playerX += origin[0] - (host.instanceRegionX - 6) * 8;
        playerZ += origin[1] - (host.instanceRegionY - 6) * 8;
        plane += origin[2];
    }
    return findArea(Math.floor(playerX), Math.floor(playerZ), plane)?.[3] === true;
}

export class HdSceneAreaMask {
    readonly uniforms = new Float32Array(HD_AREA_UNIFORM_FLOATS);
    revision = 0;
    private instance?: number[][][] | null;
    private instanceOrigin?: Origin;
    private area?: AreaMask;
    private offset: Origin = identity;

    get activeArea(): string | undefined { return this.area?.[0]; }

    visible(worldX: number, worldZ: number, plane: number): boolean {
        const area = this.area;
        if (!area) return true;
        const x = Math.floor(worldX + this.offset[0]), z = Math.floor(worldZ + this.offset[1]);
        const p = plane + this.offset[2];
        return area[1].some(box => hdTileInsideBounds(box, x, z, p)) || area[2].some(box => hdTileInsideBounds(box, x, z, p));
    }

    update(host: EnvironmentHost, enabled: boolean, playerX: number, playerZ: number, plane: number): boolean {
        let offset: Origin | undefined = identity;
        if (enabled && host.instanceActive) {
            const chunks = host.instanceTemplateChunks;
            if (this.instance !== chunks) {
                this.instance = chunks;
                this.instanceOrigin = chunks ? sourceOrigin(chunks) : undefined;
            }
            const origin = this.instanceOrigin;
            offset = origin && [origin[0] - (host.instanceRegionX - 6) * 8,
                origin[1] - (host.instanceRegionY - 6) * 8, origin[2]];
        }
        const area = enabled && offset ? findArea(Math.floor(playerX + offset[0]), Math.floor(playerZ + offset[1]), plane + offset[2]) : undefined;
        if (this.area === area && (!area || offset!.every((value, index) => this.offset[index] === value))) return false;
        this.area = area;
        this.offset = offset ?? identity;
        this.revision++;
        this.uniforms[0] = 0;
        if (!area) return true;
        const [x, z, p] = this.offset;
        const bounds = [...area[1], ...area[2]];
        // First vec4 is the box count. Each box has exclusive upper X/Z edges and an inclusive plane range.
        this.uniforms[0] = bounds.length;
        for (const [index, [minX, minZ, maxX, maxZ, minPlane, maxPlane]] of bounds.entries()) {
            this.uniforms.set([minX - x, minZ - z, maxX + 1 - x, maxZ + 1 - z, minPlane - p, maxPlane - p, 0, 0], 4 + index * 8);
        }
        return true;
    }
}
