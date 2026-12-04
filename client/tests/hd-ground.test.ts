import assert from "node:assert/strict";
import test from "node:test";

import { HdConfig, migrateHdConfig, readHdOptions } from "../game/plugins/hd/HdConfig";
import { hdGroundFaceMatches, hdGroundObjectColor } from "../game/plugins/hd/HdGroundObjectColors";
import { HdGroundMaterial } from "../game/plugins/hd/HdGroundMaterials";
import { ConfigManager } from "../runelite/client/config/ConfigManager";
import { GRASSLAND_SHORT_GRASS_1, HUNTING_GREENVINE_STRAIGHT } from "../runelite/api/gameval/ObjectID";
import { InteractType } from "../render/InteractType";
import { FloatUtil } from "../common/utils/FloatUtil";
import { ContourGroundType, SceneBuffer, createModelInfoTextureData } from "../render/buffer/SceneBuffer";
import { VertexBuffer } from "../render/buffer/VertexBuffer";
import { Scene } from "../rs/scene/Scene";
import { SceneTile } from "../rs/scene/SceneTile";
import { SceneTileModel } from "../rs/scene/SceneTileModel";

test("ground blend defaults to on and migrates the old color-only switch", () => {
    const config = new ConfigManager();
    const values = config.getConfig(HdConfig);
    assert.equal(readHdOptions(values).groundBlending, "ON");
    assert.equal(readHdOptions(values).recolorGroundObjects, true);
    config.setConfiguration(HdConfig.group, "groundBlending", false);
    migrateHdConfig(config);
    assert.equal(readHdOptions(values).groundBlending, "TEXTURES_ONLY");
    assert.equal(config.getConfiguration(HdConfig.group, "groundBlending"), undefined);
});

test("ground objects choose the authored tile surface and only recolor selected faces", () => {
    const tile = new SceneTileModel(2, 0, -1, 1, 1, 0, 0, 0, 0, 96, 96, 96, 96,
        10000, 10000, 10000, 10000, 20000, 20000, 1, 1);
    tile.underlayId = 7;
    tile.overlayId = 10;
    const defaultGrass = hdGroundObjectColor(GRASSLAND_SHORT_GRASS_1, tile, 3200, 3200, 0);
    const valleyGrass = hdGroundObjectColor(GRASSLAND_SHORT_GRASS_1, tile, 3015, 4500, 0);
    assert.equal(defaultGrass?.hsl, tile.faces.find(face => !face.isOverlay)?.vertices[0].hsl);
    assert.equal(valleyGrass?.hsl, tile.faces.find(face => face.isOverlay)?.vertices[0].hsl);
    const vine = hdGroundObjectColor(HUNTING_GREENVINE_STRAIGHT, tile, 3200, 3200, 0);
    assert.ok(vine);
    assert.equal(hdGroundFaceMatches(vine, (12 << 10) | 30, 255), true);
    assert.equal(hdGroundFaceMatches(vine, (13 << 10) | 30, 255), false);

    const drawData = createModelInfoTextureData([{ offset: 0, elements: 3, wind: { flags: 3, modelHeight: 90 },
        instances: [{ hdGroundColor: vine, sceneX: 64, sceneZ: 64, heightOffset: 0, level: 0,
            contourGround: ContourGroundType.CENTER_TILE, priority: 0, interactType: InteractType.LOC, interactId: 1 }] }]);
    assert.equal(drawData[1], 0x8000 | 3);
    assert.equal(drawData[2], 90);
    assert.equal(drawData[3], vine.hsl);

    const vbo = new VertexBuffer(2);
    vbo.addVertex(0, 0, 0, 30000, 255, 0, 0, -1, true, 0, false, 0, 123);
    vbo.addVertex(0, 0, 0, 30000, 255, 0, 0, -1, true, 0, false, 0, 123, 0, true);
    assert.equal(vbo.offset, 2, "ground-face metadata must prevent merging matches with ordinary faces");
    assert.equal(vbo.view.getUint32(0, true) & 0x600, 0x600);
    assert.equal(vbo.view.getUint32(vbo.stride, true) & 0x600, 0);
    assert.equal((vbo.view.getUint32(vbo.stride + 4, true) >>> 15) & 0xffff, 30000);
});

function paintGround(scene: Scene, x: number, z: number, level: number, overlayId = 0, shape = 0, texture = -1, height = 0) {
    const tile = new SceneTile(level, x, z);
    const model = tile.tileModel = new SceneTileModel(shape, 0, texture, x, z, height, height, height, height, 96, 96, 96, 96,
        10000, 10000, 10000, 10000, 20000, 20000, 1, 1);
    model.underlayId = 7;
    model.overlayId = overlayId;
    scene.tiles[level][x][z] = tile;
    return tile;
}

