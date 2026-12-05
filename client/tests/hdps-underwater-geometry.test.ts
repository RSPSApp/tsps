import assert from "node:assert/strict";
import { test } from "node:test";
import { HdpsUnderwaterData } from "../game/plugins/hdps/src/HdpsUnderwaterData";
import { buildHdpsUnderwaterGeometry } from "../game/plugins/hdps/src/HdpsUnderwaterGeometry";
import { hdpsWaterColumnAlpha, hdpsDecodeWaterColumn } from "../game/plugins/hdps/src/HdpsUnderwaterShader";
import { UNDERWATER_REGION_BYTES, type VisualUnderwater } from "../common/cache/VisualUnderwater";
import { decodeHdosUnderwaterObject } from "../game/plugins/hdps/tools/import/HdosObjectFormats";
import { createModelInfoTextureData } from "../render/buffer/SceneBuffer";
import { NO_INTERACT_ID } from "../render/InteractType";
import { ModelData } from "../rs/model/ModelData";
import { VISUAL_MODEL_NAMESPACE } from "../common/cache/VisualObject";
import { buildHdpsUnderwaterMap } from "../game/plugins/hdps/src/HdpsUnderwaterMap";
import { Scene } from "../rs/scene/Scene";
import { SceneTile } from "../rs/scene/SceneTile";
import { SceneTileModel } from "../rs/scene/SceneTileModel";

function source(): VisualUnderwater {
    const tiles = Buffer.alloc(UNDERWATER_REGION_BYTES);
    tiles.set([1, 1, 0, 0], 0);
    tiles[64 * 4] = 2; tiles[65 * 4] = 3; tiles[4] = 4;
    return { regions: [{ regionId: 12850, tiles: tiles.toString("base64"), locs: [] }],
        underlays: [{ id: 0, rgb: 0x553311, textureId: -1, textureSize: 128 }], overlays: [], objects: [] };
}

test("underwater sampling preserves positive depth, region seams and a bounded decoded cache", () => {
    const data = source();
    const next = Buffer.alloc(UNDERWATER_REGION_BYTES); next[0] = 20;
    data.regions.push({ regionId: (51 << 8) | 50, tiles: next.toString("base64"), locs: [] });
    const reader = new HdpsUnderwaterData(data, 1);
    assert.equal(reader.heightAt(3200, 3200, () => -240), -232);
    assert.equal(reader.heightAt(3200.5, 3200, () => -240), -228);
    assert.equal(reader.heightAt(3264, 3200, () => -240), -80);
    assert.equal(reader.decodedBytes, UNDERWATER_REGION_BYTES);
    reader.clearDecoded(); assert.equal(reader.decodedBytes, 0);
    assert.deepEqual(hdpsDecodeWaterColumn(hdpsWaterColumnAlpha(-240, 16)), { surfaceHeight: 240, density: 128 });
});

test("native riverbeds become noninteractive fragments with real bed heights and scaled normals", () => {
    const result = buildHdpsUnderwaterGeometry({ data: new HdpsUnderwaterData(source()), mapX: 50, mapZ: 50,
        surfaceHeight: () => -240, factory: { getTextureLoader: () => ({}) } as any,
        textureIdIndexMap: new Map(), scenery: false });
    assert.equal(result.terrainFaces, 2);
    const { fragment } = result;
    assert.equal(fragment.indices.length, 6);
    const view = new DataView(fragment.vertexBytes.buffer, fragment.vertexBytes.byteOffset, fragment.vertexBytes.byteLength);
    const heights = new Set<number>();
    for (let i = 0; i < fragment.vertexCount; i++) {
        heights.add(16384 - (view.getUint32(i * 20 + 4, true) & 32767));
        assert.equal(view.getUint32(i * 20 + 12, true) >>> 16, 128);
        assert.notEqual(view.getUint32(i * 20 + 16, true), 0);
    }
    assert.deepEqual([...heights].sort((a, b) => a - b), [-232, -224, -216, -208]);
    assert.equal(fragment.commands[0][0].instances[0].interactType, 0);
});

test("native underwater scenery resolves its own model namespace and footprint centering", () => {
    const data = source();
    data.regions[0].locs = [[2, 4, 5, 10, 1]];
    data.objects.push(decodeHdosUnderwaterObject(2, Int8Array.from([1, 1, 0, 7, 10, 14, 2, 15, 3, 0]),
        { aliasModel: id => VISUAL_MODEL_NAMESPACE + id, aliasTexture: id => id + 10000 }));
    const model = new ModelData();
    model.verticesCount = model.usedVertexCount = 3; model.faceCount = 1;
    model.verticesX = Int32Array.from([0, 32, 0]); model.verticesY = Int32Array.from([0, 0, -32]); model.verticesZ = Int32Array.from([0, 0, 0]);
    model.indices1 = Int32Array.of(0); model.indices2 = Int32Array.of(1); model.indices3 = Int32Array.of(2);
    model.faceColors = Uint16Array.of(0x3456);
    const result = buildHdpsUnderwaterGeometry({ data: new HdpsUnderwaterData(data), mapX: 50, mapZ: 50,
        surfaceHeight: () => -240, textureIdIndexMap: new Map(), factory: {
            getTextureLoader: () => ({}), getModelLoader: () => ({ getModel(id: number) { assert.equal(id, VISUAL_MODEL_NAMESPACE + 7); return model; } }),
            getSeqTypeLoader: () => ({}), getSeqFrameLoader: () => ({}), getSkeletalSeqLoader: () => undefined,
        } as any });
    assert.equal(result.scenery, 1); assert.equal(result.missingModels, 0);
    const view = new DataView(result.fragment.vertexBytes.buffer);
    const positions = Array.from({ length: result.fragment.vertexCount }, (_, i) => [
        (view.getUint32(i * 20, true) >>> 17) - 16384,
        (view.getUint32(i * 20 + 8, true) >>> 17) - 16384,
    ]);
    assert.ok(positions.some(([x, z]) => x === (4 + 1.5) * 128 && z === (5 + 1) * 128));
});

