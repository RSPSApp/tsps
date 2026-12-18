import assert from "node:assert/strict";
import { test } from "node:test";
import { VertexArray } from "picogl/build/module/vertex-array.js";
import { GL } from "picogl/build/module/constants.js";
import { ACTOR_VERTEX_STRIDE, ACTOR_NATIVE_LIGHTING_VALID, ACTOR_NATIVE_LAYOUT, NATIVE_ACTOR_VERTEX_STRIDE } from "../render/buffer/ActorNormals";
import { VertexBuffer } from "../render/buffer/VertexBuffer";

(globalThis as any).self ??= globalThis;

function fixture() {
    type Buffer = { bytes: Uint8Array; deleted: boolean; buffer: object; byteLength: number;
        gl: typeof gl; type: number; integer: boolean; itemSize: number; numColumns: number; numItems: number; delete(): void };
    type Pointer = { buffer: Buffer; size: number; stride: number; offset: number; integer: boolean };
    const state = { vertexArray: null as any };
    const pointers = new Map<object, Map<number, Pointer>>();
    const buffers = new Map<object, Buffer>();
    const constants = new Map<number, number>();
    let currentArray: object, currentBuffer: Buffer;
    const pointer = (location: number, size: number, stride: number, offset: number, integer: boolean) => {
        const attributes = pointers.get(currentArray) ?? new Map<number, Pointer>();
        attributes.set(location, { buffer: currentBuffer, size, stride, offset, integer });
        pointers.set(currentArray, attributes);
    };
    const gl = { createVertexArray: () => ({}), bindVertexArray(handle: object) { currentArray = handle; },
        bindBuffer(_target: number, handle: object) { currentBuffer = buffers.get(handle)!; },
        enableVertexAttribArray() {}, vertexAttribDivisor() {}, deleteVertexArray() {},
        disableVertexAttribArray(location: number) { pointers.get(currentArray)?.delete(location); },
        vertexAttribI4ui(location: number, x: number) { constants.set(location, x); },
        vertexAttribIPointer(location: number, size: number, type: number, stride: number, offset: number) {
            assert.equal(type, GL.UNSIGNED_INT);
            pointer(location, size, stride, offset, true);
        },
        vertexAttribPointer(location: number, size: number, _type: number, _normalized: boolean, stride: number, offset: number) {
            pointer(location, size, stride, offset, false);
        },
    };
    const buffer = (stride: number, data: Uint8Array | number) => {
        const bytes = typeof data === "number" ? new Uint8Array(data) : data;
        const handle = {};
        const value: Buffer = { bytes, buffer: handle, byteLength: bytes.byteLength, deleted: false,
            gl, type: GL.UNSIGNED_INT, integer: true, itemSize: stride, numColumns: 1, numItems: bytes.byteLength / stride,
            delete() { this.deleted = true; } };
        buffers.set(handle, value);
        return value;
    };
    const app = { createVertexArray: () => new VertexArray(gl, state),
        createInterleavedBuffer: buffer,
        createDrawCall: () => ({ uniformBlock() { return this; }, uniform() { return this; }, texture() { return this; } }),
    };
    const attributes = (array: any) => pointers.get(array.vertexArray)!;
    return { app, buffer, attributes, constants };
}

