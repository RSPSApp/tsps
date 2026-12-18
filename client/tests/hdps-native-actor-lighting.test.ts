import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { mat3, mat4, vec3 } from "gl-matrix";
import { HDPS_ACTOR_NORMAL_GLSL, HDPS_NORMALS_WGSL } from "../game/plugins/hdps/src/HdpsNormals";
import { createHdpsProgram, HDPS_SCENE_SHADERS } from "../game/plugins/hdps/src/HdpsShader";
import { ACTOR_VERTEX_STRIDE, ACTOR_NATIVE_LAYOUT, NATIVE_ACTOR_VERTEX_STRIDE } from "../render/buffer/ActorNormals";
import { SceneBuffer, getModelFaces } from "../render/buffer/SceneBuffer";
import { LabelPose, LabelRig } from "../render/player/LabelPose";
import { Model } from "../rs/model/Model";
import { ModelData } from "../rs/model/ModelData";
import { packNativeNormal, unpackNativeNormal } from "../rs/model/NativeModelLighting";
import { SeqTransformType } from "../rs/model/seq/SeqTransformType";

function actor(native = true): Model {
    const data = new ModelData();
    data.verticesCount = data.usedVertexCount = 4; data.faceCount = 2;
    data.verticesX = Int32Array.from([0, 128, 0, 0]);
    data.verticesY = Int32Array.from([0, 0, 128, 0]);
    data.verticesZ = Int32Array.from([0, 0, 0, 128]);
    data.indices1 = Int32Array.of(0, 0); data.indices2 = Int32Array.of(1, 3); data.indices3 = Int32Array.of(2, 1);
    data.vertexSkins = Int32Array.of(0, 0, 1, 1);
    data.faceRenderTypes = Int8Array.of(1, 0); data.faceColors = Uint16Array.of(0x3456, 0x3456);
    if (native) data.faceDepthPriorities = Int8Array.of(11, 2);
    return data.light({} as any, 89, 850, -30, -50, -30);
}

function close(actual: readonly number[], expected: readonly number[], message: string, tolerance = 0.006): void {
    actual.forEach((value, axis) => assert.ok(Math.abs(value - expected[axis]) < tolerance,
        `${message}, axis ${axis}: ${value} vs ${expected[axis]}`));
}

/** Independent oracle using the library inverse-transpose and the desktop length restoration. */
function oracle(normal: readonly number[], linear: mat4): number[] {
    const matrix = mat3.create();
    if (!mat3.normalFromMat4(matrix, linear)) return [0, 0, 0];
    const posed = vec3.transformMat3(vec3.create(), normal as vec3, matrix);
    const length = vec3.length(posed);
    return length ? Array.from(vec3.scale(posed, posed, Math.hypot(...normal) / length)) : [0, 0, 0];
}

function labelMatrix(values: Float32Array, label: number): mat4 {
    const offset = label * 12;
    return mat4.fromValues(values[offset], values[offset + 4], values[offset + 8], 0,
        values[offset + 1], values[offset + 5], values[offset + 9], 0,
        values[offset + 2], values[offset + 6], values[offset + 10], 0,
        values[offset + 3], values[offset + 7], values[offset + 11], 1);
}

test("native actor upload retains flat/smooth corner strength, ambient, valid zero and base fallback", () => {
    const model = actor();
    model.nativeLighting!.normals[1] = packNativeNormal(0, 0, 0);
    const scene = new SceneBuffer({} as any, new Map(), 6, true, true, false, NATIVE_ACTOR_VERTEX_STRIDE);
    const faces = getModelFaces(model);
    scene.addModel(model, faces, undefined, false);
    assert.equal(scene.vertexBuf.stride, NATIVE_ACTOR_VERTEX_STRIDE);
    for (let face = 0; face < faces.length; face++) for (let corner = 0; corner < 3; corner++) {
        const at = scene.indices.get(face * 3 + corner) * NATIVE_ACTOR_VERTEX_STRIDE;
        assert.equal(scene.vertexBuf.view.getUint32(at + 20, true), model.getNativeNormal(faces[face].index, corner));
        assert.equal(scene.vertexBuf.view.getUint32(at + 24, true), 256 | 89 | ACTOR_NATIVE_LAYOUT);
        assert.equal(scene.vertexBuf.view.getUint32(at + 12, true) & 65535, 0x3456, "117 retains the raw HSL/oct carrier");
    }
    close(unpackNativeNormal(scene.vertexBuf.view.getUint32(scene.indices.get(0) * NATIVE_ACTOR_VERTEX_STRIDE + 20, true)),
        [0, 0, 256 * 3 / 1275], "flat source normal");
    const fallback = actor(false);
    fallback.rotate90(); fallback.scale(256, 128, 64);
    assert.equal(fallback.nativeLighting, undefined);
    const baseScene = new SceneBuffer({} as any, new Map(), 6, true);
    baseScene.addModel(fallback, getModelFaces(fallback));
    for (const index of baseScene.indices.toArray()) {
        assert.equal(baseScene.vertexBuf.view.getUint32(index * ACTOR_VERTEX_STRIDE + 20, true), 0);
        assert.equal(baseScene.vertexBuf.stride, ACTOR_VERTEX_STRIDE);
    }
});

