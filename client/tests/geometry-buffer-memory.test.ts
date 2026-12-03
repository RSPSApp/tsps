import assert from "node:assert/strict";
import { test } from "node:test";

import { DataBuffer } from "../game/buffer/DataBuffer";
import { packTriangleCorners } from "../render/buffer/TriangleCorners";
import { VertexBuffer } from "../render/buffer/VertexBuffer";
import { ACTOR_VERTEX_STRIDE } from "../render/buffer/ActorNormals";
import { HD_TZHAAR_FACE_UV_TAG } from "../game/plugins/hd/HdTzHaarReskin";
import { SceneBuffer } from "../render/buffer/SceneBuffer";
import { buildLocGeometryData } from "../render/loader/SdMapDataLoader";
import { compactSquareGeometry } from "../game/worker/MapSquareCache";

test("exactly filling geometry capacity does not double its backing buffer", () => {
    const buffer = new DataBuffer(12, 1024);
    buffer.bytes.fill(0x6d);
    const original = buffer.bytes.buffer;
    buffer.offset = 1023;
    assert.equal(buffer.ensureSize(1), false);
    assert.equal(buffer.bytes.buffer, original);
    buffer.offset++;
    assert.equal(buffer.ensureSize(1), true);
    assert.equal(buffer.bytes.byteLength, 2 * 1024 * 12);
    assert.ok(buffer.bytes.subarray(0, 1024 * 12).every((byte) => byte === 0x6d));
});

test("exported loc geometry transfers only used vertex bytes with identical content", () => {
    const scene = new SceneBuffer({} as any, new Map(), 4096);
    const vertices = scene.vertexBuf;
    vertices.addVertex(1, 2, 3, 1234, 0, 0, 0, -1);
    vertices.addVertex(4, 5, 6, 4321, 0, 0, 0, -1);
    const expected = vertices.byteArray().slice();
    const geometry = buildLocGeometryData(scene);
    assert.deepEqual(geometry.vertices, expected);
    assert.equal(geometry.vertices.buffer.byteLength, geometry.vertices.byteLength);
    assert.ok(geometry.vertices.buffer.byteLength < vertices.bytes.buffer.byteLength);
    const transferred = structuredClone(geometry, { transfer: [geometry.vertices.buffer] });
    assert.deepEqual(transferred.vertices, expected);
    assert.equal(transferred.vertices.buffer.byteLength, expected.byteLength);
    assert.deepEqual(vertices.byteArray(), expected, "export leaves the reusable builder intact");
});

test("map loc output allocates authored material only for HD geometry", () => {
    const makeGeometry = (hd: boolean) => {
        const scene = new SceneBuffer({} as any, new Map(), 16, false, hd);
        for (const x of [1, 2, 3]) scene.vertexBuf.addVertex(x, 0, 0, 123, 255, 0, 0, -1,
            true, 0, false, 0, undefined, 0, false, false, false, 0x456789ab);
        return buildLocGeometryData(scene);
    };
    const stock = makeGeometry(false);
    const hd = makeGeometry(true);
    assert.equal(stock.vertices.byteLength, 3 * 12);
    assert.equal(hd.vertices.byteLength, 3 * 16);
    assert.equal(new DataView(hd.vertices.buffer).getUint32(12, true), 0x456789ab);
    for (let i = 0; i < 3; i++) {
        assert.deepEqual(stock.vertices.subarray(i * 12, i * 12 + 12), hd.vertices.subarray(i * 16, i * 16 + 12));
    }
});

test("old cached geometry sheds spare capacity once without changing its bytes", () => {
    const data = { vertices: new Uint8Array(32).subarray(0, 12),
        doorVertices: new Uint8Array(128).subarray(0, 0),
        npcVertices: new Uint8Array([1, 2, 3, 4]),
        loc: { vertices: new Uint8Array([9, 8, 7, 6, 5]).subarray(1, 4) },
    } as any;
    const expected = structuredClone(data), npc = data.npcVertices;
    assert.equal(compactSquareGeometry(data), true);
    assert.deepEqual(data, expected);
    assert.equal(data.vertices.buffer.byteLength, 12);
    assert.equal(data.doorVertices.buffer.byteLength, 0);
    assert.equal(data.loc.vertices.buffer.byteLength, 3);
    assert.equal(data.npcVertices, npc, "already compact arrays need no allocation");
    assert.equal(compactSquareGeometry(data), false);
});

test("wireframe remaps shared indexed corners without changing packed material bits or actor labels", () => {
    const stride = ACTOR_VERTEX_STRIDE;
    const buffer = new VertexBuffer(4, stride);
    for (let vertex = 0; vertex < 4; vertex++) {
        buffer.addVertex(vertex, -vertex, vertex, 0x1234, 255, 0, 0, -1, false, 1, true,
            0xabcdef, 0x01234, 0, false, false, true, 0xa5f67230 + vertex);
    }
    assert.equal(buffer.view.getUint32(0, true) & 0x600, HD_TZHAAR_FACE_UV_TAG);
    const vertices = buffer.byteArray();
    const indices = new Int32Array([0, 1, 2, 0, 2, 3, 3, 2, 1]);
    const labels = new Uint32Array([4, 5, 6, 7]);
    const remapped = packTriangleCorners(vertices, indices, stride, labels);
    assert.equal(remapped.indices.length, indices.length);
    for (let i = 0; i < indices.length; i++) {
        const source = indices[i];
        const target = remapped.indices[i];
        assert.deepEqual(remapped.vertices.subarray(target * stride, (target + 1) * stride),
            vertices.subarray(source * stride, (source + 1) * stride));
        assert.equal(remapped.labels?.[target], labels[source]);
    }
    for (let i = 0; i < remapped.indices.length; i += 3) {
        const corners = remapped.indices.subarray(i, i + 3).map(index => index % 3);
        assert.equal(new Set(corners).size, 3);
    }
    const packedAgain = packTriangleCorners(remapped.vertices, remapped.indices, stride, remapped.labels);
    assert.equal(packedAgain.vertices, remapped.vertices);
    assert.equal(packedAgain.indices, remapped.indices);
});