test("worker water maps select native water faces and keep columns and pass markers separate", () => {
    const scene = new Scene(4, 76, 76), border = 6;
    for (const plane of scene.tileHeights) for (const column of plane) column.fill(-240);
    const tile = new SceneTile(0, border, border);
    tile.tileModel = new SceneTileModel(0, 0, -1, border, border, -240, -240, -240, -240,
        128, 128, 128, 128, 0x3456, 0x3456, 0x3456, 0x3456, 0x3456, 0x3456, 0, 0);
    tile.tileModel.applySurfaceTextures({ id: 9, size: 128 });
    scene.tiles[0][border][border] = tile;
    scene.tileOverlays[0][border][border] = 1;
    const factory = { getTextureLoader: () => ({}),
        getOverlayTypeLoader: () => ({ load: () => ({ underwaterColor: 0x225577, waterOpacity: 24 }) }),
        getModelLoader: () => ({}), getSeqTypeLoader: () => ({}), getSeqFrameLoader: () => ({}),
        getSkeletalSeqLoader: () => undefined } as any;
    const bundle = { underwater: source(), textures: [{ id: 9, color: { effect: 4 } }] } as any;
    const result = buildHdpsUnderwaterMap(bundle, scene, 50, 50, border, factory, new Map([[9, 1]]))!;
    assert.ok(result);
    assert.equal(result.background.indices.length, 6);
    assert.equal(result.columnSize, 76);
    const at = (border * 76 + border) * 4;
    assert.deepEqual(hdpsDecodeWaterColumn(result.columns[at + 3]), { surfaceHeight: 240, density: 192 });
    assert.ok(Math.abs(result.columns[at] - 0x22 / 255) < 1e-7);
    assert.equal(result.columns[at - 1], 0, "land has no water column");
    for (const [fragment, marker, list] of [[result.bed, 1 << 24, 0], [result.background, 1 << 25, 1]] as const) {
        const modelInfo = createModelInfoTextureData(fragment.commands[list]);
        const instance = modelInfo[0] * 4;
        assert.equal(modelInfo[instance + 2], 0, "world geometry must draw at its baked height and plane");
        assert.equal(modelInfo[instance + 3], NO_INTERACT_ID);
        const view = new DataView(fragment.vertexBytes.buffer, fragment.vertexBytes.byteOffset, fragment.vertexBytes.byteLength);
        for (let i = 0; i < fragment.vertexCount; i++) assert.equal(view.getUint32(i * 20 + 12, true) & (3 << 24), marker);
    }
    assert.equal(result.background.commands[1][0].instances[0].interactType, 0);
    assert.equal(buildHdpsUnderwaterMap({ ...bundle, textures: [] }, scene, 50, 50, border, factory, new Map()), undefined);
});

test("underwater diagonal scenery and corner walls follow native placement semantics", () => {
    const data = source();
    data.regions[0].locs = [[2, 4, 5, 11, 0], [3, 8, 8, 2, 0]];
    const alias = { aliasModel: (id: number) => VISUAL_MODEL_NAMESPACE + id, aliasTexture: (id: number) => id + 10000 };
    data.objects.push(decodeHdosUnderwaterObject(2, Int8Array.from([5, 1, 0, 7, 0]), alias));
    data.objects.push(decodeHdosUnderwaterObject(3, Int8Array.from([1, 1, 0, 8, 2, 0]), alias));
    const model = new ModelData();
    model.verticesCount = model.usedVertexCount = 3; model.faceCount = 1;
    model.verticesX = Int32Array.from([0, 32, 0]); model.verticesY = Int32Array.from([0, 0, -32]); model.verticesZ = Int32Array.from([0, 0, 0]);
    model.indices1 = Int32Array.of(0); model.indices2 = Int32Array.of(1); model.indices3 = Int32Array.of(2);
    model.faceColors = Uint16Array.of(0x3456);
    const result = buildHdpsUnderwaterGeometry({ data: new HdpsUnderwaterData(data), mapX: 50, mapZ: 50,
        surfaceHeight: () => -240, textureIdIndexMap: new Map(), factory: {
            getTextureLoader: () => ({}), getModelLoader: () => ({ getModel: () => ModelData.copyFrom(model, true, false, true, false) }),
            getSeqTypeLoader: () => ({}), getSeqFrameLoader: () => ({}), getSkeletalSeqLoader: () => undefined,
        } as any });
    assert.equal(result.scenery, 2); assert.equal(result.missingModels, 0);
    assert.equal(result.fragment.indices.length, 15, "two terrain triangles, diagonal model and both wall halves");
    const view = new DataView(result.fragment.vertexBytes.buffer);
    const positions = Array.from({ length: result.fragment.vertexCount }, (_, i) => [
        (view.getUint32(i * 20, true) >>> 17) - 16384,
        (view.getUint32(i * 20 + 8, true) >>> 17) - 16384,
    ]);
    assert.ok(positions.some(([x, z]) => x === 598 && z === 681), "diagonal placement rotates the normal model by45 degrees");
});