test("CPU keyframe corner normals follow GPU label matrices under rotation, nonuniform scale and overlays", () => {
    for (const fractional of [false, true]) {
        const base = actor(), model = Model.copyAnimated(base, true, true);
        const pose = new LabelPose(LabelRig.of(base)!);
        if (fractional) { model.enableFractionalAnimation(); pose.enableFractionalAnimation(); }
        const operations: Array<[SeqTransformType, number[], number, number, number]> = [
            [SeqTransformType.ORIGIN, [0, 1], 4, -7, 9],
            [SeqTransformType.ROTATE, [0, 1], 17, 35, 11],
            [SeqTransformType.SCALE, [0], 256, 128, 64],
            [SeqTransformType.ROTATE, [0], 0, 19, 23],
            [SeqTransformType.SCALE, [1], 96, 192, 128],
            [SeqTransformType.TRANSLATE, [1], -10, 3, 7],
        ];
        for (const [type, labels, x, y, z] of operations) {
            model.transform0(type, labels, x, y, z, false);
            pose.transform0(type, labels, x, y, z);
        }
        const matrices = pose.finish(0, 0), labels = LabelRig.of(base)!.vertexLabelOf();
        for (let face = 0; face < base.faceCount; face++) for (let corner = 0; corner < 3; corner++) {
            const vertex = [base.indices1, base.indices2, base.indices3][corner][face];
            const expected = oracle(unpackNativeNormal(base.getNativeNormal(face, corner)), labelMatrix(matrices, labels[vertex]));
            close(unpackNativeNormal(model.getNativeNormal(face, corner)), expected, `label pose ${fractional}/${face}/${corner}`);
        }
        assert.deepEqual(base.nativeLighting!.normals, actor().nativeLighting!.normals, "cached rest metadata must not animate");
        const original = model.getNativeNormal(0, 0);
        const copy = Model.copyAnimated(model, true, true);
        copy.rotate90();
        assert.equal(model.getNativeNormal(0, 0), original, "copying a posed actor detaches its normal scratch");
        const merged = Model.merge([model, base], 2);
        for (let corner = 0; corner < 3; corner++) assert.equal(merged.getNativeNormal(0, corner), model.getNativeNormal(0, corner));
        const packed = new SceneBuffer({} as any, new Map(), 6, true, true, false, NATIVE_ACTOR_VERTEX_STRIDE);
        const faces = getModelFaces(model); packed.addModel(model, faces, undefined, false);
        for (let f = 0; f < faces.length; f++) for (let corner = 0; corner < 3; corner++) {
            const at = packed.indices.get(f * 3 + corner) * NATIVE_ACTOR_VERTEX_STRIDE;
            assert.equal(packed.vertexBuf.view.getUint32(at + 20, true), model.getNativeNormal(faces[f].index, corner), "CPU actor upload uses posed, not rest, native normals");
        }
    }
});

test("weighted skeletal normals use the skinning inverse-transpose and Model's coordinate basis", () => {
    const base = actor(), model = Model.copyAnimated(base, true, true);
    const bone0 = mat4.create(), bone1 = mat4.create();
    mat4.rotateX(bone0, bone0, 0.4); mat4.scale(bone0, bone0, [2, 1, 0.5]);
    mat4.rotateY(bone1, bone1, -0.7); mat4.scale(bone1, bone1, [0.8, 1.6, 1.2]);
    const weights = [64, 191];
    model.animMayaGroups = Array.from({ length: 4 }, () => [0, 1]);
    model.animMayaScales = Array.from({ length: 4 }, () => weights);
    model.transformSkeletal({ getBone: (id: number) => ({ getFinalMatrix: () => id === 0 ? bone0 : bone1 }) } as any, 0, 0);
    const weighted = mat4.create();
    for (let i = 0; i < 16; i++) weighted[i] = bone0[i] * weights[0] / 255 + bone1[i] * weights[1] / 255;
    const basis = mat4.fromScaling(mat4.create(), [1, -1, -1]);
    mat4.multiply(weighted, basis, weighted); mat4.multiply(weighted, weighted, basis);
    for (let face = 0; face < base.faceCount; face++) for (let corner = 0; corner < 3; corner++) {
        close(unpackNativeNormal(model.getNativeNormal(face, corner)), oracle(unpackNativeNormal(base.getNativeNormal(face, corner)), weighted), "weighted skeletal normal");
    }
});

