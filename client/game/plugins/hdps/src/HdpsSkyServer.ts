import type { ModelData } from "../../../../rs/model/ModelData";
import type { TextureLoader } from "../../../../rs/texture/TextureLoader";
import { computeTextureCoords } from "../../../../rs/model/TextureMapper";
import type { VisualTexture } from "../../../../common/cache/VisualAssetBundle";
import type { VisualFileReader } from "../../../../common/cache/VisualFile";
import { HdpsSkyResources } from "./HdpsSkyResources";

function encoded(bytes: Uint8Array): string {
    let text = "";
    for (let offset = 0; offset < bytes.length; offset += 16384) text += String.fromCharCode(...bytes.subarray(offset, offset + 16384));
    return btoa(text);
}

/** Native FO7.m/FHf.h fallback: a server cam_skybox model uses the active cache model loader. */
export function createHdpsServerSky(modelId: number, model: ModelData, textures: TextureLoader,
    imported: readonly VisualTexture[] = [], readFile?: VisualFileReader): HdpsSkyResources {
    if (!model.verticesCount || !model.faceCount || model.faceCount > 65535) throw new Error("Invalid server sky geometry");
    const uvs = computeTextureCoords(textures, model);
    const data = new Uint8Array(model.faceCount * 3 * 8 * 4), view = new DataView(data.buffer);
    const textureIds = new Set<number>();
    for (let face = 0; face < model.faceCount; face++) {
        const textureId = model.faceTextures?.[face] ?? -1;
        if (textureId >= 0) textureIds.add(textureId);
        for (const [corner, vertex] of [model.indices1[face], model.indices2[face], model.indices3[face]].entries()) {
            if (vertex < 0 || vertex >= model.verticesCount) throw new Error("Invalid server sky index");
            const values = [model.verticesX[vertex], model.verticesY[vertex], model.verticesZ[vertex],
                uvs?.[face * 6 + corner * 2] ?? 0, uvs?.[face * 6 + corner * 2 + 1] ?? 0,
                model.faceColors[face], textureId, 1 - ((model.faceAlphas?.[face] ?? 0) & 255) / 255];
            if (!values.every(Number.isFinite)) throw new Error("Invalid server sky vertex");
            values.forEach((value, component) => view.setFloat32(((face * 3 + corner) * 8 + component) * 4, value, true));
        }
    }
    const images: VisualTexture[] = [];
    for (const id of textureIds) {
        const native = imported.find(row => row.id === id);
        if (native) { images.push(native); continue; }
        const size = 128, pixels = textures.getPixelsArgb(id, size, false, 1);
        const bytes = new Uint8Array(size * size * 4), target = new DataView(bytes.buffer);
        if (pixels.length !== size * size) throw new Error("Invalid server sky texture");
        for (let i = 0; i < pixels.length; i++) target.setUint32(i * 4, pixels[i] >>> 0, true);
        const material = textures.getMaterial(id), animation = textures.getAnimationUv(id);
        images.push({ id, size, pixels: encoded(bytes), averageHsl: textures.getAverageHsl(id), transparent: textures.isTransparent(id),
            material: { animU: animation[0], animV: animation[1], alphaCutOff: material.alphaCutOff,
                animSpeed: material.animSpeed, frameCount: 1 } });
    }
    return new HdpsSkyResources({ definitions: [{ id: 0, modelId, textureId: -1, decorationIds: [], dominantDecoration: -1, fillMode: "fit" }],
        meshes: [{ id: modelId, vertexCount: model.faceCount * 3, vertices: encoded(data) }], textures: images,
        nativeSettings: { overrideEnabled: true, overrideSkyId: 0 } }, readFile);
}
