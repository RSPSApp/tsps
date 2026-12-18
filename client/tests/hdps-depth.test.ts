import assert from "node:assert/strict";
import { test } from "node:test";
import { HDPS_DEPTH_GLSL, HDPS_DEPTH_WGSL } from "../game/plugins/hdps/src/HdpsDepth";
import { SceneBuffer, getModelFaces } from "../render/buffer/SceneBuffer";
import { VertexBuffer } from "../render/buffer/VertexBuffer";
import { ACTOR_VERTEX_STRIDE, NATIVE_ACTOR_VERTEX_STRIDE } from "../render/buffer/ActorNormals";
import { ModelData } from "../rs/model/ModelData";
import { Model } from "../rs/model/Model";
import { withVisualAssets } from "../rs/cache/loader/VisualAssetLoaders";
import { PlayerModelLoader } from "../rs/config/player/PlayerModelLoader";
import { PlayerAppearance } from "../rs/config/player/PlayerAppearance";
import { NpcModelLoader } from "../rs/config/npctype/NpcModelLoader";
import { NpcType } from "../rs/config/npctype/NpcType";
import { compactSquareGeometry } from "../game/worker/MapSquareCache";
import { visualModelId } from "../common/cache/VisualObject";

// Authored old-format triangle, with a nonzero raw priority above the old 3-bit range.
function triangle(priority = 11): Int8Array {
    return Int8Array.from([0, 1, 3, 1, priority, 64, 65, 65, 16, 0, 74, 54, 54,
        0, 3, 0, 1, 0, 0, 255, 0, 0, 0, 0, 2, 0, 1, 0, 0, 0, 3]);
}

test("imported raw priorities survive the actual factory, mixed merge, lighting, animation copy and actor packing", () => {
    const original = ModelData.decode(triangle(2));
    const alias = visualModelId(1);
    const info: any = { name: "test", game: "oldschool", revision: 242, environment: "local", timestamp: "", size: 0 };
    const factory = withVisualAssets({ getModelLoader: () => ({ getModel: () => original }) } as any, info,
        { format: 1, target: { game: info.game, revision: info.revision, cacheName: info.name }, source: { name: "test", sha256: "test" },
            models: [{ id: 1, data: Buffer.from(triangle()).toString("base64") }], modelAliases: [[alias, 1]], sequences: [], frames: [], bases: [], textures: [] });
    const imported = factory.getModelLoader().getModel(alias)!;
    assert.deepEqual(Array.from(imported.faceDepthPriorities!), [11], "the production imported-model loader marks the original priority");
    assert.equal(factory.getModelLoader().getModel(1), original, "raw OSRS model ids cannot inherit a native payload used by another category");
    const merged = ModelData.merge([imported, original], 2);
    assert.deepEqual(Array.from(merged.faceDepthPriorities!), [11, -1], "fallback faces keep their original composition policy");
    const lit = merged.light({} as any, 64, 850, -30, -50, -30);
    const posed = Model.copyAnimated(lit, false, true);
    assert.deepEqual(Array.from(posed.faceDepthPriorities!), [11, -1]);
    posed.faceRenderLayers = Uint8Array.from([7, 7]);
    const scene = new SceneBuffer({} as any, new Map(), 6, true, true, false, NATIVE_ACTOR_VERTEX_STRIDE);
    scene.addModel(posed, getModelFaces(posed), undefined, false);
    const values = scene.indices.toArray().map(index => {
        const at = index * scene.vertexBuf.stride;
        const low = (scene.vertexBuf.view.getUint32(at + 8, true) >> 6) & 7;
        const extra = scene.vertexBuf.view.getUint32(at + 16, true);
        return { native: extra >>> 31, priority: low | ((extra >>> 27) & 8) };
    });
    assert.deepEqual(values.slice(0, 3), Array(3).fill({ native: 1, priority: 11 }));
    assert.deepEqual(values.slice(3), Array(3).fill({ native: 0, priority: 7 }));
    const player = new PlayerModelLoader({ load: () => ({ modelIds: [alias] }) } as any, {} as any,
        factory.getModelLoader(), {} as any);
    const body = player.buildStaticModel(new PlayerAppearance(0, [], [1, -1, -1, -1, -1, -1, -1]))!;
    assert.equal(body.faceRenderLayers![0], 11, "composition cannot replace native hair/limb priorities with layer 7");
    const npc = new NpcType(7, info); npc.modelIds = [alias];
    const npcs = new NpcModelLoader({ load: () => npc } as any, factory.getModelLoader(), {} as any, {} as any, {} as any, undefined, {} as any);
    const npcModel = npcs.getModel(npc, -1, -1)!;
    const staticFrame = new SceneBuffer({} as any, new Map(), 3, true, true, false, NATIVE_ACTOR_VERTEX_STRIDE);
    staticFrame.addModelAnimFrame(npcModel, false);
    const packedNpc = staticFrame.vertexBuf.byteArray();
    const padded = new Uint8Array(packedNpc.byteLength + 40); padded.set(packedNpc, 20);
    const square = { npcVertices: padded.subarray(20, 20 + packedNpc.byteLength) };
    assert.equal(compactSquareGeometry(square as any), true);
    assert.deepEqual(square.npcVertices, packedNpc, "cached static NPC compaction preserves the complete raw-priority word");
    for (const index of staticFrame.indices.toArray()) {
        const words = new DataView(square.npcVertices.buffer, square.npcVertices.byteOffset);
        const low = (words.getUint32(index * NATIVE_ACTOR_VERTEX_STRIDE + 8, true) >>> 6) & 7;
        const extra = words.getUint32(index * NATIVE_ACTOR_VERTEX_STRIDE + 16, true);
        assert.equal(extra >>> 31, 1); assert.equal(low | ((extra >>> 27) & 8), 11);
    }
});

