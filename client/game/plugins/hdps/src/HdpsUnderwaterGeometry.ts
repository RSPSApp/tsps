import type { VisualFloor } from "../../../../common/cache/VisualAssetBundle";
import type { CacheLoaderFactory } from "../../../../rs/cache/loader/CacheLoaderFactory";
import type { CacheInfo } from "../../../../rs/cache/CacheInfo";
import { UnderlayFloorType } from "../../../../rs/config/floortype/UnderlayFloorType";
import { OverlayFloorType } from "../../../../rs/config/floortype/OverlayFloorType";
import { LocType } from "../../../../rs/config/loctype/LocType";
import { LocModelLoader } from "../../../../rs/config/loctype/LocModelLoader";
import { ModelData } from "../../../../rs/model/ModelData";
import { packNativeNormal } from "../../../../rs/model/NativeModelLighting";
import { SceneTileModel } from "../../../../rs/scene/SceneTileModel";
import { packHsl } from "../../../../rs/util/ColorUtil";
import { SceneBuffer, ContourGroundType, getModelFaces, isModelFaceTransparent,
    type DrawCommand, type SceneFragment } from "../../../../render/buffer/SceneBuffer";
import { InteractType, NO_INTERACT_ID } from "../../../../render/InteractType";
import { HdpsUnderwaterData } from "./HdpsUnderwaterData";

const NATIVE: CacheInfo = { name: "HDPS underwater", game: "runescape", revision: 530,
    environment: "local", timestamp: "", size: 0 };

export interface HdpsUnderwaterGeometryInput {
    data: HdpsUnderwaterData;
    mapX: number;
    mapZ: number;
    /** Current surface plane0, in native model units with positive Y downward. Include neighbour corners. */
    surfaceHeight(x: number, z: number): number;
    factory: CacheLoaderFactory;
    textureIdIndexMap: Map<number, number>;
    scenery?: boolean;
}

function floorType(row: VisualFloor, overlay: false): UnderlayFloorType;
function floorType(row: VisualFloor, overlay: true): OverlayFloorType;
function floorType(row: VisualFloor, overlay: boolean): UnderlayFloorType | OverlayFloorType {
    const type = overlay ? new OverlayFloorType(row.id, NATIVE) : new UnderlayFloorType(row.id, NATIVE);
    if (type instanceof UnderlayFloorType) type.rgbColor = row.rgb;
    else { type.primaryRgb = row.rgb; type.secondaryRgb = row.secondaryRgb ?? -1; }
    type.textureId = row.textureId; type.textureSize = row.textureSize;
    type.post();
    return type;
}

