import assert from "node:assert/strict";
import { test } from "node:test";
import { resolveHdSkyArea } from "../game/plugins/hd/HdSkyAreas";
import { HD_VOID_FACE_UV_TAG, HD_VOID_LOC_FLAG, HD_VOID_TEXTURE } from "../game/plugins/hd/HdVoidMaterial";
import { ContourGroundType, createModelInfoTextureData, getModelFaces, SceneBuffer } from "../render/buffer/SceneBuffer";
import { InteractType } from "../render/InteractType";
import { npcAppearanceKey } from "../render/npc/DynamicNpcAnimLoader";
import type { NpcType } from "../rs/config/npctype/NpcType";
import { Model } from "../rs/model/Model";
import type { TextureLoader } from "../rs/texture/TextureLoader";

test("only authored Ocellus and reward room areas enable the void shader", () => {
    const host = { instanceActive: false, instanceTemplateChunks: [], instanceRegionX: 0, instanceRegionY: 0 };
    const ocellus = resolveHdSkyArea(host, 4110, 5645, 0);
    const reward = resolveHdSkyArea(host, 4110, 5778, 0);
    assert.equal(ocellus.name, "TFA_OCELLUS");
    assert.equal(reward.name, "TFA_REWARD_ROOM");
    assert.equal(ocellus.environment?.voidShader, true);
    assert.equal(reward.environment?.voidShader, true);
    assert.notEqual(resolveHdSkyArea(host, 3211, 3423, 0).environment?.voidShader, true);
});

test("void loc overrides combine with ordinary draw flags without changing interaction IDs", () => {
    const instance = { sceneX: 128, sceneZ: 64, heightOffset: 0, level: 0,
        contourGround: ContourGroundType.CENTER_TILE, priority: 0, interactType: InteractType.LOC, interactId: 62701 };
    const dense = { offset: 0, elements: 3, wind: { flags: 3, modelHeight: 90 }, instances: [instance] };
    const normal = { ...dense, instances: [{ ...instance, interactId: 1 }] };
    const data = createModelInfoTextureData([dense, normal]);
    assert.equal(data[1], HD_VOID_LOC_FLAG | 3);
    assert.equal(data[5], 3);
    assert.equal(data[data[0] * 4 + 3], 62701);
});

test("void NPC overrides mark the authored texture and selected vertex colors", () => {
    const hsl = (63 << 10) | (2 << 7) | 51;
    const fixture = (texture: number, color: number, npc: number) => {
        const model = new Model();
        model.verticesCount = model.usedVertexCount = 3;
        model.faceCount = 1;
        model.verticesX = Int32Array.of(0, 128, 0);
        model.verticesY = Int32Array.of(0, 0, 0);
        model.verticesZ = Int32Array.of(0, 0, 128);
        model.indices1 = Int32Array.of(0);
        model.indices2 = Int32Array.of(1);
        model.indices3 = Int32Array.of(2);
        model.faceTextures = Int16Array.of(texture);
        model.uvs = Float32Array.of(0.5, 0.5, 1, 0, 0, 1);
        model.faceColors = Uint16Array.of(color);
        model.faceColors1 = model.faceColors2 = model.faceColors3 = Int32Array.of(color);
        const scene = new SceneBuffer({} as TextureLoader, new Map([[HD_VOID_TEXTURE, 17]]), 3, true);
        scene.addModel(model, getModelFaces(model), undefined, true, undefined, false, npc, "npc");
        return scene.vertexBuf.view;
    };
    const dense = fixture(HD_VOID_TEXTURE, 63, 16678);
    const normal = fixture(HD_VOID_TEXTURE, 63, 16675);
    assert.deepEqual([0, 4, 8].map(at => dense.getUint32(at, true)), [0, 4, 8].map(at => normal.getUint32(at, true)));
    assert.equal(dense.getUint32(12, true) & 1, 1);
    assert.equal(normal.getUint32(12, true) & 1, 0);
    const colorFace = fixture(-1, hsl, 16675);
    assert.equal(colorFace.getUint32(0, true) & 0x600, HD_VOID_FACE_UV_TAG);
    assert.equal((colorFace.getUint32(4, true) >>> 15) & 0xffff, hsl);
    assert.notEqual(fixture(-1, 31, 16675).getUint32(0, true) & 0x600, HD_VOID_FACE_UV_TAG);
    assert.notEqual(fixture(-1, hsl, 16678).getUint32(0, true) & 0x600, HD_VOID_FACE_UV_TAG);

    const appearance = { modelIds: [10], widthScale: 128, heightScale: 128 };
    const key = (id: number) => npcAppearanceKey({ ...appearance, id } as NpcType);
    assert.notEqual(key(16675), key(16678), "different void overrides must not share poses");
});