function groundFaces(buffer: SceneBuffer, far: boolean, level = 0) {
    const commands = far ? buffer.drawCommandsLod : buffer.drawCommands;
    return commands.filter(command => command.instances[0].level === level).flatMap(command =>
        buffer.indices.slice(command.offset / 4, command.offset / 4 + command.elements).map(index => {
            const at = index * buffer.vertexBuf.stride, view = buffer.vertexBuf.view;
            const x = view.getUint32(at, true), y = view.getUint32(at + 4, true), z = view.getUint32(at + 8, true);
            return { x: (x >>> 17) - 16384, y: 16384 - (y & 32767), z: (z >>> 17) - 16384,
                hsl: (y >>> 15) & 65535, v: FloatUtil.unpackFloat11(x & 2047),
                blend: buffer.hdMaterials ? view.getUint32(at + 12, true) : 0 };
        }),
    );
}

test("HD terrain blends the shared diagonal on a shaped path and retains the original colors", () => {
    const scene = new Scene(4, 3, 3);
    const { tileModel } = paintGround(scene, 1, 1, 0, 10, 2);
    const buffer = new SceneBuffer({} as any, new Map(), 32, false, true);
    buffer.addTerrain(scene, 1, 3, 1);
    for (const far of [false, true]) {
        const packed = groundFaces(buffer, far);
        assert.equal(packed.length, 6);
        assert.deepEqual(packed.map(v => v.hsl), tileModel!.faces.flatMap(face => face.vertices.map(v => v.hsl)));
        const overlayHsl = tileModel!.overlayHslSw;
        for (const [x, z] of [[128, 0], [0, 128]]) {
            const edge = packed.filter(v => v.x === x && v.z === z);
            assert.equal(edge.length, 2);
            assert.ok(edge.every(v => v.blend >>> 31 === 1 && (v.blend & 65535) === overlayHsl));
        }
        const { GRASS, GRAVEL } = HdGroundMaterial;
        const recipes = (word: number) => [16, 21, 26].map(shift => (word >>> shift) & 31);
        for (const v of packed.slice(0, 3)) assert.deepEqual(recipes(v.blend), [GRAVEL, GRASS, GRAVEL]);
        assert.deepEqual(packed.slice(0, 3).map(v => v.v), [0, 1, 2], "A mixed triangle records its material interpolation corners");
        for (const v of packed.slice(3, 6)) assert.deepEqual(recipes(v.blend), [GRAVEL, GRAVEL, GRAVEL]);
        assert.deepEqual(packed.slice(3, 6).map(v => v.v), [0, 0, 0], "Homogeneous path texture needs no corner inputs");
    }
});

test("roof cutaway keeps HD terrain blending on its independently culled upper tiles", () => {
    const scene = new Scene(4, 4, 4);
    paintGround(scene, 1, 1, 1, 10, 2);
    paintGround(scene, 1, 2, 1);
    const batched = new SceneBuffer({} as any, new Map(), 32, false, true);
    const cutaway = new SceneBuffer({} as any, new Map(), 32, false, true, false, undefined, true);
    batched.addTerrain(scene, 1, 3, 2);
    cutaway.addTerrain(scene, 1, 3, 2);
    for (const far of [false, true]) {
        const packed = groundFaces(cutaway, far, 1);
        assert.ok(packed.every(vertex => vertex.blend >>> 31 === 1));
        assert.deepEqual(packed, groundFaces(batched, far, 1));
        const commands = (far ? cutaway.drawCommandsLod : cutaway.drawCommands).filter(command => command.instances[0].level === 1);
        const batchedCommands = (far ? batched.drawCommandsLod : batched.drawCommands).filter(command => command.instances[0].level === 1);
        assert.equal(batchedCommands.length, 1, "normal terrain remains chunk-batched");
        assert.deepEqual(commands.map(command => cutaway.createDrawRange(command).roofTile), [[0, 0], [0, 1]]);
    }
});

