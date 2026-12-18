import assert from "node:assert/strict";
import { test } from "node:test";
import { ModelData } from "../rs/model/ModelData";
import { Model } from "../rs/model/Model";
import { packNativeNormal, unpackNativeNormal } from "../rs/model/NativeModelLighting";
import { SceneBuffer, getModelFaces } from "../render/buffer/SceneBuffer";
import { getModelSignature, ModelHashBuffer } from "../render/buffer/ModelHashBuffer";
import { VertexBuffer } from "../render/buffer/VertexBuffer";
import { ACTOR_VERTEX_STRIDE, actorVertexStride, NATIVE_ACTOR_VERTEX_STRIDE, ACTOR_NATIVE_LAYOUT, ACTOR_NATIVE_NORMAL_OFFSET, ACTOR_NATIVE_AMBIENT_FLAGS_OFFSET,
    ACTOR_NATIVE_LIGHTING_VALID } from "../render/buffer/ActorNormals";

function triangle(ambient: number, contrast: number, flat = true, nativeLighting: "world" | "actor" | false = "world"): Model {
    const source = new ModelData();
    source.verticesCount = source.usedVertexCount = 3;
    source.faceCount = 1;
    source.verticesX = Int32Array.from([0, 128, 0]);
    source.verticesY = Int32Array.from([0, 0, -128]);
    source.verticesZ = Int32Array.from([0, 0, 0]);
    source.indices1 = Int32Array.of(0); source.indices2 = Int32Array.of(1); source.indices3 = Int32Array.of(2);
    source.faceRenderTypes = Int8Array.of(flat ? 1 : 0);
    source.faceColors = Uint16Array.of(0x3456);
    return source.light({} as any, ambient, contrast, -50, -10, -50, nativeLighting);
}

test("stock scenery packs three words and skips native lighting", () => {
    const stock = triangle(89, 893, true, false);
    const native = triangle(89, 893);
    assert.equal(stock.nativeLighting, undefined);
    const compact = new SceneBuffer({} as any, new Map(), 3);
    const wide = new SceneBuffer({} as any, new Map(), 3, false, false, true);
    compact.addModel(stock, getModelFaces(stock));
    wide.addModel(native, getModelFaces(native));
    assert.equal(compact.vertexBuf.byteArray().length, 3 * 12);
    assert.equal(wide.vertexBuf.byteArray().length, 3 * 20);
    assert.deepEqual(compact.indices, wide.indices);
    for (let i = 0; i < 3; i++) {
        assert.deepEqual(compact.vertexBuf.byteArray().subarray(i * 12, (i + 1) * 12),
            wide.vertexBuf.byteArray().subarray(i * 20, i * 20 + 12));
    }
});

test("native normals preserve smooth averages, flat contrast and non-unit magnitude", () => {
    for (const vector of [[0, 0, 0], [0.5, -0.25, 0.75], [-3.2, 0.4, 1.1]]) {
        const packed = packNativeNormal(...vector as [number, number, number]);
        assert.notEqual(packed, 0, "native zero normals must differ from missing normal data");
        unpackNativeNormal(packed).forEach((value, axis) => assert.ok(Math.abs(value - vector[axis]) < 0.01));
    }
    for (const vector of [[NaN, 0, 0], [0, Infinity, 0], [0, 0, -Infinity]]) {
        assert.equal(packNativeNormal(...vector as [number, number, number]), 0, "nonfinite inputs cannot claim valid native lighting");
    }
    const flat = triangle(89, 893), smooth = triangle(64, 768, false);
    assert.equal(flat.nativeLighting!.ambient[0], 89);
    const normal = unpackNativeNormal(flat.nativeLighting!.normals[0]);
    assert.ok(Math.abs(Math.hypot(...normal) - 256 * 3 / (893 + 446)) < 0.003,
        "Varrock fountain back faces must keep the source contrast-scaled flat normal");
    assert.ok(Math.abs(Math.hypot(...unpackNativeNormal(smooth.nativeLighting!.normals[0])) - 1) < 0.003);
});

test("static mesh lighting survives copies, merges, vertex reuse and persistent signatures", () => {
    const original = triangle(89, 893), other = triangle(64, 768);
    const copy = Model.copy(original);
    assert.deepEqual(copy.nativeLighting, original.nativeLighting);
    const combined = Model.merge([original, other], 2);
    assert.deepEqual(Array.from(combined.nativeLighting!.ambient), [89, 64]);
    const scene = new SceneBuffer({} as any, new Map(), 6, false, false, true);
    scene.addModel(combined, getModelFaces(combined));
    assert.equal(scene.vertexBuf.layout, "world");
    assert.equal(scene.vertexCount(), 6, "identical positions with different native lighting must stay distinct");
    for (let i = 0; i < scene.indices.length; i++) {
        const at = scene.indices.get(i) * scene.vertexBuf.stride;
        assert.equal(scene.vertexBuf.view.getUint32(at + 12, true) >>> 16, i < 3 ? 89 : 64);
        assert.equal(scene.vertexBuf.view.getUint32(at + 16, true), combined.nativeLighting!.normals[i]);
    }
    const hashes = new ModelHashBuffer(128);
    const signature = getModelSignature(hashes, original);
    original.nativeLighting!.normals[0] = packNativeNormal(0, -0.5, 0);
    assert.notEqual(getModelSignature(hashes, original), signature, "cached scene fragments must include native normals");
});

