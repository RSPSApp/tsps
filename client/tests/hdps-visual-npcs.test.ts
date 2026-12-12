import assert from "node:assert/strict";
import { test } from "node:test";
import { decodeHdosNpc, isHdosNpcMaterialReplacement } from "../game/plugins/hdps/tools/import/HdosActorFormats";
import { visualSequenceId } from "../common/cache/VisualAssetBundle";
import { visualModelId } from "../common/cache/VisualObject";
import { withVisualNpcs } from "../rs/cache/loader/VisualNpcLoader";
import { NpcType } from "../rs/config/npctype/NpcType";
import { NpcModelLoader } from "../rs/config/npctype/NpcModelLoader";
import { ModelData } from "../rs/model/ModelData";
import { CustomDefinitionLoader, replaceCustomDefinitions } from "../custom/definitions/CustomDefinitionStore";
import { CustomNpcTypeLoader } from "../custom/npcs/CustomNpcTypeLoader";
import { registerNpcModelOverride } from "../custom/npcs/NpcModelOverrideRegistry";

const aliases = { aliasModel: visualModelId, aliasTexture: (id: number) => 10000 + id };
const info: any = { game: "oldschool", name: "test", revision: 242, environment: "local", timestamp: "", size: 0 };
const bytes = () => Int8Array.from([1, 2, 0, 7, 0, 8, 60, 1, 0, 9, 121, 1, 1, -5, 6, 7,
    41, 1, 0, 3, 0, 4, 97, 0, 150, 98, 0, 160, 100, 2, 101, -3, 134, 0, 1, 0, 2, 0, 3, 0, 4, 5, 126, 0]);

test("native NPC visuals retain complete model references and component offsets", () => {
    const row = decodeHdosNpc(100, bytes(), aliases);
    assert.deepEqual(row.modelIds, [visualModelId(7), visualModelId(8)]);
    assert.deepEqual(row.chatheadModelIds, [visualModelId(9)]);
    assert.deepEqual(row.modelOffsets, [null, [-5, 6, 7]]);
    assert.deepEqual(row.retextureFrom, [10003]); assert.deepEqual(row.retextureTo, [10004]);
    assert.deepEqual([row.widthScale, row.heightScale, row.ambient, row.contrast], [150, 160, 2, -3]);
    assert.equal("idleSeqId" in row, false);
    assert.throws(() => decodeHdosNpc(100, bytes().subarray(0, -1), aliases), /terminator/);
    assert.throws(() => decodeHdosNpc(100, Int8Array.from([...bytes(), 0]), aliases), /trailing/);
    assert.throws(() => decodeHdosNpc(100, Int8Array.from([42, 1, 2, 0]), aliases), /palette/);
    assert.throws(() => decodeHdosNpc(100, Int8Array.from([74, 0, 0, 0]), aliases), /opcode/);
});

test("compact NPC textures keep the stock topology and animation bindings", () => {
    const stock = new ModelData();
    stock.verticesCount = 3; stock.faceCount = 1;
    stock.verticesX = Int32Array.of(0, 20, 0); stock.verticesY = Int32Array.of(0, 0, 30); stock.verticesZ = Int32Array.of(0, 0, 0);
    stock.indices1 = Int32Array.of(0); stock.indices2 = Int32Array.of(1); stock.indices3 = Int32Array.of(2);
    stock.vertexSkins = Int32Array.of(0, 1, 2); stock.faceSkins = Int32Array.of(3);
    stock.animMayaGroups = [Int32Array.of(4), Int32Array.of(5), Int32Array.of(6)];
    stock.animMayaScales = [Int32Array.of(255), Int32Array.of(255), Int32Array.of(255)];
    const replacement = Object.assign(new ModelData(), stock, { faceTextures: Int16Array.of(70) });
    assert.equal(isHdosNpcMaterialReplacement(stock, replacement), true);
    assert.equal(isHdosNpcMaterialReplacement(stock, { ...replacement, vertexSkins: Int32Array.of(2, 1, 0) }), false);
    assert.equal(isHdosNpcMaterialReplacement(stock, { ...replacement, faceSkins: undefined }), false);
    assert.equal(isHdosNpcMaterialReplacement(stock, { ...replacement, indices3: Int32Array.of(1) }), false);
    assert.equal(isHdosNpcMaterialReplacement(stock, { ...replacement, verticesY: Int32Array.of(0, 0, 31) }), false);
    assert.equal(isHdosNpcMaterialReplacement(stock, { ...replacement, animMayaScales: [Int32Array.of(254)] }), false);
});

