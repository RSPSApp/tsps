import assert from "node:assert/strict";
import fs from "node:fs";
import { test } from "node:test";
import { ACTOR_VERTEX_STRIDE, NATIVE_ACTOR_VERTEX_STRIDE, type ActorVertexStride } from "../render/buffer/ActorNormals";

require.extensions[".glsl"] = (module, file) => { module.exports = fs.readFileSync(file, "utf8"); };
for (const ext of [".png", ".jpg", ".webp"]) require.extensions[ext] = (module, file) => { module.exports = file; };
(globalThis as any).self = globalThis;
const { renderOpaqueActorPass } = require("../render/render/frame/render4");
const { WebGLNpcPoses } = require("../render/npc/WebGLNpcPoses");

const map = () => ({ renderPosX: 50, renderPosY: 50, timeLoaded: 1, borderSize: 6, heightMapTexture: {} });
function harness(entries: { map: any; dataOffset: number; key: string; worldView?: number }[]) {
    const uniforms = new Map<string, any>();
    const drawCall: any = {
        offsets: [0], numElements: [0], numInstances: [1],
        uniform(key: string, value: any) { uniforms.set(key, value); return this; },
        texture() { return this; },
    };
    const draws: { first: number; instances: number; transform: any }[] = [];
    let uploads = 0;
    const transform = {};
    const host: any = {
        mapManager: { visibleMapCount: 0 }, getRenderCullTile: () => ({ x: 3200, y: 3200 }),
        getFrameRenderDistanceTiles: () => 25, isMapWithinRenderDistance: () => true,
        unbatchedNpcRenderEntries: entries.map((entry, ecsId) => ({ ...entry, ecsId })),
        resolveUnbatchedNpcGeometry: (id: number) => ({ key: entries[id].key, npcTypeId: 1 }),
        uploadDynamicNpcGeometry: () => { uploads++; return 12; },
        dynamicNpcDrawCall: drawCall,
        osrsClient: { npcEcs: { getWorldViewId: (id: number) => entries[id].worldView ?? -1, getNpcTypeId: () => 1 } },
        getNpcModelYOffset: () => 10, getWorldEntityDeckHeight: () => 0,
        worldEntityAnimator: { getTransform: () => transform },
        dynamicNpcSingleDrawRange: [0, 0, 1],
        // NPC draws of the opaque pass blend (a fading NPC carries its fade as alpha).
        app: { enable() {}, disable() {} },
        draw(_call: any, ranges: any[]) {
            assert.equal(drawCall.numInstances[0], ranges[0][2], "the multi-draw backend must see the same instance count");
            draws.push({ first: uniforms.get("u_npcDataOffset"), instances: ranges[0][2], transform: uniforms.get("u_worldEntityTransform") });
        },
    };
    host.dynamicNpcSingleDrawRanges = [host.dynamicNpcSingleDrawRange];
    return { host, draws, drawCall, uploads: () => uploads, transform };
}

test("WebGL a contiguous identical NPC crowd shares geometry upload and instanced draw", () => {
    const square = map();
    const f = harness(Array.from({ length: 100 }, (_, dataOffset) => ({ map: square, dataOffset, key: "idle" })));
    renderOpaqueActorPass(f.host, 0, {});
    assert.equal(f.draws.length, 1);
    assert.equal(f.draws[0].first, 0);
    assert.equal(f.draws[0].instances, 100);
    assert.equal(f.uploads(), 1);
    assert.equal(f.host.dynamicNpcSingleDrawRange[2], 1, "shared alpha/depth range is restored");
    assert.equal(f.drawCall.numInstances[0], 1);
});

test("WebGL NPC instances stop at offset gaps, maps, deck transforms and geometry changes", () => {
    const a = map(), b = map();
    const f = harness([
        { map: a, dataOffset: 0, key: "a" }, { map: a, dataOffset: 1, key: "a" },
        { map: a, dataOffset: 4, key: "a" }, { map: b, dataOffset: 5, key: "a" },
        { map: b, dataOffset: 6, key: "a", worldView: 1 },
        { map: b, dataOffset: 7, key: "a", worldView: 2 },
        { map: b, dataOffset: 8, key: "b", worldView: 2 },
    ]);
    renderOpaqueActorPass(f.host, 0, {});
    assert.deepEqual(f.draws.map(draw => [draw.first, draw.instances]), [[0, 2], [4, 1], [5, 1], [6, 1], [7, 1], [8, 1]]);
    assert.equal(f.draws[3].transform, f.transform);
});

test("WebGL restores the shared instance count when drawing fails", () => {
    const square = map();
    const f = harness([{ map: square, dataOffset: 0, key: "a" }, { map: square, dataOffset: 1, key: "a" }]);
    f.host.draw = () => { throw new Error("draw failed"); };
    assert.throws(() => renderOpaqueActorPass(f.host, 0, {}), /draw failed/);
    assert.equal(f.host.dynamicNpcSingleDrawRange[2], 1);
    assert.equal(f.drawCall.numInstances[0], 1);
});

