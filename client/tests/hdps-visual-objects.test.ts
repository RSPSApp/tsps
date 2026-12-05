import assert from "node:assert/strict";
import { test } from "node:test";
import { visualModelId } from "../common/cache/VisualObject";
import { visualSequenceId } from "../common/cache/VisualAssetBundle";
import { decodeHdosObject } from "../game/plugins/hdps/tools/import/HdosObjectFormats";
import { withVisualObjects } from "../rs/cache/loader/VisualObjectLoader";
import { LocType } from "../rs/config/loctype/LocType";
import { CustomDefinitionLoader, replaceCustomDefinitions } from "../custom/definitions/CustomDefinitionStore";
import { LocModelLoader } from "../rs/config/loctype/LocModelLoader";
import { ModelData } from "../rs/model/ModelData";
import { LocModelType } from "../rs/config/loctype/LocModelType";
import { Scene } from "../rs/scene/Scene";
import { LocLoadType, SceneBuilder } from "../rs/scene/SceneBuilder";
import { LocEntity } from "../rs/scene/entity/LocEntity";

const nativeObject = () => Int8Array.from([
    1, 1, 0, 7, 10, // shape10, native model7
    40, 1, 0, 10, 0, 20, // recolour
    41, 1, 0, 3, 0, 4, // retexture
    39, -2, 29, 5, 62, 22, // native contrast, ambient, mirror, normals
    65, 0, 150, 66, 0, 160, 67, 0, 170,
    70, -1, -10, 71, 0, 20, 72, 0, 30,
    21, 91, 100, 2, 0, 25, 101, 4, 102, 0, 32,
    0,
]);
const aliases = { aliasModel: visualModelId, aliasTexture: (native: number) => 10000 + native };
const cacheInfo: any = { name: "test", game: "oldschool", revision: 242, environment: "local", timestamp: "", size: 0 };

test("native object visuals resolve model and retexture namespaces with native opcode meanings", () => {
    const references: number[] = [];
    const row = decodeHdosObject(100, nativeObject(), { ...aliases, aliasTexture(id) { references.push(id); return 10000 + id; } });
    assert.deepEqual(row.models, [[0x10000007]]);
    assert.deepEqual(row.types, [10]);
    assert.deepEqual(references, [3, 4], "both retexture source and destination refer to remapped native mesh textures");
    assert.deepEqual(row.recolorFrom, [10]); assert.deepEqual(row.recolorTo, [20]);
    assert.deepEqual(row.retextureFrom, [10003]); assert.deepEqual(row.retextureTo, [10004]);
    assert.equal(row.contrast, -10, "native contrast has five-unit steps");
    assert.equal(row.ambient, 5); assert.equal(row.isRotated, true); assert.equal(row.mergeNormals, true);
    assert.deepEqual([row.modelSizeX, row.modelSizeHeight, row.modelSizeY], [150, 160, 170]);
    assert.deepEqual([row.offsetX, row.offsetHeight, row.offsetY], [-10, 20, 30]);
    assert.equal(row.contourGroundType, 1);
    assert.equal("seqId" in row, false, "native gameplay and animation definitions cannot enter the visual overlay");
    const typed = decodeHdosObject(101, Int8Array.from([8, 1, 10, 2, 0, 1, 0, 0, 0, 1, 0, 1, 0]), aliases);
    assert.deepEqual(typed.models, [[visualModelId(65536), visualModelId(65537)]]);
    const versioned = decodeHdosObject(102, Int8Array.from([255, 1, 1, 10, 2, 0, 7, 0, 8, 0]), aliases);
    assert.deepEqual(versioned.models, [[visualModelId(7), visualModelId(8)]]);
    assert.deepEqual(decodeHdosObject(103, Int8Array.from([0]), aliases).models, [], "empty native visual definitions can hide obsolete meshes");
});

test("native object import rejects truncated records, unsupported visual features and unresolved references", () => {
    const bytes = nativeObject();
    assert.throws(() => decodeHdosObject(1, bytes.subarray(0, -1), aliases), /terminator/);
    assert.throws(() => decodeHdosObject(1, Int8Array.from([...bytes, 1]), aliases), /trailing/);
    assert.throws(() => decodeHdosObject(1, Int8Array.from([65, 1]), aliases), /overflow/);
    assert.throws(() => decodeHdosObject(1, Int8Array.from([42, 0, 0]), aliases), /palette/);
    assert.throws(() => decodeHdosObject(1, Int8Array.from([94, 0]), aliases), /contour/);
    assert.throws(() => decodeHdosObject(1, Int8Array.from([250, 0]), aliases), /Opcode/);
    assert.throws(() => decodeHdosObject(1, bytes, { ...aliases, aliasModel: () => -1 }), /model reference/);
    assert.throws(() => decodeHdosObject(1, bytes, { ...aliases, aliasTexture: () => 40000 }), /texture reference/);
    assert.throws(() => decodeHdosObject(1, bytes, { ...aliases, aliasTexture: () => { throw new Error("unsupported shader"); } }), /unsupported shader/);
});

