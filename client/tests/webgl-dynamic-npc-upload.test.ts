import assert from "node:assert/strict";
import fs from "node:fs";
import { test } from "node:test";

require.extensions[".glsl"] = (module, file) => { module.exports = fs.readFileSync(file, "utf8"); };
for (const ext of [".png", ".jpg", ".webp"]) require.extensions[ext] = (module, file) => { module.exports = file; };
(globalThis as any).self = globalThis;

// Uploading a rigid NPC pose used to build its GPU buffers from the vertices, then upload the
// same vertices and indices again through data(). It also recreated the buffers (and VAO/draw
// call) for every larger pose, so warming up an area's NPC animations cost several spikes.
// The browser build's PicoGL shim exposes the constants as a named export.
const pico = require("picogl");
pico.PicoGL = pico;
const { uploadDynamicNpcGeometry } = require("../render/render/anim/npc2");

type BufferRecord = {
    kind: "vertex" | "index";
    createdWith: unknown;
    writes: Array<{ length: number; offset: number }>;
    deleted: boolean;
};

function harness() {
    const buffers: BufferRecord[] = [];
    const makeBuffer = (kind: BufferRecord["kind"], createdWith: unknown) => {
        const record: BufferRecord = { kind, createdWith, writes: [], deleted: false };
        const buffer = {
            data(data: ArrayBufferView, offset = 0) {
                record.writes.push({ length: data.byteLength, offset });
                return buffer;
            },
            delete() {
                record.deleted = true;
            },
        };
        buffers.push(record);
        return buffer;
    };
    const app = {
        createInterleavedBuffer(stride: number, data: unknown) {
            assert.equal(typeof data, "number", "buffers are allocated empty, then written once");
            assert.ok(Number(data) % stride === 0, "vertex capacity is stride aligned");
            return makeBuffer("vertex", data);
        },
        createIndexBuffer(type: unknown, itemSize: number, data: unknown) {
            assert.equal(itemSize, 3);
            assert.equal(typeof data, "number", "index buffers are allocated empty, then written once");
            assert.ok(Number(data) % 3 === 0, "index capacity is triangle aligned");
            return makeBuffer("index", data);
        },
        createVertexArray() {
            const array: any = {
                vertexAttributeBuffer() { return array; },
                indexBuffer() { return array; },
                delete() {},
            };
            return array;
        },
        createDrawCall() {
            const call: any = {
                uniformBlock() { return call; },
                drawRanges() { return call; },
                texture() { return call; },
            };
            return call;
        },
    };
    const host: any = {
        npcProgram: {},
        app,
        configureDrawCall: (call: any) => call,
        sceneUniformBuffer: {},
        dynamicNpcSingleDrawRange: [0, 0, 1],
    };
    return { host, buffers };
}

function geometry(key: string, vertices: number, indices: number) {
    return {
        key,
        opaqueVertices: new Uint8Array(vertices),
        opaqueIndices: new Int32Array(indices),
        alphaVertices: new Uint8Array(0),
        alphaIndices: new Int32Array(0),
    } as any;
}

test("dynamic NPC geometry is uploaded once per pose and buffer headroom avoids reallocation", () => {
    const { host, buffers } = harness();

    const first = geometry("pose-a", 72, 6);
    assert.equal(uploadDynamicNpcGeometry(host, first, false), 6);
    assert.deepEqual(buffers.map((b) => b.kind), ["vertex", "index"]);
    assert.equal(buffers[0].writes.length, 1, "created storage is not uploaded twice");
    assert.equal(buffers[1].writes.length, 1);
    assert.equal(buffers[0].writes[0].length, 72);
    assert.equal(buffers[1].writes[0].length, 24);
    assert.ok(Number(buffers[0].createdWith) >= 72, "vertex buffer keeps headroom");
    assert.ok(Number(buffers[1].createdWith) >= 6, "index buffer keeps headroom");

    // A slightly larger pose fits the reserved capacity: no new buffers, just one data update.
    const second = geometry("pose-b", 120, 9);
    assert.equal(uploadDynamicNpcGeometry(host, second, false), 9);
    assert.equal(buffers.length, 2, "headroom absorbs a larger pose without reallocation");
    assert.equal(buffers[0].writes.length, 2);
    assert.equal(buffers[1].writes.length, 2);
    assert.deepEqual(buffers[0].writes[1], { length: 120, offset: 0 });

    // Repeating the same pose does not re-upload it.
    assert.equal(uploadDynamicNpcGeometry(host, second, false), 9);
    assert.equal(buffers[0].writes.length, 2);
    assert.equal(buffers[1].writes.length, 2);

    // A much larger pose grows both buffers once, and the replacements receive one upload each.
    const third = geometry("pose-c", 24 * 8, 18);
    assert.equal(uploadDynamicNpcGeometry(host, third, false), 18);
    assert.equal(buffers.length, 4);
    assert.equal(buffers[0].deleted, true, "old vertex buffer released");
    assert.equal(buffers[1].deleted, true, "old index buffer released");
    assert.equal(buffers[2].writes.length, 1, "new vertex buffer written once");
    assert.equal(buffers[3].writes.length, 1, "new index buffer written once");
    assert.ok(Number(buffers[2].createdWith) >= 24 * 8);
    assert.ok(Number(buffers[3].createdWith) >= 18);
});

test("dynamic NPC geometry ignores poses without geometry", () => {
    const { host, buffers } = harness();
    assert.equal(uploadDynamicNpcGeometry(host, geometry("empty", 0, 0), false), 0);
    assert.equal(buffers.length, 0);
});
