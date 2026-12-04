import assert from "node:assert/strict";
import { ModelData } from "../rs/model/ModelData";

function triangle(yOffset: number): ModelData {
    const model = new ModelData();
    model.verticesCount = 3;
    model.usedVertexCount = 3;
    model.faceCount = 1;

    model.verticesX = Int32Array.from([0, 128, 0]);
    model.verticesY = Int32Array.from([yOffset, -240 + yOffset, -240 + yOffset]);
    model.verticesZ = Int32Array.from([0, 0, 128]);

    model.indices1 = Int32Array.from([0]);
    model.indices2 = Int32Array.from([1]);
    model.indices3 = Int32Array.from([2]);
    model.faceColors = Uint16Array.from([0]);

    return model;
}

// The native client merges two locs' normals only where their vertices coincide exactly (x, y and
// z as integers). A vertex one unit off vertically is a different point and is left alone.
const same = triangle(0);
const base = triangle(0);
ModelData.mergeNormals(same, base, 0, 0, 0, true);

assert.equal(same.mergedNormals?.filter(Boolean).length, 3);
assert.equal(base.mergedNormals?.filter(Boolean).length, 3);
assert.equal(same.faceRenderTypes?.[0], 2);
assert.equal(base.faceRenderTypes?.[0], 2);

// The height offset between the two tiles is taken off first, as natively.
const raised = triangle(40);
const ground = triangle(0);
ModelData.mergeNormals(raised, ground, 0, 40, 0, true);
assert.equal(raised.mergedNormals?.filter(Boolean).length, 3);

for (const offset of [1, 2, -1, 3]) {
    const shifted = triangle(offset);
    const comparison = triangle(0);
    ModelData.mergeNormals(shifted, comparison, 0, 0, 0, true);
    assert.equal(shifted.mergedNormals, undefined, `${offset} unit(s) off is not the same vertex`);
    assert.equal(comparison.mergedNormals, undefined);
    assert.equal(shifted.faceRenderTypes, undefined);
    assert.equal(comparison.faceRenderTypes, undefined);
}

console.log("model merge-normal exact vertex check passed");
