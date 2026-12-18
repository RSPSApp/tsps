import type { WebGLOsrsRenderer } from "../../../../render/WebGLOsrsRenderer";
import type { WebGPURenderer } from "../../../../render/webgpu/WebGPURenderer";
import type { openPluginCaches } from "../../../../rs/cache/PluginCacheMount";
import type { VisualEnvironment } from "../../../../common/cache/VisualEnvironment";
import { hslToRgb } from "../../../../rs/util/ColorUtil";
import { hdpsRgb } from "./HdpsEnvironment";
import { HDOS_PALETTE_GAMMA } from "./HdpsEnvironmentDefaults";
import { decodeHdosMapMetadata, type HdosPointLight } from "./HdosMapMetadata";

export const POINT_LIGHT_TILE_SIZE = 256;
const LIGHT_PLANES = 4;
export const POINT_LIGHT_TILE_ROWS = POINT_LIGHT_TILE_SIZE * LIGHT_PLANES;
export const POINT_LIGHT_DATA_WIDTH = 256;
const MAX_POINT_LIGHTS = 8192;
export const POINT_LIGHT_DATA_ROWS = MAX_POINT_LIGHTS * 2 / POINT_LIGHT_DATA_WIDTH;
// Native terrain triangles use four visibility bits in north, west, east, south order.
export const POINT_LIGHT_EDGE_MASKS = [15, 0, 12, 3, 5, 10] as const;

// CX picks a preset from F6d's serialized order as [base, waveform, speed, amplitude].
const PRESETS = [
    [0, 0, 2048, 2048], [0, 0, 2048, 2048], [0, 1, 2048, 2048], [0, 1, 4096, 2048],
    [0, 4, 2048, 2048], [0, 4, 8192, 2048], [1280, 3, 2048, 768], [1280, 3, 4096, 768],
    [1024, 3, 2048, 1024], [1024, 3, 4096, 1024], [1536, 3, 2048, 512], [1536, 3, 4096, 512],
    [0, 2, 2048, 2048], [0, 2, 8192, 2048], [1280, 1, 2048, 768], [1536, 1, 4096, 512],
    [1792, 1, 8192, 256], [0, 5, 512, 2048], [750, 5, 512, 4096],
] as const;
const SINE = Int16Array.from({ length: 2048 }, (_, phase) =>
    (Math.trunc(Math.sin(phase * Math.PI / 1024) * 65536) >> 6) + 1024);

export function decodeHdosLightNoise(bytes: Int8Array): Int32Array {
    if (bytes.length !== 8192) throw new Error("Invalid HDOS light attenuation noise size");
    const data = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
    return Int32Array.from({ length: 2048 }, (_, index) => data.getInt32(index * 4));
}

export function hdpsLightIntensity(effect: number, elapsedMs: number, noise?: Int32Array): number {
    // This cache has no effect 31 definitions. Unknown presets use the native constant default.
    const [base, kind, speed, amplitude] = PRESETS[effect & 31] ?? PRESETS[0];
    const phase = (((effect << 3) & 0x700) + Math.floor(speed * elapsedMs / 5000)) & 2047;
    let wave = 2048;
    switch (kind) {
        case 1: wave = SINE[phase]; break;
        case 2: wave = phase; break;
        case 3: wave = noise ? noise[phase] >> 1 : 2048; break;
        case 4: wave = (phase >> 10) << 11; break;
        case 5: wave = Math.min(phase, 2048 - phase) << 1; break;
    }
    return (base + ((amplitude * wave) >> 11)) / 2048;
}

type PluginCaches = NonNullable<ReturnType<typeof openPluginCaches>>;
type MapCacheReader = Pick<PluginCaches, "readFile" | "readNamedFile">;
type Color = readonly [number, number, number];
type RegionLight = HdosPointLight & { color: Color };
type RegionMetadata = { environment?: VisualEnvironment; lights: readonly RegionLight[] };
const EMPTY_REGION: RegionMetadata = { lights: [] };

export class HdpsNativeMapSource {
    private readonly regions = new Map<number, RegionMetadata>();
    readonly noise?: Int32Array;

    constructor(private readonly cache: MapCacheReader) {
        try {
            // The native CX lookup reads index 10's light_attenuation_noise file.
            this.noise = decodeHdosLightNoise(cache.readFile({ cache: "hdps", index: 10, archive: 200, file: 0 }));
        } catch (error) {
            console.warn("HDPS: native point-light noise is unavailable", error);
        }
    }

    region(x: number, z: number): readonly RegionLight[] {
        return this.load(x, z).lights;
    }

