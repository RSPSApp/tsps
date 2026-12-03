import type { VisualAssetBundle } from "../../../../common/cache/VisualAssetBundle";
import type { CacheLoaderFactory } from "../../../../rs/cache/loader/CacheLoaderFactory";
import { Scene } from "../../../../rs/scene/Scene";
import { SceneBuffer, ContourGroundType, type SceneFragment } from "../../../../render/buffer/SceneBuffer";
import { InteractType, NO_INTERACT_ID } from "../../../../render/InteractType";
import { HdpsUnderwaterData } from "./HdpsUnderwaterData";
import { buildHdpsUnderwaterGeometry } from "./HdpsUnderwaterGeometry";
import { hdpsWaterColumnAlpha } from "./HdpsUnderwaterShader";

const sources = new WeakMap<NonNullable<VisualAssetBundle["underwater"]>, HdpsUnderwaterData>();

export function buildHdpsUnderwaterMap(bundle: VisualAssetBundle, scene: Scene, mapX: number, mapZ: number,
    border: number, factory: CacheLoaderFactory, textureIdIndexMap: Map<number, number>): {
    bed: SceneFragment; background: SceneFragment; columns: Float32Array; columnSize: number;
} | undefined {
    if (!bundle.underwater) return;
    const waves = new Set(bundle.textures.filter(row => row.color?.effect === 4).map(row => row.id));
    const size = scene.sizeX;
    const columns = new Float32Array(size * size * 4);
    const background = new SceneBuffer(factory.getTextureLoader(), textureIdIndexMap, 256, false, false, true);
    const overlayLoader = factory.getOverlayTypeLoader();
    for (let x = 0; x < size; x++) for (let z = 0; z < scene.sizeY; z++) {
        const tile = scene.tiles[0]?.[x]?.[z]?.tileModel;
        if (!tile) continue;
        const faces = tile.faces.filter(face => face.vertices.some(vertex => waves.has(vertex.textureId)));
        if (!faces.length) continue;
        const overlayId = (scene.tileOverlays[0][x][z] & 32767) - 1;
        const overlay = overlayId >= 0 ? overlayLoader.load(overlayId) : undefined;
        const rgb = overlay?.underwaterColor ?? 0x122b3d;
        const at = (z * size + x) * 4;
        columns.set([((rgb >> 16) & 255) / 255, ((rgb >> 8) & 255) / 255, (rgb & 255) / 255,
            hdpsWaterColumnAlpha(scene.tileHeights[0][x][z], overlay?.waterOpacity ?? 16)], at);
        if (x < border || z < border || x >= border + 64 || z >= border + 64) continue;
        for (const face of faces) for (const vertex of face.vertices) {
            const index = background.vertexBuf.addVertex(vertex.x - border * 128, vertex.y, vertex.z - border * 128,
                0, 255, 0, 0, -1, true, 0, false, (1 << 25) | (128 << 16));
            background.indices.push(index);
        }
    }
    if (!background.indices.length) return;
    background.drawCommandsAlpha.push({ offset: 0, elements: background.indices.length, instances: [{ sceneX: 0, sceneZ: 0,
        heightOffset: 0, level: 0, contourGround: ContourGroundType.NONE, priority: 0, interactType: InteractType.NONE, interactId: NO_INTERACT_ID }] });
    let data = sources.get(bundle.underwater);
    if (!data) { data = new HdpsUnderwaterData(bundle.underwater); sources.set(bundle.underwater, data); }
    const surfaceHeight = (x: number, z: number) => {
        const localX = Math.max(0, Math.min(size - 1, x - mapX * 64 + border));
        const localZ = Math.max(0, Math.min(scene.sizeY - 1, z - mapZ * 64 + border));
        return scene.tileHeights[0][localX][localZ];
    };
    const built = buildHdpsUnderwaterGeometry({ data, mapX, mapZ, surfaceHeight, factory, textureIdIndexMap });
    const view = new DataView(built.fragment.vertexBytes.buffer, built.fragment.vertexBytes.byteOffset, built.fragment.vertexBytes.byteLength);
    for (let vertex = 0; vertex < built.fragment.vertexCount; vertex++) {
        const at = vertex * built.fragment.vertexStride + 12;
        view.setUint32(at, view.getUint32(at, true) | (1 << 24), true);
    }
    return { bed: built.fragment, background: background.toFragment(), columns, columnSize: size };
}
