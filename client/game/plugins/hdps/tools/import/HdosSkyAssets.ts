import type { CacheIndex } from "../../../../../rs/cache/CacheIndex";
import type { VisualTexture } from "../../../../../common/cache/VisualAssetBundle";
import type { VisualSkyAssets, VisualSkyMesh } from "../../../../../common/cache/VisualSky";
import { ModelData } from "../../../../../rs/model/ModelData";
import { computeTextureCoords } from "../../../../../rs/model/TextureMapper";
import { HDOS_SKY_TEXTURE_IDS, importHdosSkies } from "./HdosSkyFormats";
import { decodeHdosSkyMesh } from "./HdosSkyMesh";

const VERTEX_FLOATS = 8;

/** Convert source sky geometry once during import, preserving its native face UVs and colours. */
export function packHdosSkyMesh(id: number, bytes: Int8Array, aliasTexture: (id: number) => number): VisualSkyMesh {
    const native = bytes[0] === 1 && bytes[bytes.length - 2] !== -1;
    const decoded = native ? decodeHdosSkyMesh(bytes) : { model: ModelData.decode(bytes), faceUvs: undefined };
    const { model } = decoded;
    if (!model.verticesCount || !model.faceCount || model.verticesCount > 65535 || model.faceCount > 65535) {
        throw new Error("Invalid native sky mesh geometry");
    }
    const uvs = decoded.faceUvs ?? computeTextureCoords({ isSd: () => true }, model);
    const output = Buffer.alloc(model.faceCount * 3 * VERTEX_FLOATS * 4);
    const textureAliases = new Map<number, number>();
    for (let face = 0; face < model.faceCount; face++) {
        const texture = model.faceTextures?.[face] ?? -1;
        if (texture >= 0 && !textureAliases.has(texture)) textureAliases.set(texture, aliasTexture(HDOS_SKY_TEXTURE_IDS.get(texture) ?? texture));
        const opacity = 1 - ((model.faceAlphas?.[face] ?? 0) & 255) / 255;
        for (const [corner, vertex] of [model.indices1[face], model.indices2[face], model.indices3[face]].entries()) {
            if (vertex < 0 || vertex >= model.verticesCount) throw new Error("Invalid native sky mesh index");
            const values = [model.verticesX[vertex], model.verticesY[vertex], model.verticesZ[vertex],
                uvs?.[face * 6 + corner * 2] ?? 0, uvs?.[face * 6 + corner * 2 + 1] ?? 0,
                model.faceColors[face], textureAliases.get(texture) ?? -1, opacity];
            if (!values.every(Number.isFinite)) throw new Error("Invalid native sky mesh vertex");
            for (let component = 0; component < VERTEX_FLOATS; component++) {
                output.writeFloatLE(values[component], ((face * 3 + corner) * VERTEX_FLOATS + component) * 4);
            }
        }
    }
    return { id, vertexCount: model.faceCount * 3, vertices: output.toString("base64") };
}

export function importHdosSkyAssets(index: Pick<CacheIndex, "getFileIds" | "getFile">,
    source: { model: (id: number) => Int8Array; texture: (id: number) => VisualTexture }): {
    sky: VisualSkyAssets;
    report: { definitions: number; imported: number; skipped: number; meshes: number; textures: number; skippedMeshes: number; skippedTextures: number; examples: string[] };
} {
    const definitions = importHdosSkies(index);
    const report = { ...definitions.report, meshes: 0, textures: 0, skippedMeshes: 0, skippedTextures: 0 };
    const textures = new Map<number, VisualTexture>();
    const failedTextures = new Map<number, string>();
    const alias = (id: number) => {
        const failed = failedTextures.get(id);
        if (failed) throw new Error(failed);
        let row = textures.get(id);
        if (!row) {
            try { row = source.texture(id); textures.set(id, row); }
            catch (error) {
                const message = error instanceof Error ? error.message : String(error);
                failedTextures.set(id, message); report.skippedTextures++;
                if (report.examples.length < 5) report.examples.push(`texture${id}: ${message}`);
                throw error;
            }
        }
        return row.id;
    };
    const sky: VisualSkyAssets = { definitions: [], meshes: [], textures: [],
        nativeSettings: { overrideEnabled: false, overrideSkyId: 51 } };
    for (const row of definitions.skies) {
        let textureId = -1;
        if (row.textureId !== -1) try { textureId = alias(row.textureId); } catch { /* The dome can still draw over the regional fog. */ }
        sky.definitions.push({ ...row, textureId });
    }
    for (const id of [...new Set(sky.definitions.map(row => row.modelId))].sort((a, b) => a - b)) {
        if (id === -1) continue;
        try { sky.meshes.push(packHdosSkyMesh(id, source.model(id), alias)); }
        catch (error) {
            report.skippedMeshes++;
            if (report.examples.length < 5) report.examples.push(`mesh${id}: ${error instanceof Error ? error.message : String(error)}`);
        }
    }
    sky.textures = [...textures.values()].sort((a, b) => a.id - b.id);
    report.meshes = sky.meshes.length; report.textures = sky.textures.length;
    return { sky, report };
}