    environment(regionId: number): VisualEnvironment | undefined {
        return this.load(regionId >> 8, regionId & 255).environment;
    }

    private load(x: number, z: number): RegionMetadata {
        if (x < 0 || z < 0 || x > 255 || z > 255) return EMPTY_REGION;
        const id = x << 8 | z;
        const cached = this.regions.get(id);
        if (cached) return cached;
        const source = this.readMap(id, `mm${x}_${z}`, true);
        const legacy = !source?.environment ? this.readMap(id, `m${x}_${z}`, false) : undefined;
        const metadata: RegionMetadata = {
            environment: source?.environment ?? legacy?.environment,
            lights: (source ?? legacy)?.lights.map(light => ({
                ...light, color: hdpsRgb(hslToRgb(light.hsl, Math.fround(HDOS_PALETTE_GAMMA))),
            })) ?? EMPTY_REGION.lights,
        };
        this.regions.set(id, metadata);
        return metadata;
    }

    private readMap(id: number, name: string, merged: boolean): ReturnType<typeof decodeHdosMapMetadata> | undefined {
        try {
            const data = this.cache.readNamedFile("hdps", 5, name, 0);
            return data && decodeHdosMapMetadata(id, data, merged);
        } catch (error) {
            console.warn(`HDPS: native map metadata could not be read for ${name}`, error);
        }
    }
}

type Renderer = WebGLOsrsRenderer | WebGPURenderer;
type LightMapSquare = {
    getLocalTileSpan?(): number;
    getLocTypeRotsAtLocal?(level: number, x: number, z: number): readonly number[];
    tileLocTypeRotByLevel?: readonly Uint8Array[];
};
type GridRenderer = Pick<Renderer, "sampleHeightAtExactPlane" | "playerPosUni" | "instanceActive"> & {
    instanceTemplateChunks?: number[][][] | null;
    instanceRegionX?: number;
    instanceRegionY?: number;
    mapManager: { getMap(x: number, z: number): LightMapSquare | undefined };
};
type PositionedLight = { x: number; z: number; plane: number; radius: number; light: RegionLight };
type DiagonalRotation = (plane: number, x: number, z: number) => number;

function diagonalRotation(map: LightMapSquare | undefined, plane: number, x: number, z: number): number {
    // FwQ.V uses the first anchored world loc. Walls, wall decorations and
    // floor decorations occupy other scene slots.
    for (const packed of map?.getLocTypeRotsAtLocal?.(plane, x, z) ?? []) {
        const shape = packed & 63;
        if (shape >= 9 && shape < 22) return shape === 9 ? packed >>> 6 : -1;
    }
    return -1;
}

/** WebGL can replace individual plane arrays while retaining the map square and its outer array. */
function captureLocData(previous: Array<Uint8Array | undefined>, offset: number, map?: LightMapSquare): boolean {
    let changed = false;
    for (let plane = 0; plane < LIGHT_PLANES; plane++) {
        const data = map?.tileLocTypeRotByLevel?.[plane];
        if (previous[offset + plane] !== data) changed = true;
        previous[offset + plane] = data;
    }
    return changed;
}

/** F2j.u checks the light's row spans on each side of a placed diagonal wall. */
export function hdpsTerrainLightEdgeCode(spans: Int16Array, row: number, rowOrigin: number, x: number, rotation: number): number {
    if (rotation < 0) return 0;
    const odd = rotation & 1;
    const span = spans[row];
    const start = rowOrigin + (span >> 8);
    const end = start + (span & 255);
    const containsAcrossEdge = (adjacent: number) => {
        if (adjacent < 0 || adjacent >= spans.length) return false;
        const span = spans[adjacent];
        const start = rowOrigin + (span >> 8);
        return start < x && x < start + (span & 255);
    };
    if (x + 1 < end || containsAcrossEdge(row + (odd ? 1 : -1))) return odd ? 4 : 2;
    if (x - 1 >= start || containsAcrossEdge(row + (odd ? -1 : 1))) return odd ? 5 : 3;
    return 1;
}

/** Keep the four native light indices per tile in a fixed window around the player. */
export class HdpsPointLightGrid {
    readonly tiles = new Uint16Array(POINT_LIGHT_TILE_SIZE * POINT_LIGHT_TILE_ROWS * 4);
    readonly data = new Float32Array(POINT_LIGHT_DATA_WIDTH * POINT_LIGHT_DATA_ROWS * 4);
    readonly origin = new Float32Array(2);
    revision = 0;
    dataRevision = 0;
    private readonly lights: RegionLight[] = [];
    private readonly maps: Array<LightMapSquare | undefined> = [];
    private readonly nextMaps: Array<LightMapSquare | undefined> = [];
    private readonly mapLocData: Array<Uint8Array | undefined> = [];
    private source?: HdpsNativeMapSource;
    private instanceTemplate?: number[][][];
    private instanceMap?: LightMapSquare;
    private readonly instanceLocData: Array<Uint8Array | undefined> = [];