test("HD terrain uses border donors without blending across physical floors or hard overlays", () => {
    const scene = new Scene(4, 3, 3);
    const grass = paintGround(scene, 1, 1, 0);
    const border = paintGround(scene, 2, 1, 0, 10, 1);
    paintGround(scene, 0, 1, 0, 5, 1); // Wood keeps its edge.
    paintGround(scene, 1, 2, 0, 10, 1, 1); // Stock-textured water.
    paintGround(scene, 1, 0, 0, 10, 1, -1, -240); // A coincident edge at a different height.
    paintGround(scene, 1, 1, 1, 10, 1); // Same XYZ on another floor.
    const buffer = new SceneBuffer({} as any, new Map([[1, 1]]), 32, false, true);
    buffer.addTerrain(scene, 1, 3, 1);
    for (const far of [false, true]) {
        const packed = groundFaces(buffer, far);
        assert.ok(packed.every(v => v.blend >>> 31 === 1));
        assert.ok(packed.filter(v => v.x === 128).every(v => (v.blend & 65535) === border.tileModel!.overlayHslSw));
        assert.ok(packed.filter(v => v.x === 0).every(v => (v.blend & 65535) === grass.tileModel!.underlayHslSw));
    }
});

test("HD terrain splits an opposing edge at a shared material midpoint in both detail tiers", () => {
    const scene = new Scene(4, 4, 4);
    const shaped = paintGround(scene, 1, 1, 0, 10, 4);
    const plain = paintGround(scene, 1, 2, 0);
    for (const { tileModel } of [shaped, plain]) for (const face of tileModel!.faces) {
        for (const vertex of face.vertices) {
            if (vertex.z === 256) vertex.hsl = vertex.x === 128 ? 45 : vertex.x === 256 ? 39 : 34;
        }
    }
    const stock = new SceneBuffer({} as any, new Map(), 32);
    stock.addTerrain(scene, 1, 3, 2);
    assert.equal(stock.vertexBuf.stride, VertexBuffer.STRIDE);
    assert.equal(stock.vertexBuf.stride, 12, "The stock renderer retains its compact vertex format");
    assert.equal(stock.groundMaterials, undefined);
    assert.equal(stock.groundColors, undefined);
    const source = [shaped, plain].flatMap(tile => tile.tileModel!.faces.flatMap(face => face.vertices.map(v =>
        ({ x: v.x - 128, y: v.y, z: v.z - 128, hsl: v.hsl, v: v.v, blend: 0 }))));
    for (const far of [false, true]) {
        assert.deepEqual(groundFaces(stock, far), source, "Compact terrain preserves its unsplit authored faces and UVs");
    }
    const buffer = new SceneBuffer({} as any, new Map(), 32, false, true);
    buffer.addTerrain(scene, 1, 3, 2);
    for (const far of [false, true]) {
        const packed = groundFaces(buffer, far);
        const firstNorth = shaped.tileModel!.faces.length * 3;
        assert.equal(packed.length, firstNorth + 9, "Only the coarse face should gain a triangle");
        const fine = packed.slice(0, firstNorth), coarse = packed.slice(firstNorth);
        const midpoint = (items: typeof packed) => items.filter(v => v.x === 64 && v.z === 128);
        assert.deepEqual(midpoint(fine).map(v => v.hsl), [34, 34, 34]);
        assert.deepEqual(midpoint(coarse).map(v => v.hsl), [42, 42], "Generated stock colors interpolate the original coarse edge");
        const [grass, gravel] = [HdGroundMaterial.GRASS, HdGroundMaterial.GRAVEL];
        const style = (v: typeof packed[number]) => [(v.blend >>> (16 + v.v * 5)) & 31, v.blend & 65535];
        assert.ok(midpoint([...fine, ...coarse]).every(v => style(v)[0] === gravel && style(v)[1] === 34));
        const edge = coarse.filter(v => v.z === 128);
        assert.ok(edge.filter(v => v.x === 0).every(v => style(v)[0] === grass));
        assert.ok(edge.filter(v => v.x === 128).every(v => style(v)[0] === gravel));
        const winding = (a: typeof packed[number], b: typeof a, c: typeof a) =>
            (b.x - a.x) * (c.z - a.z) - (b.z - a.z) * (c.x - a.x);
        assert.ok(coarse.every((v, i) => i % 3 !== 0 || winding(v, coarse[i + 1], coarse[i + 2]) > 0));
    }
});

test("far terrain preserves an authored midpoint next to an otherwise simple patch", () => {
    const scene = new Scene(4, 6, 6);
    paintGround(scene, 1, 2, 0, 29, 4);
    for (const x of [1, 2]) for (const z of [3, 4]) paintGround(scene, x, z, 0);
    const buffer = new SceneBuffer({} as any, new Map(), 32, false, true);
    buffer.addTerrain(scene, 1, 3, 4);
    const packed = groundFaces(buffer, true);
    const coarseMidpoints = packed.filter((v, i) => v.x === 64 && v.z === 256 &&
        packed.slice(i - i % 3, i - i % 3 + 3).some(corner => corner.z > 256));
    assert.equal(coarseMidpoints.length, 2, "far simplification must keep the conforming boundary");
});
