import assert from "node:assert/strict";
import { test } from "node:test";

import { LabelPose, LabelRig } from "../render/player/LabelPose";
import { Model } from "../rs/model/Model";
import { SeqTransformType as T } from "../rs/model/seq/SeqTransformType";

function sparseModel(): Model {
    const base = Object.assign(new Model(), {
        verticesCount: 6, usedVertexCount: 6,
        verticesX: new Int32Array([-96, 96, -40, 40, -16, 16]),
        verticesY: new Int32Array([0, 0, -96, -96, -200, -200]),
        verticesZ: new Int32Array([20, -20, 40, -40, 60, -60]),
        vertexLabels: Array.from({ length: 256 }, () => new Int32Array()),
        faceLabels: [],
    });
    base.vertexLabels[0] = new Int32Array([0, 1]);
    base.vertexLabels[207] = new Int32Array([2, 3]);
    base.vertexLabels[255] = new Int32Array([4, 5]);
    return base;
}

test("sparse source label255 gets a valid byte-sized GPU slot and preserves CPU transform semantics", () => {
    const base = sparseModel();
    const rig = LabelRig.of(base);
    assert.ok(rig, "256 source groups with only three populated groups fit in the GPU label texture");
    assert.equal(rig.labelCount, 3, "empty groups consume no GPU matrices");
    const slots = rig.vertexLabelOf();
    assert.deepEqual(Array.from(slots), [0, 0, 1, 1, 2, 2]);
    assert.deepEqual(Array.from(Uint8Array.from(slots, label => label + 1)), [1, 1, 2, 2, 3, 3],
        "source255 must not overflow to the shader's zero, which means unanimated");
    const cpu = Model.copyAnimated(base, false, true);
    cpu.enableFractionalAnimation();
    const gpu = new LabelPose(rig);
    gpu.enableFractionalAnimation();
    const operations: Array<[T, number[], number, number, number]> = [
        [T.ORIGIN, [0, 207, 255, 250], 3, -8, 5],
        [T.ROTATE, [207, 255], 13.25, 28.5, -7.75],
        [T.SCALE, [255], 160, 96, 192],
        [T.TRANSLATE, [0, 250], -12, 16, 8],
        [T.ORIGIN, [255], 0, 0, 0],
        [T.ROTATE, [255, 999], -11.5, 3.75, 24.25],
    ];
    // Model's origin is shared state, so complete each animation independently.
    for (const op of operations) cpu.transform0(...op, false);
    for (const op of operations) gpu.transform0(...op);
    const matrices = gpu.finish(0, 0);
    for (let vertex = 0; vertex < base.verticesCount; vertex++) {
        const offset = slots[vertex] * 12;
        const rest = [base.verticesX[vertex], base.verticesY[vertex], base.verticesZ[vertex]];
        [cpu.verticesX[vertex], cpu.verticesY[vertex], cpu.verticesZ[vertex]].forEach((expected, axis) => {
            const at = offset + axis * 4;
            const actual = matrices[at] * rest[0] + matrices[at + 1] * rest[1] +
                matrices[at + 2] * rest[2] + matrices[at + 3];
            assert.ok(Math.abs(actual - expected) < 0.0001, `${vertex}/${axis}: ${actual} vs ${expected}`);
        });
    }
    assert.equal(base.vertexLabels.length, 256, "GPU compaction never changes source skeleton indices");
    assert.deepEqual(Array.from(base.vertexLabels[255]), [4, 5]);
});

test("GPU label capacity counts populated groups and leaves alpha labels in source space", () => {
    const base = sparseModel();
    base.faceLabels = Array.from({ length: 256 }, () => new Int32Array());
    base.faceLabels[255] = new Int32Array([0]);
    base.faceAlphas = new Int8Array([0]);
    const rig = LabelRig.of(base)!;
    const gpu = new LabelPose(rig);
    gpu.transform0(T.ALPHA, [207], 1, 0, 0);
    assert.equal(gpu.needsCpu, false);
    gpu.transform0(T.ALPHA, [255], 1, 0, 0);
    assert.equal(gpu.needsCpu, true, "face animation still uses source labels rather than GPU slots");
    const full = Object.assign(new Model(), {
        verticesCount: 256, usedVertexCount: 256,
        verticesX: new Int32Array(256), verticesY: new Int32Array(256), verticesZ: new Int32Array(256),
        vertexLabels: Array.from({ length: 256 }, (_, label) => new Int32Array([label])),
    });
    assert.equal(LabelRig.of(full), undefined, "256 populated groups still require the CPU fallback");
    full.vertexLabels[42] = new Int32Array();
    const almostFull = LabelRig.of(full)!;
    assert.equal(almostFull.labelCount, 255);
    assert.equal(almostFull.vertexLabelOf()[255], 254, "the final GPU slot encodes as255 without overflow");
    assert.equal(almostFull.vertexLabelOf()[42], -1, "unlabelled vertices retain the shader's identity sentinel");
    assert.equal(LabelRig.of(Object.assign(new Model(), { vertexLabels: [] })), undefined);
    full.vertexLabels = [new Int32Array()];
    const ungrouped = LabelRig.of(full)!;
    assert.equal(ungrouped.labelCount, 1, "existing ungrouped rest meshes keep an unused identity row");
    assert.ok(ungrouped.vertexLabelOf().every(label => label === -1));
});