test("actor native corner lighting appends to the unchanged position and depth prefix", () => {
    const baseline = new VertexBuffer(1, NATIVE_ACTOR_VERTEX_STRIDE, "actor"), native = new VertexBuffer(3, NATIVE_ACTOR_VERTEX_STRIDE, "actor");
    const args = [1.25, -2.5, 3.75, 1234, 255, 0.5, 0.75, -1, true, 7, true, 0x12345678] as const;
    const normal = packNativeNormal(0.5, -0.25, 1.5), ambient = 89 | ACTOR_NATIVE_LIGHTING_VALID;
    baseline.addVertex(...args, undefined, 0, false, false, false, 0, 0, 11);
    const first = native.addVertex(...args, undefined, 0, false, false, false, 0, normal, 11, ambient);
    assert.deepEqual(native.byteArray().subarray(0, 20), baseline.byteArray().subarray(0, 20),
        "fractional position, source priority and legacy normal/HSL retain every original bit");
    assert.equal(native.view.getUint32(ACTOR_NATIVE_NORMAL_OFFSET, true), normal);
    assert.equal(native.view.getUint32(ACTOR_NATIVE_AMBIENT_FLAGS_OFFSET, true), ambient | ACTOR_NATIVE_LAYOUT);
    assert.equal(native.addVertex(...args, undefined, 0, false, false, false, 0, normal, 11, ambient), first);
    assert.notEqual(native.addVertex(...args, undefined, 0, false, false, false, 0, packNativeNormal(0, 0, 0), 11, ambient), first,
        "a coincident native corner with a different normal cannot reuse the vertex");
    assert.notEqual(native.addVertex(...args, undefined, 0, false, false, false, 0, normal, 11, 64 | ACTOR_NATIVE_LIGHTING_VALID), first,
        "a coincident native corner with different ambient cannot reuse the vertex");
    const world = new VertexBuffer(1, VertexBuffer.NATIVE_STRIDE);
    world.addVertex(...args, undefined, 0, false, false, false, 0, normal);
    assert.equal(world.stride, 20);
    assert.equal(world.view.getUint32(16, true), normal, "world normals remain in their 20-byte layout");
});

test("only imported actor corners carry native flags, including a valid zero normal", () => {
    const original = triangle(89, 893), ordinary = triangle(64, 768);
    original.faceDepthPriorities = Int8Array.of(0);
    original.nativeLighting!.normals.fill(packNativeNormal(0, 0, 0));
    original.nativeLighting!.normals[1] = 0;
    const mixed = Model.merge([original, ordinary], 2);
    const scene = new SceneBuffer({} as any, new Map(), 6, true, true, false, NATIVE_ACTOR_VERTEX_STRIDE);
    scene.addModel(mixed, getModelFaces(mixed), undefined, false);
    assert.equal(scene.vertexBuf.stride, NATIVE_ACTOR_VERTEX_STRIDE);
    for (let i = 0; i < scene.indices.length; i++) {
        const at = scene.indices.get(i) * NATIVE_ACTOR_VERTEX_STRIDE;
        const normal = scene.vertexBuf.view.getUint32(at + ACTOR_NATIVE_NORMAL_OFFSET, true);
        const flags = scene.vertexBuf.view.getUint32(at + ACTOR_NATIVE_AMBIENT_FLAGS_OFFSET, true);
        if (i < 3 && i !== 1) {
            assert.equal(flags, 89 | ACTOR_NATIVE_LIGHTING_VALID | ACTOR_NATIVE_LAYOUT);
            assert.notEqual(normal, 0);
            assert.deepEqual(unpackNativeNormal(normal), [0, 0, 0]);
        } else {
            assert.equal(flags, ACTOR_NATIVE_LAYOUT, "missing native corners and ordinary meshes retain fallback shading");
            assert.equal(normal, 0);
        }
    }
    const hashes = new ModelHashBuffer(128), signature = getModelSignature(hashes, mixed);
    mixed.faceDepthPriorities![0] = -1;
    assert.notEqual(getModelSignature(hashes, mixed), signature, "cached actor fragments include their native-source marker");
});

test("native actor lighting can follow a stock model's pose without changing priority", () => {
    const stock = triangle(89, 850, true, false);
    const hd = triangle(89, 850, true, "actor");
    const build = (rest: Model, mounted: boolean) => {
        const posed = Model.copyAnimated(rest, false, true);
        posed.rotate(512);
        const scene = new SceneBuffer({} as any, new Map(), 3, true, true, false, actorVertexStride(posed, mounted));
        scene.addModel(posed, getModelFaces(posed));
        return scene.vertexBuf;
    };
    const ordinary = build(stock, false), native = build(hd, true);
    assert.equal(ordinary.stride, ACTOR_VERTEX_STRIDE);
    assert.equal(native.stride, NATIVE_ACTOR_VERTEX_STRIDE);
    assert.deepEqual(build(hd, false).byteArray(), ordinary.byteArray(), "unmounted assets use compact fallback");
    assert.deepEqual(build(stock, true).byteArray(), ordinary.byteArray(), "a mount alone does not widen stock meshes");
    assert.equal(native.view.getUint32(ACTOR_NATIVE_AMBIENT_FLAGS_OFFSET, true), 89 | ACTOR_NATIVE_LIGHTING_VALID | ACTOR_NATIVE_LAYOUT);
    const [, , restZ] = unpackNativeNormal(hd.getNativeNormal(0, 0));
    const [posedX, posedY, posedZ] = unpackNativeNormal(native.view.getUint32(ACTOR_NATIVE_NORMAL_OFFSET, true));
    assert.deepEqual([posedX, posedY, posedZ], [restZ, 0, 0]);
    assert.deepEqual(native.byteArray().subarray(0, 20), ordinary.byteArray().subarray(0, 20));
});