    get dataRows(): number { return Math.ceil(this.lights.length * 2 / POINT_LIGHT_DATA_WIDTH); }

    update(source: HdpsNativeMapSource | undefined, renderer: GridRenderer, elapsedMs: number): boolean {
        if (!source) return false;
        const [playerX, playerZ] = renderer.playerPosUni;
        if (!Number.isFinite(playerX) || !Number.isFinite(playerZ)) return false;
        const originX = Math.floor(playerX / 32) * 32 - POINT_LIGHT_TILE_SIZE / 2;
        const originZ = Math.floor(playerZ / 32) * 32 - POINT_LIGHT_TILE_SIZE / 2;
        const shifted = source !== this.source || originX !== this.origin[0] || originZ !== this.origin[1];
        if (renderer.instanceActive) {
            const { instanceTemplateChunks: template, instanceRegionX: regionX, instanceRegionY: regionZ } = renderer;
            if (!template || regionX === undefined || regionZ === undefined) return false;
            const map = renderer.mapManager.getMap(regionX >> 3, regionZ >> 3);
            // The renderer leaves the previous map on screen while building the instance.
            if (!map || (map.getLocalTileSpan?.() ?? 0) <= 64) return false;
            const locDataChanged = captureLocData(this.instanceLocData, 0, map);
            if (shifted || template !== this.instanceTemplate || map !== this.instanceMap || locDataChanged) {
                this.reset(source, originX, originZ);
                this.instanceTemplate = template;
                this.instanceMap = map;
                this.maps.length = 0;
                this.nextMaps.length = 0;
                this.mapLocData.length = 0;
                this.placeInstance(source, renderer, template, regionX - 6, regionZ - 6);
            }
        } else {
            this.updateOverworld(source, renderer, originX, originZ, shifted || this.instanceTemplate !== undefined);
            this.instanceTemplate = undefined;
            this.instanceMap = undefined;
            this.instanceLocData.length = 0;
        }
        return this.animate(source, elapsedMs);
    }

    private reset(source: HdpsNativeMapSource, originX: number, originZ: number): void {
        this.source = source;
        this.origin[0] = originX;
        this.origin[1] = originZ;
        this.revision++;
        this.dataRevision++;
        this.tiles.fill(0);
        this.lights.length = 0;
    }

    private updateOverworld(source: HdpsNativeMapSource, renderer: GridRenderer,
        originX: number, originZ: number, changed: boolean): void {
        // The mounted cache's largest span is ten tiles. Include adjacent regions for spillover.
        const minX = (originX >> 6) - 1, minZ = (originZ >> 6) - 1;
        const maxX = ((originX + POINT_LIGHT_TILE_SIZE - 1) >> 6) + 1;
        const maxZ = ((originZ + POINT_LIGHT_TILE_SIZE - 1) >> 6) + 1;
        let mapIndex = 0;
        for (let x = minX; x <= maxX; x++) {
            for (let z = minZ; z <= maxZ; z++) {
                const map = renderer.mapManager.getMap(x, z);
                this.nextMaps[mapIndex] = map;
                const locDataChanged = captureLocData(this.mapLocData, mapIndex * LIGHT_PLANES, map);
                if (this.maps[mapIndex] !== map || locDataChanged) changed = true;
                mapIndex++;
            }
        }
        if (!changed) return;
        this.maps.length = mapIndex;
        this.nextMaps.length = mapIndex;
        this.mapLocData.length = mapIndex * LIGHT_PLANES;
        this.reset(source, originX, originZ);
        const rotationAt: DiagonalRotation = (plane, x, z) =>
            diagonalRotation(renderer.mapManager.getMap(x >> 6, z >> 6), plane, x & 63, z & 63);
        mapIndex = 0;
        for (let x = minX; x <= maxX; x++) {
            for (let z = minZ; z <= maxZ; z++) {
                const map = this.nextMaps[mapIndex];
                this.maps[mapIndex++] = map;
                if (!map || (map.getLocalTileSpan?.() ?? 64) > 64) continue;
                for (const light of source.region(x, z)) {
                    const plane = light.flags & 7;
                    if (plane > 3) continue;
                    this.place({ x: x * 64 + light.x / 128, z: z * 64 + light.z / 128,
                        plane, radius: light.radius + 0.5, light }, renderer, rotationAt);
                }
            }
        }
    }