function shaderTransform(source: string): (normal: number[], linear: number[][]) => number[] {
    let body = /hdpsTransformNativeNormal\([^]*?\{([^]*?)\n\}/.exec(source)![1];
    body = body.replace(/\b(?:float|vec3|let) (\w+)\s*=/g, "const $1 =")
        .replace(/vec3(?:<f32>)?\(0\.0\)/g, "[0, 0, 0]")
        .replace("mat3x3<f32>(cross(linear[1], linear[2]), cross(linear[2], linear[0]), cross(linear[0], linear[1]))", "[cross(linear[1], linear[2]), cross(linear[2], linear[0]), cross(linear[0], linear[1])]")
        .replace("transpose(inverse(linear)) * normal", "multiply(transpose(inverse(linear)), normal)")
        .replace("(cofactors * normal) / determinant", "scale(multiply(cofactors, normal), 1 / determinant)")
        .replace("return transformed * sqrt(magnitudeSquared / transformedSquared);", "return scale(transformed, Math.sqrt(magnitudeSquared / transformedSquared));")
        .replace(/\babs\(/g, "Math.abs(").replace(/\bisnan\(/g, "Number.isNaN(").replace(/\bisinf\(/g, "isInfinite(");
    const dot = (a: number[], b: number[]) => a.reduce((sum, value, i) => sum + value * b[i], 0);
    const cross = (a: number[], b: number[]) => Array.from(vec3.cross(vec3.create(), a as vec3, b as vec3));
    const multiply = (m: number[][], n: number[]) => [0, 1, 2].map(row => dot(m.map(col => col[row]), n));
    const transpose = (m: number[][]) => [0, 1, 2].map(row => m.map(col => col[row]));
    const inverse = (m: number[][]) => {
        const out = mat3.invert(mat3.create(), m.flat() as mat3)!;
        return [Array.from(out.slice(0, 3)), Array.from(out.slice(3, 6)), Array.from(out.slice(6, 9))];
    };
    return new Function("dot", "cross", "multiply", "scale", "transpose", "inverse", "determinant", "isInfinite", `return function(normal, linear) {${body}}`)(dot, cross, multiply,
        (vector: number[], factor: number) => vector.map(value => value * factor), transpose, inverse,
        (matrix: number[][]) => mat3.determinant(matrix.flat() as mat3), (value: number) => !Number.isFinite(value));
}

test("both production shader normal equations preserve source strength through pose, reflection and singular scale", () => {
    for (const source of [HDPS_ACTOR_NORMAL_GLSL, HDPS_NORMALS_WGSL]) {
        const transform = shaderTransform(source);
        for (const scale of [[2, 1, 0.5], [-2, 1, 0.5], [0, 1, 1]]) {
            const linear = mat4.create(); mat4.rotateY(linear, linear, 0.7); mat4.scale(linear, linear, scale as vec3);
            const columns = [Array.from(linear.slice(0, 3)), Array.from(linear.slice(4, 7)), Array.from(linear.slice(8, 11))];
            for (const normal of [[0.36, 0.48, 0], [0, 0, 0], [0, 0, 0.6039215686]]) {
                close(transform(normal, columns), oracle(normal, linear), "production shader normal", 0.000001);
            }
        }
    }
    const fragment = readFileSync(new URL("../render/shaders/player.frag.glsl", import.meta.url), "utf8");
    for (const actor of ["player", "npc"]) {
        const vertex = readFileSync(new URL(`../render/shaders/${actor}.vert.glsl`, import.meta.url), "utf8");
        const [hdps] = createHdpsProgram([vertex, fragment]);
        assert.match(hdps, /hdpsTransformNativeNormal\(hdpsNativeNormal\(a_nativeNormal\), linear\)/);
        assert.match(hdps, /transpose\(mat3\(rotationY\([^]*?\* g_skinLinear/);
        assert.match(hdps, /hdpsAmbientHsl\(hdpsHsl, ambient, false\)/);
    }
    assert.match(HDPS_SCENE_SHADERS.actor.declarations!, /hd\.u_hdInverseView \* actorU\.u_worldEntityTransform \* scene\.u_viewMatrix/);
    assert.match(HDPS_SCENE_SHADERS.actor.vertex!, /a_nativeAmbientFlags & 256u/);
    assert.match(HDPS_SCENE_SHADERS.actor.vertex!, /hdpsNativeActorWorldNormal\(hdpsNativeNormal\(a_nativeNormal\), actorRotation, poseLinear\)/);
});