test("WebGL NPC rest meshes and exact coordinate rows are shared across actors and passes", () => {
    let allocated = 0, deleted = 0, revision = "native:1", bound: any;
    const writes: { texture: any; row: number; width: number }[] = [];
    const poseAttributes: { location: number; integer: boolean }[] = [];
    const restUploads: number[] = [];
    const disabledAttributes: number[] = [];
    const attributeDefaults: number[][] = [];
    const resource = () => ({ delete() { deleted++; }, id: ++allocated });
    const program = { samplers: { u_npcVertexPoses: 1, u_poseTexture: 2 } };
    const draw = () => ({ currentProgram: program, values: new Map(), textures: new Map(),
        uniform(name: string, value: any) { this.values.set(name, value); return this; },
        texture(name: string, value: any) { this.textures.set(name, value); return this; },
        uniformBlock() { return this; }, drawRanges() { return this; } });
    const gl = {
        MAX_TEXTURE_SIZE: 1,
        getParameter: () => 4096,
        texSubImage2D(_target: number, _level: number, _x: number, row: number, width: number) {
            writes.push({ texture: bound, row, width });
        },
        disableVertexAttribArray(location: number) { disabledAttributes.push(location); },
        vertexAttribI4ui(location: number, x: number, y: number, z: number, w: number) {
            attributeDefaults.push([location, x, y, z, w]);
        },
    };
    const app = { createTexture2D() { const texture = { ...resource(), currentUnit: 0, bind() { bound = texture; } }; return texture; },
        createInterleavedBuffer(stride: number, vertices: Uint8Array) {
            assert.equal(vertices.byteLength, stride * 3);
            restUploads.push(stride);
            return { ...resource(), itemSize: stride, gl };
        },
        createIndexBuffer: resource, createVertexBuffer: resource,
        createVertexArray() { return { ...resource(), vertexAttributeBuffer(location: number, _buffer: any, options: any) {
            if (location === 2 || location === 6) poseAttributes.push({ location, integer: options.integer });
            return this;
        }, indexBuffer() { return this; } }; },
        createDrawCall: draw };
    const host: any = { gl, app, osrsClient: {}, textureIdIndexMap: new Map(), npcProgram: program,
        textureArray: {}, textureMaterials: {}, sceneUniformBuffer: {}, dynamicNpcSingleDrawRange: [0, 0, 1],
        configureDrawCall(call: any) { gpu.bindTextures(call); return call; } };
    const gpu = new WebGLNpcPoses(host, { getContextKey: () => revision });
    const restMesh = (stride: ActorVertexStride) => ({
        key: `rest:${stride}`, stride,
        opaqueVertices: new Uint8Array(stride * 3), alphaVertices: new Uint8Array(stride * 3),
        opaqueIndices: Int32Array.of(0, 1, 2), alphaIndices: Int32Array.of(0, 1, 2),
        opaqueLabels: Uint32Array.of(1, 1, 1), alphaLabels: Uint32Array.of(1, 1, 1),
    });
    let mesh = restMesh(NATIVE_ACTOR_VERTEX_STRIDE);
    let pose: any;
    const select = (key: string) => {
        pose = { geometry: { ...mesh, key }, rest: mesh, matrices: new Float32Array(12), positions: new Float32Array(12),
            opaqueVertexIds: Uint32Array.of(0, 1, 2), alphaVertexIds: Uint32Array.of(0, 1, 2) };
        return gpu.resolve([1, 1, 0]);
    };
    (gpu as any).data.resolve = () => pose;
    const geometry = select("pose:1");
    assert.equal(gpu.upload(geometry, false), 3);
    const opaque = host.dynamicNpcDrawCall;
    assert.equal(opaque.values.get("u_npcVertexPose"), true);
    assert.equal(gpu.upload(geometry, true), 3);
    assert.equal(writes.length, 2, "matrix and exact coordinates upload once, shared by opaque and alpha");
    assert.equal(gpu.stats.meshUploads, 2);
    assert.deepEqual(restUploads, [NATIVE_ACTOR_VERTEX_STRIDE, NATIVE_ACTOR_VERTEX_STRIDE]);
    assert.deepEqual(disabledAttributes, []);
    assert.deepEqual(attributeDefaults, []);
    assert.deepEqual(poseAttributes, [{ location: 2, integer: false }, { location: 6, integer: false },
        { location: 2, integer: false }, { location: 6, integer: false }], "optional pose attributes match the float defaults on ordinary NPC/effect VAOs");
    assert.equal(gpu.upload(geometry, false), 3);
    assert.equal(host.dynamicNpcDrawCall, opaque);
    assert.equal(writes.length, 2, "warm actor/pass draws do not reupload coordinates");
    const next = select("pose:2");
    gpu.upload(next, false); gpu.upload(next, true);
    assert.equal(gpu.stats.meshUploads, 2, "another pose keeps both resident rest meshes");
    assert.equal(writes.length, 4);
    const baked = draw(); gpu.bindTextures(baked as any);
    assert.equal(baked.values.get("u_npcVertexPose"), false, "baked NPCs/effects never inherit the previous GPU pose mode");
    for (let i = 3; i <= 131; i++) gpu.upload(select(`pose:${i}`), false);
    assert.ok(writes.every(write => write.row >= 0 && write.row < 128 && write.width === 3), "row eviction only writes bounded active data");
    assert.equal(gpu.stats.meshUploads, 2, "texture row eviction cannot recreate a rest mesh");
    gpu.clear();
    assert.equal(deleted, allocated - 2, "animation invalidation retains the two textures bound by baked map draw calls");
    gpu.upload(select("after-clear"), false);
    revision = "stock";
    mesh = restMesh(ACTOR_VERTEX_STRIDE);
    const compact = select("after-unmount");
    assert.equal(gpu.upload(compact, false), 3);
    assert.equal(gpu.upload(compact, true), 3);
    assert.deepEqual(restUploads.slice(-2), [ACTOR_VERTEX_STRIDE, ACTOR_VERTEX_STRIDE]);
    assert.deepEqual(disabledAttributes, [4, 5, 4, 5]);
    assert.deepEqual(attributeDefaults, [
        [4, 0, 0, 0, 0], [5, 0, 0, 0, 0],
        [4, 0, 0, 0, 0], [5, 0, 0, 0, 0],
    ]);
    gpu.dispose();
    assert.equal(deleted, allocated, "all pose resources are released on renderer disposal");
});