test("PicoGL actor integer attributes read native lighting without changing the first twenty bytes", async () => {
    const { bindActorVertexBuffer } = await import("../render/ActorVertexArray");
    const packed = new VertexBuffer(2, NATIVE_ACTOR_VERTEX_STRIDE, "actor");
    const values = [[0x11223344, 173 | ACTOR_NATIVE_LIGHTING_VALID], [0x55667788, 41 | ACTOR_NATIVE_LIGHTING_VALID]];
    for (const [normal, ambient] of values) packed.addVertex(1.25, -2.5, 3.75, 1234, 255, 0, 0, -1,
        false, 11, false, 0xabc, undefined, 0, false, false, false, 0xfedcba98, normal, 11, ambient);
    const bytes = packed.byteArray();
    const f = fixture(), buffer = f.buffer(NATIVE_ACTOR_VERTEX_STRIDE, bytes), array = f.app.createVertexArray();
    bindActorVertexBuffer(array as any, buffer as any);
    const attributes = f.attributes(array);
    const read = (location: number, vertex: number) => {
        const entry = attributes.get(location)!;
        assert.equal(entry.integer, true);
        assert.equal(entry.stride, NATIVE_ACTOR_VERTEX_STRIDE);
        return new DataView(entry.buffer.bytes.buffer, entry.buffer.bytes.byteOffset).getUint32(vertex * entry.stride + entry.offset, true);
    };
    for (let i = 0; i < values.length; i++) {
        assert.equal(read(VertexBuffer.AUTHORED_MATERIAL_LOCATION, i), 0xfedcba98);
        assert.equal(read(4, i), values[i][0]);
        assert.equal(read(5, i), values[i][1] | ACTOR_NATIVE_LAYOUT);
        assert.equal(read(3, i) >>> 30, 3, "fraction word still contains native depth priority flags");
        assert.equal(read(0, i), new DataView(bytes.buffer, bytes.byteOffset).getUint32(i * NATIVE_ACTOR_VERTEX_STRIDE, true));
    }
    assert.equal(attributes.get(0)!.size, 4);
    assert.equal(array.numElements, 2);

    const compact = new VertexBuffer(2, ACTOR_VERTEX_STRIDE, "actor");
    compact.addVertex(1, 2, 3, 4000, 255, 0, 0, -1, false, 0, false, 0xabc,
        undefined, 0xc0000000, false, false, false, 0xfedcba98);
    bindActorVertexBuffer(array as any, f.buffer(ACTOR_VERTEX_STRIDE, compact.byteArray()) as any);
    assert.deepEqual([...f.attributes(array).keys()].sort(), [0, 3, 7]);
    assert.deepEqual([...f.constants], [[4, 0], [5, 0]]);
    assert.equal(f.attributes(array).get(7)!.offset, 20);
    assert.equal(compact.view.getUint32(20, true), 0xfedcba98);
    assert.equal(compact.view.getUint32(16, true) >>> 30, 3, "main's 117 HD face flags keep their position");
});

test("growing either player vertex buffer rebinds every actor attribute before releasing old storage", async () => {
    const { bindActorVertexBuffer } = await import("../render/ActorVertexArray");
    const { PlayerRenderer } = await import("../render/player/PlayerRenderer");
    const f = fixture();
    const renderer: any = { app: f.app, playerProgram: {}, sceneUniformBuffer: {}, textureArray: {}, textureMaterials: {} };
    const player = new PlayerRenderer(renderer) as any;
    for (const alpha of [false, true]) {
        const suffix = alpha ? "Alpha" : "";
        const old = f.buffer(NATIVE_ACTOR_VERTEX_STRIDE, NATIVE_ACTOR_VERTEX_STRIDE), array = f.app.createVertexArray();
        bindActorVertexBuffer(array as any, old as any);
        old.delete = () => {
            for (const location of [0, 3, 4, 5, VertexBuffer.AUTHORED_MATERIAL_LOCATION]) assert.notEqual(f.attributes(array).get(location)!.buffer, old,
                `attribute ${location} must move before its old storage is released`);
            old.deleted = true;
        };
        renderer[`playerVertexArray${suffix}`] = array;
        renderer[`playerInterleavedBuffer${suffix}`] = old;
        renderer[`playerIndexBuffer${suffix}`] = { byteLength: 12 };
        const grow = alpha ? "ensurePlayerGpuCapacityAlpha" : "ensurePlayerGpuCapacity";
        player[grow](new Uint8Array(NATIVE_ACTOR_VERTEX_STRIDE * 3), new Int32Array(3), NATIVE_ACTOR_VERTEX_STRIDE);
        const replacement = renderer[`playerInterleavedBuffer${suffix}`];
        assert.notEqual(replacement, old);
        assert.equal(replacement.byteLength % NATIVE_ACTOR_VERTEX_STRIDE, 0);
        assert.equal(old.deleted, true);
        for (const location of [0, 3, 4, 5, VertexBuffer.AUTHORED_MATERIAL_LOCATION]) {
            const pointer = f.attributes(array).get(location)!;
            assert.equal(pointer.buffer, replacement, `attribute ${location} must not retain deleted storage`);
            assert.equal(pointer.stride, NATIVE_ACTOR_VERTEX_STRIDE);
        }
        player[grow](new Uint8Array(NATIVE_ACTOR_VERTEX_STRIDE * 3), new Int32Array(3), NATIVE_ACTOR_VERTEX_STRIDE);
        assert.equal(renderer[`playerInterleavedBuffer${suffix}`], replacement, "stable sizes reuse the complete layout");
        player[grow](new Uint8Array(ACTOR_VERTEX_STRIDE), new Int32Array(3), ACTOR_VERTEX_STRIDE);
        assert.notEqual(renderer[`playerInterleavedBuffer${suffix}`], replacement,
            "unmount replaces storage with the compact layout even when it fits");
        assert.deepEqual([...f.attributes(array).keys()].sort(), [0, 3, 7]);
    }
});