/** Build a source um/ul scene as a separate visual fragment. No collision, picking or server ids are written. */
export function buildHdpsUnderwaterGeometry(input: HdpsUnderwaterGeometryInput): {
    fragment: SceneFragment; terrainFaces: number; scenery: number; missingModels: number;
} {
    const { data, mapX, mapZ, factory, textureIdIndexMap } = input;
    const originX = mapX * 64, originZ = mapZ * 64;
    const textureLoader = factory.getTextureLoader();
    const scene = new SceneBuffer(textureLoader, textureIdIndexMap, 4096, false, false, true);
    const underlays = new Map([...data.underlays].map(([id, row]) => [id, floorType(row, false)]));
    const overlays = new Map([...data.overlays].map(([id, row]) => [id, floorType(row, true)]));
    const heights = (x: number, z: number) => data.heightAt(x, z, input.surfaceHeight);
    const blended = new Map<string, number>();
    const blend = (x: number, z: number): number => {
        const key = `${x}:${z}`;
        const cached = blended.get(key);
        if (cached !== undefined) return cached;
        if (!underlays.has(data.tileAt(x, z)?.underlayId ?? -1)) return -1;
        let hue = 0, saturation = 0, lightness = 0, multiplier = 0, count = 0;
        // Native RuneTek's radius5 rolling window includes offsets -4..5 after removing the west edge.
        for (let dx = -4; dx <= 5; dx++) for (let dz = -4; dz <= 5; dz++) {
            const type = underlays.get(data.tileAt(x + dx, z + dz)?.underlayId ?? -1);
            if (!type) continue;
            hue += type.getHueBlend(); saturation += type.saturation; lightness += type.lightness;
            multiplier += type.getHueMultiplier(); count++;
        }
        const hsl = multiplier && count ? packHsl((hue * 256 / multiplier) | 0, (saturation / count) | 0, (lightness / count) | 0) : -1;
        blended.set(key, hsl);
        return hsl;
    };
    let terrainFaces = 0;
    for (let x = 0; x < 64; x++) for (let z = 0; z < 64; z++) {
        const tile = data.tileAt(originX + x, originZ + z);
        if (!tile) continue;
        const underlay = underlays.get(tile.underlayId), overlay = overlays.get(tile.overlayId);
        if (!underlay && !overlay) continue;
        const worldX = originX + x, worldZ = originZ + z;
        const underlayHsl = blend(worldX, worldZ);
        const corners = [[worldX, worldZ], [worldX + 1, worldZ], [worldX + 1, worldZ + 1], [worldX, worldZ + 1]];
        const colors = corners.map(([x, z]) => { const hsl = blend(x, z); return hsl < 0 ? underlayHsl : hsl; });
        const h = corners.map(([x, z]) => heights(x, z));
        const overlayHsl = !overlay ? -1 : overlay.primaryRgb === 0xff00ff ? -2 : packHsl(overlay.hue, overlay.saturation, overlay.lightness);
        const model = new SceneTileModel(overlay ? tile.shape + 1 : 0, tile.rotation, overlay?.textureId ?? -1,
            x, z, h[0], h[1], h[2], h[3], 128, 128, 128, 128,
            colors[0], colors[1], colors[2], colors[3], overlayHsl, overlayHsl, underlay?.rgbColor ?? 0, overlay?.primaryRgb ?? 0);
        model.applySurfaceTextures(underlay && underlay.textureId >= 0 ? { id: underlay.textureId, size: underlay.textureSize } : undefined,
            overlay && overlay.textureId >= 0 ? { id: overlay.textureId, size: overlay.textureSize } : undefined);
        for (const face of model.faces) for (const vertex of face.vertices) {
            const type = face.isOverlay ? overlay : underlay;
            if (type && type.textureId >= 0) {
                vertex.u = (vertex.x + originX * 128) / type.textureSize - Math.floor(worldX * 128 / type.textureSize);
                vertex.v = (vertex.z + originZ * 128) / type.textureSize - Math.floor(worldZ * 128 / type.textureSize);
            }
            const worldVx = originX + vertex.x / 128, worldVz = originZ + vertex.z / 128;
            const dx = heights(worldVx - 1, worldVz) - heights(worldVx + 1, worldVz);
            const dz = heights(worldVx, worldVz - 1) - heights(worldVx, worldVz + 1);
            const length = Math.hypot(dx, 256, dz);
            const index = scene.vertexBuf.addVertex(vertex.x, vertex.y, vertex.z, vertex.hsl, 255, vertex.u, vertex.v,
                textureIdIndexMap.get(vertex.textureId) ?? -1, true, 0, false,
                (vertex.hsl & 65535) | (128 << 16), undefined, 0, false, false, false, 0,
                packNativeNormal(dx / length, -256 / length, dz / length));
            scene.indices.push(index);
            if (vertex.textureId >= 0) scene.usedTextureIds.add(vertex.textureId);
        }
        terrainFaces += model.faces.length;
    }
    let scenery = 0, missingModels = 0;
    const alpha: Array<{ model: import("../../../../rs/model/Model").Model; faces: ReturnType<typeof getModelFaces>; offset: [number, number, number] }> = [];
    if (input.scenery !== false) {
        const types = new Map<number, LocType>();
        for (const row of data.objects.values()) {
            const type = Object.assign(new LocType(row.id, NATIVE), row);
            type.sizeX = row.width; type.sizeY = row.length;
            type.seqId = -1; // Native sequences remain separate references; this fragment is the static source pose.
            types.set(row.id, type);
        }
        const loader = new LocModelLoader({ load: id => types.get(id)!, getCount: () => types.size, clearCache() {} },
            factory.getModelLoader(), textureLoader, factory.getSeqTypeLoader(), factory.getSeqFrameLoader(), factory.getSkeletalSeqLoader());
        const border = 16, side = 64 + border * 2 + 1;
        const bed = Array.from({ length: side }, (_, x) => Int32Array.from({ length: side }, (_, z) => heights(originX + x - border, originZ + z - border)));
        const surface = Array.from({ length: side }, (_, x) => Int32Array.from({ length: side }, (_, z) => input.surfaceHeight(originX + x - border, originZ + z - border)));
        for (const [id, x, z, shape, rotation] of data.regions.get((mapX << 8) | mapZ)?.locs ?? []) {
            const type = types.get(id);
            if (!type) continue;
            const width = rotation & 1 ? type.sizeY : type.sizeX, length = rotation & 1 ? type.sizeX : type.sizeY;
            const cx = (x + width / 2) * 128, cz = (z + length / 2) * 128;
            const height = (heights(originX + x + (width >> 1), originZ + z + (length >> 1)) +
                heights(originX + x + ((width + 1) >> 1), originZ + z + (length >> 1)) +
                heights(originX + x + (width >> 1), originZ + z + ((length + 1) >> 1)) +
                heights(originX + x + ((width + 1) >> 1), originZ + z + ((length + 1) >> 1))) / 4;
            // The map's diagonal placement uses the normal model with the extra 45-degree
            // rotation. Corner walls consist of two differently rotated copies of shape2.
            const parts = shape === 11 ? [[10, rotation + 4]]
                : shape === 2 ? [[2, rotation + 4], [2, (rotation + 1) & 3]] : [[shape, rotation]];
            let placed = false;
            for (const [modelShape, modelRotation] of parts) {
                let model = loader.getModel(type, modelShape, modelRotation, { type: type.contourGroundType, param: type.contourGroundParam,
                    heightMap: bed, heightMapAbove: surface, entityX: cx + border * 128, entityY: height, entityZ: cz + border * 128 });
                if (!model) { missingModels++; continue; }
                if (model instanceof ModelData) model = model.light(textureLoader, type.ambient + 64, type.contrast + 768, -50, -10, -50, "world");
                const faces = getModelFaces(model), opaque = faces.filter(face => !isModelFaceTransparent(textureLoader, face));
                const transparent = faces.filter(face => isModelFaceTransparent(textureLoader, face));
                const offset: [number, number, number] = [cx, height, cz];
                scene.addModel(model, opaque, offset);
                if (transparent.length) alpha.push({ model, faces: transparent, offset });
                placed = true;
            }
            if (placed) scenery++;
        }
        loader.clearCache();
    }
    const command = (offset: number, elements: number): DrawCommand => ({ offset, elements, instances: [{ sceneX: 0, sceneZ: 0,
        heightOffset: 0, level: 0, contourGround: ContourGroundType.NONE, priority: 0, interactType: InteractType.NONE, interactId: NO_INTERACT_ID }] });
    if (scene.indices.length) scene.drawCommands.push(command(0, scene.indices.length));
    const opaqueEnd = scene.indices.length;
    for (const item of alpha) scene.addModel(item.model, item.faces, item.offset);
    if (scene.indices.length > opaqueEnd) scene.drawCommandsAlpha.push(command(opaqueEnd * 4, scene.indices.length - opaqueEnd));
    return { fragment: scene.toFragment(), terrainFaces, scenery, missingModels };
}
