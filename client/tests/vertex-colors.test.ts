import assert from "node:assert/strict";
import { test } from "node:test";
import { VertexBuffer } from "../render/buffer/VertexBuffer";
import { SceneBuffer } from "../render/buffer/SceneBuffer";
import { Model } from "../rs/model/Model";
import { getModelHash, getModelSignature, ModelHashBuffer } from "../render/buffer/ModelHashBuffer";
import { SceneTileModel } from "../rs/scene/SceneTileModel";
import { Scene } from "../rs/scene/Scene";
import { SceneBuilder } from "../rs/scene/SceneBuilder";
import { OverlayFloorType } from "../rs/config/floortype/OverlayFloorType";
import { UnderlayFloorType } from "../rs/config/floortype/UnderlayFloorType";
import { visualFloorLoader } from "../rs/cache/loader/VisualFloorLoader";

test("native floor surfaces retain separate scales, geometry and full vertex tint", () => {
    const tile = new SceneTileModel(2, 0, -1, 42, 55, 0, 0, 0, 0, 96, 96, 96, 96,
        0x19c0, 0x19c0, 0x19c0, 0x19c0, 0x2540, 0x2540, 0, 0);
    const original = tile.faces.flatMap(face => face.vertices.map(({x, y, z}) => [x, y, z]));
    tile.applySurfaceTextures({ id: 10000, size: 256 }, { id: 10001, size: 128 });
    assert.deepEqual(tile.faces.flatMap(face => face.vertices.map(({x, y, z}) => [x, y, z])), original);
    for (const face of tile.faces) for (const vertex of face.vertices) {
        assert.equal(vertex.textureId, face.isOverlay ? 10001 : 10000);
        const size = face.isOverlay ? 128 : 256;
        assert.equal(vertex.u, vertex.x / size - Math.floor(42 * 128 / size));
        assert.equal(vertex.v, vertex.z / size - Math.floor(55 * 128 / size));
        assert.ok(vertex.u >= 0 && vertex.u <= 2 && vertex.v >= 0 && vertex.v <= 2,
            "tiles anywhere in the map square must fit the packed UV range");
    }
    const scene = new SceneBuffer({} as any, new Map([[10000, 1], [10001, 2]]), 6, false, false, true);
    scene.addTerrainTile({ tileModel: tile } as any, 0, 0);
    tile.faces.flatMap(face => face.vertices).forEach((vertex, index) => {
        assert.equal(scene.vertexBuf.view.getUint32(scene.indices.get(index) * scene.vertexBuf.stride + 12, true), vertex.hsl,
            "native terrain textures cannot lose their tint and turn black");
    });
});

test("native textured paving preserves its authored HSL and corner shadows beside vanilla light", () => {
    const cache = { name: "fixture", game: "oldschool", revision: 242, environment: "local", timestamp: "", size: 0 };
    const overlay = new OverlayFloorType(170, cache);
    overlay.textureId = 7;
    const stock = { getCount: () => 171, load: () => overlay, clearCache() {} };
    const visual = visualFloorLoader(stock, [{ id: 170, textureId: 10505, textureSize: 128, rgb: 0x787060, textureBrightness: 81 }]);
    const build = (overlays: typeof stock, textureId: number) => {
        const scene = new Scene(1, 6, 6);
        scene.tileOverlays[0][2][2] = 171;
        scene.tileLightOcclusions[0][2][2] = 24;
        const builder = new SceneBuilder(cache, {} as any, {} as any, overlays as any,
            {} as any, { textureLoader: { isSd: () => true, getAverageHsl: () => 7248 } } as any, new Map());
        builder.addTileModels(scene, false);
        const buffer = new SceneBuffer({} as any, new Map([[textureId, 1]]), 6, false, false, true);
        buffer.addTerrainTile(scene.tiles[0][2][2]!, 0, 0);
        return buffer;
    };
    const native = build(visual, 10505);
    const vanilla = build(stock, 7);
    const expectedLights = new Map([["2,2", 62], ["2,3", 68], ["3,2", 68], ["3,3", 74]]);
    assert.equal(native.indices.length, vanilla.indices.length);
    for (let corner = 0; corner < native.indices.length; corner++) {
        const at = native.indices.get(corner) * native.vertexBuf.stride;
        const stockAt = vanilla.indices.get(corner) * vanilla.vertexBuf.stride;
        assert.deepEqual(native.vertexBuf.bytes.subarray(at, at + 12), vanilla.vertexBuf.bytes.subarray(stockAt, stockAt + 12));
        const bytes = native.vertexBuf.view;
        const x = ((bytes.getUint32(at, true) >>> 17) - 16384) / 128;
        const z = ((bytes.getUint32(at + 8, true) >>> 17) - 16384) / 128;
        const light = expectedLights.get(`${x},${z}`)!;
        const nativeColor = bytes.getUint32(at + 12, true);
        // Native dF overlay 170 packs 0x787060 as HSL 0x1c36 before applying its corner light.
        assert.equal(nativeColor, (1 << 26) | (light << 16) | 0x1c00 | ((54 * light) >> 7));
        assert.equal(vanilla.vertexBuf.view.getUint32(stockAt + 12, true) & 0xffff_ff80, 0);
    }
});