test("scenery uses the native mesh's authored default and keeps explicit packet sequences", () => {
    const objectId = 51000, nativeSequence = 300, authoredSequence = visualSequenceId(nativeSequence);
    const source = Int8Array.from([1, 1, 0, 7, 10, 24, 1, 44, 0]);
    const row = decodeHdosObject(objectId, source, { ...aliases, aliasSequence(id) {
        assert.equal(id, nativeSequence);
        return authoredSequence;
    } });
    assert.equal(row.visualSequenceId, authoredSequence);
    assert.equal(decodeHdosObject(objectId, source, aliases).visualSequenceId, undefined);
    const original = new LocType(objectId, cacheInfo);
    original.seqId = 808;
    const base = { load: () => original, getCount: () => 60000, clearCache() {} };
    const locTypes = withVisualObjects(base, [row]);
    assert.equal(locTypes.load(objectId).seqId, 808, "the OSRS sequence remains in the gameplay definition");
    const builder = new SceneBuilder(cacheInfo, {} as any, {} as any, {} as any, locTypes, {} as any, new Map());
    const scene = new Scene(1, 12, 12);
    for (const [x, override] of [[3, undefined], [4, 808], [5, -1]] as const) {
        builder.addLoc(scene, 0, x, 3, objectId, LocModelType.NORMAL, 0, undefined, LocLoadType.NO_MODELS, override);
        const entity = scene.tiles[0][x][3]?.locs[0]?.entity;
        assert.ok(entity instanceof LocEntity);
        assert.equal(entity.seqId, override ?? authoredSequence);
        assert.equal(entity.seqOverride, override);
    }
});

test("visual object overlays preserve OSRS gameplay and give server definitions precedence", () => {
    const original = new LocType(50001, cacheInfo);
    original.name = "Authoritative gate";
    original.models = [[123]]; original.types = [10];
    original.actions = ["Open", "Examine"];
    original.sizeX = 2; original.sizeY = 3;
    original.seqId = 808; original.transforms = [50002, -1]; original.transformVarbit = 12;
    original.ambientSoundId = 42; original.ambientSoundIds = [4, 5];
    let clears = 0;
    const base = { load: () => original, getCount: () => 60000, clearCache() { clears++; } };
    const loader = withVisualObjects(new CustomDefinitionLoader(base, "loc"), [decodeHdosObject(50001, nativeObject(), aliases)]);
    try {
        replaceCustomDefinitions([]);
        const replacement = loader.load(50001);
        assert.notEqual(replacement, original);
        assert.equal(Object.getPrototypeOf(replacement), Object.getPrototypeOf(original));
        assert.deepEqual(replacement.models, [[visualModelId(7)]]);
        for (const key of ["name", "actions", "sizeX", "sizeY", "clipType", "clipMask", "blocksProjectile", "isInteractive", "clipped",
            "supportItems", "seqId", "transforms", "transformVarbit", "ambientSoundId", "ambientSoundIds"] as const) {
            assert.deepEqual(replacement[key], original[key], `preserve authoritative ${key}`);
        }
        replacement.models[0][0] = 0;
        assert.deepEqual(original.models, [[123]], "visual edits cannot mutate the cache definition");
        loader.clearCache();
        assert.equal(clears, 1); assert.deepEqual(loader.load(50001).models, [[visualModelId(7)]]);

        replaceCustomDefinitions([{ kind: "loc", id: 50001, baseId: null, fields: { name: "Server gate", models: [[321]], types: [10] } }]);
        const custom = loader.load(50001);
        assert.equal(custom.name, "Server gate"); assert.deepEqual(custom.models, [[321]]);
        replaceCustomDefinitions([]);
        assert.deepEqual(loader.load(50001).models, [[visualModelId(7)]], "removing a server override restores native visuals");
        assert.equal(loader.load(1), original); assert.equal(loader.getCount(), 60000);
    } finally { replaceCustomDefinitions([]); }
});

test("large model ids and their mirrored variants have distinct loc model cache entries", () => {
    const calls: number[] = [];
    const loader = new LocModelLoader({} as any, { getModel(id: number) {
        calls.push(id);
        const model = new ModelData();
        model.verticesCount = 1; model.faceCount = 0;
        model.verticesX = new Int32Array([id]); model.verticesY = new Int32Array([0]); model.verticesZ = new Int32Array([5]);
        model.indices1 = model.indices2 = model.indices3 = new Int32Array(0);
        return model;
    } } as any, {} as any, {} as any, {} as any, undefined);
    for (const id of [7, visualModelId(7)]) {
        const mirrored = loader.getModelData(id, true)!;
        const higher = loader.getModelData(id + 65536, false)!;
        assert.notEqual(mirrored, higher);
        assert.equal(mirrored.verticesX[0], id); assert.equal(mirrored.verticesZ[0], -5);
        assert.equal(higher.verticesX[0], id + 65536); assert.equal(higher.verticesZ[0], 5);
        assert.equal(loader.getModelData(id, true), mirrored);
        assert.equal(loader.getModelData(id + 65536, false), higher);
    }
    assert.deepEqual(calls, [7, 65543, visualModelId(7), visualModelId(7) + 65536]);
});