test("NPC translations preserve actions, combat, sequences and transforms and respect server definitions", () => {
    const original = new NpcType(50001, info);
    original.name = "Server guard"; original.modelIds = [44]; original.actions = ["Talk-to", "Attack"];
    original.size = 2; original.combatLevel = 99; original.idleSeqId = 808; original.walkSeqId = 819;
    original.transforms = [50002, -1]; original.transformVarbit = 4;
    const base = { load: () => original, getCount: () => 60000, clearCache() {} };
    const loader = withVisualNpcs(new CustomDefinitionLoader(base, "npc"), [decodeHdosNpc(50001, bytes(), aliases)]);
    try {
        replaceCustomDefinitions([]);
        const replacement = loader.load(50001);
        assert.notEqual(replacement, original);
        assert.deepEqual(replacement.modelIds, [visualModelId(7), visualModelId(8)]);
        for (const key of ["name", "actions", "size", "combatLevel", "idleSeqId", "walkSeqId", "transforms", "transformVarbit",
            "isInteractable", "isClickable", "isClipped", "drawPriority"] as const) assert.deepEqual(replacement[key], original[key]);
        assert.deepEqual(original.modelIds, [44]);
        replaceCustomDefinitions([{ kind: "npc", id: 50001, baseId: null, fields: { name: "Custom guard", modelIds: [321] } }]);
        assert.deepEqual(loader.load(50001).modelIds, [321]);
        replaceCustomDefinitions([]);
        assert.deepEqual(loader.load(50001).modelIds, replacement.modelIds);
    } finally { replaceCustomDefinitions([]); }
});

test("compact stock NPC aliases leave animation IDs and custom body replacements intact", () => {
    const stock = new NpcType(50003, info);
    stock.modelIds = [44, 45]; stock.chatheadModelIds = [44];
    stock.idleSeqId = 808; stock.walkSeqId = 819; stock.combatLevel = 99;
    const base = { load: () => stock, getCount: () => 60000, clearCache() {} };
    const loader = withVisualNpcs(new CustomDefinitionLoader(base, "npc"), [], new Map([[44, visualModelId(10)]]));
    try {
        const replacement = loader.load(stock.id);
        assert.deepEqual(replacement.modelIds, [visualModelId(10), 45]);
        assert.deepEqual(replacement.chatheadModelIds, [visualModelId(10)]);
        assert.deepEqual([replacement.idleSeqId, replacement.walkSeqId, replacement.combatLevel], [808, 819, 99]);
        assert.equal(replacement.visualIdleSequenceId, undefined);
        assert.deepEqual(stock.modelIds, [44, 45]);
        replaceCustomDefinitions([{ kind: "npc", id: stock.id, baseId: null, fields: { name: "Custom NPC", modelIds: [44] } }]);
        assert.deepEqual(loader.load(stock.id).modelIds, [44]);
        replaceCustomDefinitions([]);
        assert.deepEqual(loader.load(stock.id).modelIds, [visualModelId(10), 45]);
    } finally { replaceCustomDefinitions([]); }
});

test("an NPC body replacement drops its native aliases while a cosmetic recolour retains them", () => {
    const original = new NpcType(50002, info);
    original.modelIds = [44];
    original.idleSeqId = 808;
    const base = { load: () => original, getCount: () => 60000, clearCache() {} };
    const visualIdleSequenceId = visualSequenceId(7158);
    const visual = withVisualNpcs(base, [{ ...decodeHdosNpc(50002, bytes(), aliases), visualIdleSequenceId }]);
    const loader = new CustomNpcTypeLoader(visual);
    const recoloured = loader.load(registerNpcModelOverride(50002, [], { recolours: [{ from: 1, to: 2 }] }));
    const bodySwap = loader.load(registerNpcModelOverride(50002, [{ slot: 0, modelId: 789 }]));
    assert.equal(recoloured.visualIdleSequenceId, visualIdleSequenceId);
    assert.equal(bodySwap.visualIdleSequenceId, undefined);
    assert.equal(bodySwap.idleSeqId, 808);
});

test("component offsets are applied before NPC mesh merging without moving shared source models", () => {
    const triangle = new ModelData(); triangle.verticesCount = 3; triangle.faceCount = 1; triangle.textureFaceCount = 0;
    triangle.verticesX = new Int32Array([0, 10, 0]); triangle.verticesY = new Int32Array([0, 0, -10]); triangle.verticesZ = new Int32Array([0, 0, 0]);
    triangle.indices1 = new Int32Array([0]); triangle.indices2 = new Int32Array([1]); triangle.indices3 = new Int32Array([2]);
    triangle.faceColors = new Uint16Array([1000]); triangle.vertexSkins = new Int32Array([0, 0, 0]);
    const npc = new NpcType(1, info); npc.modelIds = [7, 7]; npc.modelOffsets = [null, [100, 20, 30]];
    const loader = new NpcModelLoader({} as any, { getModel: () => triangle } as any, {} as any, {} as any, {} as any, undefined, {} as any);
    const model = loader.getModel(npc, -1, -1)!;
    assert.equal(model.verticesCount, 6, "offset components cannot weld to the original mesh");
    assert.deepEqual(Array.from(model.verticesX).sort((a, b) => a - b), [0, 0, 10, 100, 100, 110]);
    assert.deepEqual(Array.from(triangle.verticesX), [0, 10, 0]);
    assert.deepEqual(Array.from(triangle.verticesY), [0, 0, -10]);
    assert.deepEqual(Array.from(triangle.verticesZ), [0, 0, 0]);
});