test("translated underlay textures carry the native palette independently of an ordinary overlay", () => {
    const cache = { name: "fixture", game: "oldschool", revision: 242, environment: "local", timestamp: "", size: 0 };
    const underlay = new UnderlayFloorType(0, cache);
    underlay.rgbColor = 0x808080;
    underlay.post();
    const base = { getCount: () => 1, load: () => underlay, clearCache() {} };
    const underlays = visualFloorLoader(base, [{ id: 0, textureId: 10000, textureSize: 128, rgb: 0xa0a0a0 }]);
    const overlay = new OverlayFloorType(0, cache);
    overlay.textureId = 7;
    const overlays = { getCount: () => 1, load: () => overlay, clearCache() {} };

    const scene = new Scene(1, 6, 6);
    scene.tileUnderlays[0][2][2] = 1;
    scene.tileOverlays[0][2][2] = 1;
    scene.tileShapes[0][2][2] = 1;
    scene.tileLightOcclusions[0][2][2] = 24;
    const builder = new SceneBuilder(cache, {} as any, underlays, overlays,
        {} as any, { textureLoader: { isSd: () => true, getAverageHsl: () => 7248 } } as any, new Map());
    builder.addTileModels(scene, false);

    const tile = scene.tiles[0][2][2]!;
    const buffer = new SceneBuffer({} as any, new Map([[10000, 1], [7, 2]]), 6, false, false, true);
    buffer.addTerrainTile(tile, 0, 0);
    const cornerLights = new Map([["256,256", 62], ["256,384", 68], ["384,256", 68], ["384,384", 74]]);
    let index = 0;
    for (const face of tile.tileModel!.faces) for (const vertex of face.vertices) {
        const at = buffer.indices.get(index++) * buffer.vertexBuf.stride;
        const light = cornerLights.get(`${vertex.x},${vertex.z}`)!;
        const color = buffer.vertexBuf.view.getUint32(at + 12, true);
        assert.equal(vertex.textureId, face.isOverlay ? 7 : 10000);
        // The translated underlay is grayscale with packed base luminance 80.
        assert.equal(color, face.isOverlay ? vertex.hsl : (1 << 26) | (light << 16) | ((80 * light) >> 7));
    }
});

test("static vertices preserve full textured face HSL without changing vanilla packed words", () => {
    const model = new Model();
    model.verticesCount = 3;
    model.faceCount = 2;
    model.verticesX = new Int32Array([0, 128, 0]);
    model.verticesY = new Int32Array([0, 0, -128]);
    model.verticesZ = new Int32Array([0, 0, 0]);
    model.indices1 = new Int32Array([0, 0]);
    model.indices2 = new Int32Array([1, 1]);
    model.indices3 = new Int32Array([2, 2]);
    model.faceColors = new Uint16Array([0x19c0, 0x65c0]);
    model.faceColors1 = model.faceColors2 = new Int32Array([64, 64]);
    model.faceColors3 = new Int32Array([-1, -1]);
    model.faceTextures = new Int16Array([1, 1]);
    model.uvs = new Float32Array([0, 0, 1, 0, 0, 1, 0, 0, 1, 0, 0, 1]);
    const scene = new SceneBuffer({} as any, new Map([[1, 1]]), 6, false, false, true);
    scene.addModel(model, [{ index: 0, alpha: 255, priority: 0, textureId: 1 },
        { index: 1, alpha: 255, priority: 0, textureId: 1 }]);

    assert.equal(scene.vertexBuf.stride, 20);
    assert.equal(scene.vertexCount(), 6, "different face tints must not merge otherwise identical textured vertices");
    for (let corner = 0; corner < 3; corner++) {
        const first = scene.indices.get(corner) * scene.vertexBuf.stride;
        const second = scene.indices.get(corner + 3) * scene.vertexBuf.stride;
        assert.deepEqual(scene.vertexBuf.bytes.subarray(first, first + 12),
            scene.vertexBuf.bytes.subarray(second, second + 12), "vanilla packed position, UV and brightness remain identical");
        assert.equal(scene.vertexBuf.view.getUint32(first + 12, true), 0x19c0);
        assert.equal(scene.vertexBuf.view.getUint32(second + 12, true), 0x65c0);
    }

    const legacy = new VertexBuffer(1, 12);
    legacy.addVertex(0, 0, 0, 64, 255, 0, 0, 1);
    assert.deepEqual(scene.vertexBuf.bytes.subarray(0, 12), legacy.byteArray(),
        "adding the colour carrier must preserve the original three packed words");
    const reused = scene.vertexCount();
    scene.addModel(model, [{ index: 0, alpha: 255, priority: 0, textureId: 1 }]);
    assert.equal(scene.vertexCount(), reused, "matching full colours still reuse vertices");

    const hashes = new ModelHashBuffer(32);
    const geometryHash = getModelHash(hashes, model), cachedSignature = getModelSignature(hashes, model);
    model.faceColors[0] ^= 0x400;
    assert.notEqual(getModelHash(hashes, model), geometryHash, "instanced models must retain different full face colours");
    assert.notEqual(getModelSignature(hashes, model), cachedSignature, "cached chunks must rebuild when only the full face colour changes");
});
