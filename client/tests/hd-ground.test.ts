import assert from "node:assert/strict";
import test from "node:test";

import { HdConfig, migrateHdConfig, readHdOptions } from "../game/plugins/hd/HdConfig";
import { hdGroundFaceMatches, hdGroundObjectColor } from "../game/plugins/hd/HdGroundObjectColors";
import { ConfigManager } from "../runelite/client/config/ConfigManager";
import { GRASSLAND_SHORT_GRASS_1, HUNTING_GREENVINE_STRAIGHT } from "../runelite/api/gameval/ObjectID";
import { InteractType } from "../render/InteractType";
import { packGroundTextureData } from "../render/buffer/GroundTextureData";
import { ContourGroundType, createModelInfoTextureData } from "../render/buffer/SceneBuffer";
import { VertexBuffer } from "../render/buffer/VertexBuffer";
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

test("ground atlas preserves water layers and packs ground texels by plane, y, x", () => {
    const materials = [[new Uint8Array([2, 3]), new Uint8Array([5, 6])]];
    const colors = [[new Uint32Array([0x0a0b0c, 0x111213]), new Uint32Array([0x313233, 0x414243])]];
    const water = Uint8Array.of(7, 8, 9, 0x80);
    const packed = packGroundTextureData(2, materials, colors);
    assert.deepEqual([...packed.slice(0, 16)], [2, 10, 11, 12, 5, 49, 50, 51, 3, 17, 18, 19, 6, 65, 66, 67]);
    const shared = packGroundTextureData(2, materials, colors, water);
    assert.deepEqual(shared.slice(0, water.length), water);
    assert.deepEqual(shared.slice(packed.length), packed);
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