test("the depth carrier preserves fractional coordinates and ordinary actor bytes", () => {
    const plain = new VertexBuffer(1, ACTOR_VERTEX_STRIDE, "actor"), native = new VertexBuffer(1, NATIVE_ACTOR_VERTEX_STRIDE, "actor");
    const args = [1.25, -2.5, 3.75, 1234, 255, 0, 0, -1, false, 7, true, 0x10203040] as const;
    plain.addVertex(...args); native.addVertex(...args, undefined, 0, false, false, false, 0, 0, 11);
    assert.deepEqual(plain.byteArray().subarray(0, 8), native.byteArray().subarray(0, 8));
    assert.equal(plain.view.getUint32(16, true) >>> 30, 0);
    assert.equal(native.view.getUint32(16, true) & 0x3fffffff, plain.view.getUint32(16, true));
    assert.equal(native.view.getUint32(16, true) >>> 30, 3);
    assert.throws(() => new VertexBuffer(1, NATIVE_ACTOR_VERTEX_STRIDE, "actor").addVertex(...args, undefined, 0, false, false, false, 0, 0, 16), /depth priority/);
});

function productionDepth(source: string): (clipZ: number, viewZ: number, priority: number, projectionTranslation: number) => number {
    const body = /hdpsProjectionDepth\([^]*?\{([^]*?)\n\}/.exec(source)![1]
        .replace(/\bfloat (\w+)\s*=/g, "const $1 =").replace(/\blet /g, "const ");
    return new Function("clipZ", "viewZ", "priority", "projectionTranslation", body) as any;
}

test("both production shader curves match the source projection matrix remap in model units", () => {
    for (const source of [HDPS_DEPTH_GLSL, HDPS_DEPTH_WGSL]) {
        const depth = productionDepth(source);
        for (const viewZ of [-1, -5, -20, -48]) for (const priority of [0, 1, 7, 11, 15]) {
            const projectionZ = -1.0002, translation = -0.2, clipZ = projectionZ * viewZ + translation;
            // Independent oracle changes the source matrix in native model units, then projects.
            const sourceScale = -priority / 8 * 1.5, sourceTranslation = translation * 128;
            let nativeZ = projectionZ, nativeTranslation = sourceTranslation;
            if (sourceScale !== 0) {
                const ratio = 6144 / (6144 + sourceScale);
                nativeZ += -((1 - ratio) ** 2) * sourceTranslation / sourceScale;
                nativeTranslation *= ratio ** 2;
            }
            const expected = (nativeZ * viewZ * 128 + nativeTranslation) / 128;
            assert.ok(Math.abs(depth(clipZ, viewZ, priority, translation) - expected) < 1e-12);
            assert.equal(depth(clipZ, viewZ, 0, translation), clipZ, "priority-zero native surfaces retain their real depth");
        }
        const front = 5, behind = front + 2 / 128;
        const project = (distance: number, priority: number) => depth(1.0002 * distance - 0.2, -distance, priority, -0.2) / distance;
        assert.ok(project(behind, 0) > project(front, 0), "a limb two model units behind clothing stays behind it");
        const formerLayer7 = behind - (7 * 0.015 + 0.01);
        assert.ok(project(formerLayer7, 0) < project(front, 0), "the former whole-limb pull put that hidden limb through the clothing");
    }
});
