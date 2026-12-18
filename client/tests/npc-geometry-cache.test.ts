import assert from "node:assert/strict";
import { test } from "node:test";

import { DynamicNpcAnimLoader } from "../render/npc/DynamicNpcAnimLoader";
import { Model } from "../rs/model/Model";
import { SeqType } from "../rs/config/seqtype/SeqType";

test("identical NPC appearances share posed geometry without sharing their identity", () => {
    const types = new Map<number, any>();
    const base = {
        modelIds: [100], widthScale: 128, heightScale: 128, ambient: 0, contrast: 0,
    };
    // Keep the synthetic identities outside the authored HD override tables.
    const firstId = 100_001;
    for (let id = firstId; id < firstId + 59; id++) {
        types.set(id, { ...base, id, modelIds: [100 + id % 5] });
    }
    const seq = new SeqType(1, { game: "oldschool", revision: 241 } as any);
    seq.frameIds = [1, 2];
    seq.frameLengths = [2, 2];
    const loader = new DynamicNpcAnimLoader(
        { load: (id: number) => types.get(id) } as any,
        undefined, {} as any,
        { load: () => seq } as any,
        { load: () => ({}) } as any,
        undefined, {} as any,
    );
    const model = new Model();
    model.usedVertexCount = model.verticesCount = 3;
    model.faceCount = 1;
    model.verticesX = new Int32Array([0, 128, 0]);
    model.verticesY = new Int32Array([0, 0, -128]);
    model.verticesZ = new Int32Array(3);
    model.indices1 = new Int32Array([0]);
    model.indices2 = new Int32Array([1]);
    model.indices3 = new Int32Array([2]);
    model.faceColors1 = model.faceColors2 = model.faceColors3 = new Int32Array([100]);
    const modelCache = new Map();
    (loader as any).npcModelLoader = {
        modelCache,
        getModel: (type: any) => { modelCache.set(type.id, model); return model; },
    };
    loader.setTextureIdIndexMap(new Map());

    const poses = Array.from(types.keys(), (id) => loader.getFrameGeometry(id, 1, 0)!);
    assert.equal(loader.getStats().geometryEntries, 5, "59 types only pack five identical poses");
    for (let i = 0; i < poses.length; i++) {
        assert.equal(poses[i].npcTypeId, firstId + i, "NPC IDs remain distinct");
        assert.ok(poses[i].opaqueIndices.length > 0);
        if (i >= 5) {
            assert.equal(poses[i].key, poses[i - 5].key, "GPU buffers can share the same key");
            assert.equal(poses[i].opaqueVertices, poses[i - 5].opaqueVertices);
        }
    }
    assert.notEqual(loader.getFrameGeometry(firstId, 1, 1)!.key, poses[0].key, "frames remain distinct");
    assert.notEqual(loader.getFrameGeometry(firstId, 1, 0, 2, 1)!.key, poses[0].key, "overlay poses remain distinct");

    for (const changes of [
        { modelIds: [999] }, { widthScale: 140 }, { heightScale: 140 },
        { ambient: 10 }, { contrast: 5 },
        { recolorFrom: [100], recolorTo: [200] },
        { retextureFrom: [1], retextureTo: [2] },
    ]) {
        const id = firstId + types.size;
        types.set(id, { ...types.get(firstId), ...changes, id });
        assert.notEqual(loader.getFrameGeometry(id, 1, 0)!.key, poses[0].key,
            "different models, scales, lighting and recolors must not share a pose");
    }
    const baseA = loader.getBaseGeometry(firstId)!;
    const baseB = loader.getBaseGeometry(firstId + 5)!;
    assert.equal(baseA.opaqueVertices, baseB.opaqueVertices);
    assert.equal(baseB.npcTypeId, firstId + 5);
    const staticAnim = { staticNpcTypeId: firstId, frames: [], framesAlpha: undefined };
    let modelBuilds = 0;
    const original = (loader as any).npcModelLoader.getModel;
    (loader as any).npcModelLoader.getModel = (...args: any[]) => { modelBuilds++; return original(...args); };
    assert.equal(loader.getStaticSnowContact(staticAnim), undefined);
    assert.equal(modelBuilds, 0, "a warm map does no contact work with snow off");
    assert.equal(baseA.snowContact, undefined);
    assert.equal(poses[0].snowContact, undefined);

    loader.collectSnowContact = true;
    const contact = loader.getStaticSnowContact(staticAnim);
    assert.deepEqual(contact, { bottom: 0, height: 128, width: 128, length: 0 });
    assert.equal(loader.getStaticSnowContact(staticAnim), contact);
    assert.equal(modelBuilds, 1, "the map's existing static frame is measured only once");
    const snowBase = loader.getBaseGeometry(firstId)!;
    const snowPose = loader.getFrameGeometry(firstId, 1, 0)!;
    assert.deepEqual(snowBase.snowContact, contact);
    assert.deepEqual(snowPose.snowContact, contact);
    assert.notEqual(snowPose.key, poses[0].key);
    loader.collectSnowContact = false;
    assert.equal(loader.getStaticSnowContact(staticAnim), undefined);
    assert.equal(loader.getFrameGeometry(firstId, 1, 0), poses[0]);
    assert.equal(loader.getBaseGeometry(firstId), baseA);
    loader.collectSnowContact = true;
    assert.equal(loader.getFrameGeometry(firstId, 1, 0), snowPose);
    assert.equal(loader.getBaseGeometry(firstId), snowBase);
    loader.clear();
    assert.equal(loader.getStats().geometryEntries, 0);
});

test("a recurring pose working set stops evicting itself while remaining memory bounded", () => {
    const loader = new DynamicNpcAnimLoader(undefined, undefined, undefined, undefined, undefined, undefined, undefined);
    // Logical byte costs model a few detailed native animation frames without
    // allocating their vertex payloads merely to exercise the production LRU.
    const pose = (key: string) => ({ key, npcTypeId: 1, seqId: 1, frameId: 0,
        opaqueVertices: new Uint8Array(), opaqueIndices: new Int32Array(),
        alphaVertices: new Uint8Array(), alphaIndices: new Int32Array(), approxBytes: 8 * 1024 * 1024 });
    let rebuilt = 0;
    const visit = (key: string) => {
        if (!loader.getCachedGeometry(key)) { rebuilt++; loader.adoptGeometry(pose(key)); }
    };
    for (let loop = 0; loop < 3; loop++) for (const key of ["walk0", "walk1", "walk2"]) visit(key);
    const warmed = rebuilt;
    for (let loop = 0; loop < 3; loop++) for (const key of ["walk0", "walk1", "walk2"]) visit(key);
    assert.equal(rebuilt, warmed, "revisiting an animation cycle must not rebuild every pose forever");
    assert.equal(loader.getStats().geometryEntries, 3);
    for (let loop = 0; loop < 3; loop++) for (let frame = 0; frame < 40; frame++) visit(`many-${frame}`);
    assert.ok(loader.getStats().geometryBytes <= 128 * 1024 * 1024, "cache growth has a fixed upper memory bound");
    loader.clear();
    assert.equal(loader.getStats().geometryEntries, 0);
});
