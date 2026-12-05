import type { VisualEnvironment } from "../../../../common/cache/VisualEnvironment";
import type { VisualTexture } from "../../../../common/cache/VisualAssetBundle";
import type { VisualSky, VisualSkyAssets, VisualSkyMesh } from "../../../../common/cache/VisualSky";
import { visualBytes, type VisualBytes, type VisualFileReader } from "../../../../common/cache/VisualFile";

export const HDPS_SKY_VERTEX_FLOATS = 8;
export const HDPS_SKY_VERTEX_BYTES = HDPS_SKY_VERTEX_FLOATS * 4;

function bytes(encoded: VisualBytes, expected: number, read?: VisualFileReader): Uint8Array {
    const raw = visualBytes(encoded, read);
    if (raw.length !== expected) throw new Error("Invalid HDPS sky resource size");
    return new Uint8Array(raw);
}

export interface HdpsSkyOptions {
    enabled?: boolean;
    override?: boolean;
    overrideId?: number;
    /** Native cR.p permits a chosen sky even when a region requests black fog. */
    forceInDark?: boolean;
}

export interface HdpsSkySelection {
    definition: VisualSky;
    mesh?: VisualSkyMesh;
    background?: VisualTexture;
    descriptor?: VisualEnvironment["skybox"];
}

/** CPU resource owner for either backend's separate sky pass. It allocates no world geometry. */
export class HdpsSkyResources {
    private readonly definitions: Map<number, VisualSky>;
    private readonly meshes: Map<number, VisualSkyMesh>;
    private readonly textures: Map<number, VisualTexture>;
    private readonly vertices = new WeakMap<VisualSkyMesh, Float32Array>();
    private readonly pixels = new WeakMap<VisualTexture, Uint8Array>();

    constructor(readonly source: VisualSkyAssets, private readonly readFile?: VisualFileReader) {
        this.definitions = new Map(source.definitions.map(row => [row.id, row]));
        this.meshes = new Map(source.meshes.map(row => [row.id, row]));
        this.textures = new Map(source.textures.map(row => [row.id, row]));
    }

    /** FHf/FTh selection: source regional sky, or the explicitly enabled native global override. */
    select(environment: VisualEnvironment, options: HdpsSkyOptions = {}): HdpsSkySelection | undefined {
        // FTh checks FHf.o before evaluating the global sky override.
        if (options.enabled === false || environment.skybox?.id === -1 || environment.fogColor === 0 && !options.forceInDark) return undefined;
        const override = options.override ?? this.source.nativeSettings.overrideEnabled;
        const id = override ? options.overrideId ?? this.source.nativeSettings.overrideSkyId : environment.skybox?.id;
        if (id === undefined || id < 0) return undefined;
        const definition = this.definitions.get(id);
        if (!definition) return undefined;
        const mesh = this.meshes.get(definition.modelId), background = this.textures.get(definition.textureId);
        if (!mesh && !background) return undefined;
        return { definition, mesh, background, descriptor: override ? undefined : environment.skybox };
    }

    texture(id: number): VisualTexture | undefined { return this.textures.get(id); }

    meshVertices(mesh: VisualSkyMesh): Float32Array {
        const cached = this.vertices.get(mesh);
        if (cached) return cached;
        if (!Number.isInteger(mesh.vertexCount) || mesh.vertexCount < 3 || mesh.vertexCount % 3 || mesh.vertexCount > 65535 * 3) {
            throw new Error("Invalid HDPS sky vertex count");
        }
        const data = bytes(mesh.vertices, mesh.vertexCount * HDPS_SKY_VERTEX_BYTES);
        const view = new DataView(data.buffer, data.byteOffset, data.byteLength);
        const result = new Float32Array(mesh.vertexCount * HDPS_SKY_VERTEX_FLOATS);
        for (let i = 0; i < result.length; i++) {
            result[i] = view.getFloat32(i * 4, true);
            if (!Number.isFinite(result[i])) throw new Error("Invalid HDPS sky vertex value");
        }
        this.vertices.set(mesh, result);
        return result;
    }

    /** Convert the pack's little-endian ARGB pixels to the RGBA bytes expected by GPU uploads. */
    texturePixels(texture: VisualTexture): Uint8Array {
        const cached = this.pixels.get(texture);
        if (cached) return cached;
        if (!Number.isInteger(texture.size) || texture.size < 1 || texture.size > 2048) throw new Error("Invalid HDPS sky texture dimensions");
        const data = bytes(texture.pixels, texture.size ** 2 * 4, this.readFile);
        for (let offset = 0; offset < data.length; offset += 4) {
            if (typeof texture.pixels !== "string" && texture.pixels.byteOrder === "big") {
                const alpha = data[offset];
                data[offset] = data[offset + 1]; data[offset + 1] = data[offset + 2];
                data[offset + 2] = data[offset + 3]; data[offset + 3] = alpha;
            } else {
                const blue = data[offset]; data[offset] = data[offset + 2]; data[offset + 2] = blue;
            }
        }
        this.pixels.set(texture, data);
        return data;
    }
}