    private placeInstance(source: HdpsNativeMapSource, renderer: GridRenderer, template: number[][][],
        chunkBaseX: number, chunkBaseZ: number): void {
        const rotationAt: DiagonalRotation = (plane, x, z) =>
            diagonalRotation(this.instanceMap, plane, x - chunkBaseX * 8, z - chunkBaseZ * 8);
        for (const [plane, columns] of template.entries()) {
            for (const [destX, column] of columns.entries()) {
                for (const [destZ, packed] of column.entries()) {
                    if (packed === -1) continue;
                    const sourceX = packed >> 14 & 1023;
                    const sourceZ = packed >> 3 & 2047;
                    const sourcePlane = packed >> 24 & 3;
                    const rotation = packed >> 1 & 3;
                    for (const light of source.region(sourceX >> 3, sourceZ >> 3)) {
                        if ((light.flags & 7) !== sourcePlane || light.x >> 10 !== (sourceX & 7) ||
                            light.z >> 10 !== (sourceZ & 7)) continue;
                        const x = light.x & 1023, z = light.z & 1023;
                        // NW.a/Q rotate the position within the 8×8 tile chunk in model units.
                        const rotatedX = [x, z, 1023 - x, 1023 - z][rotation];
                        const rotatedZ = [z, 1023 - x, 1023 - z, x][rotation];
                        this.place({ x: (chunkBaseX + destX) * 8 + rotatedX / 128,
                            z: (chunkBaseZ + destZ) * 8 + rotatedZ / 128,
                            plane, radius: light.radius + 0.5, light }, renderer, rotationAt);
                    }
                }
            }
        }
    }

    private animate(source: HdpsNativeMapSource, elapsedMs: number): boolean {
        let changed = false;
        for (let i = 0; i < this.lights.length; i++) {
            const { color, effect } = this.lights[i];
            const intensity = hdpsLightIntensity(effect, elapsedMs, source.noise);
            const offset = i * 8 + 4;
            for (let channel = 0; channel < 3; channel++) {
                const value = Math.fround(color[channel] * intensity);
                if (this.data[offset + channel] !== value) {
                    this.data[offset + channel] = value;
                    changed = true;
                }
            }
        }
        if (changed) this.dataRevision++;
        return this.lights.length > 0;
    }

    private place({ x, z, plane, radius, light }: PositionedLight, renderer: GridRenderer, rotationAt: DiagonalRotation): void {
        const id = this.lights.length + 1;
        if (id > MAX_POINT_LIGHTS) return;
        const localX = Math.floor(x) - this.origin[0] - light.radius;
        const localZ = Math.floor(z) - this.origin[1] - light.radius;
        const startPlane = light.flags & 16 ? 0 : plane;
        const endPlane = light.flags & 8 ? 3 : plane;
        let placed = false;
        for (let row = 0; row < light.spans.length; row++) {
            const tileZ = localZ + row;
            if (tileZ < 0 || tileZ >= POINT_LIGHT_TILE_SIZE) continue;
            const span = light.spans[row];
            const fromX = localX + (span >> 8);
            const toX = Math.min(POINT_LIGHT_TILE_SIZE, fromX + (span & 255));
            for (let tileX = Math.max(0, fromX); tileX < toX; tileX++) {
                for (let target = startPlane; target <= endPlane; target++) {
                    const offset = ((target * POINT_LIGHT_TILE_SIZE + tileZ) * POINT_LIGHT_TILE_SIZE + tileX) * 4;
                    for (let slot = offset; slot < offset + 4; slot++) {
                        if (this.tiles[slot] !== 0) continue;
                        const rotation = rotationAt(target, tileX + this.origin[0], tileZ + this.origin[1]);
                        const edgeCode = hdpsTerrainLightEdgeCode(light.spans, row, localX, tileX, rotation);
                        // Zero terminates the list. Store the zero-based index and a one-based edge code.
                        this.tiles[slot] = ((id - 1) << 3) | (edgeCode + 1);
                        placed = true;
                        break;
                    }
                }
            }
        }
        if (!placed) return;
        const interpolated = (light.flags & 32) !== 0;
        const y = renderer.sampleHeightAtExactPlane(interpolated ? x : Math.floor(x), interpolated ? z : Math.floor(z), plane);
        this.data.set([x, y - light.height / 128, z, radius * radius], (id - 1) * 8);
        this.lights.push(light);
    }
}
