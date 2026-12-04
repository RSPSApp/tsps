import assert from "node:assert/strict";

import { ModelData } from "../rs/model/ModelData";
import { Scene } from "../rs/scene/Scene";

// The native client walks the tiles once and, for each, merges its locs' normals with their
// neighbours and lights them straight away. A lit loc is no longer merged with, so a multi-tile
// loc lit from its first tile is skipped when a later tile's loc finds it among its neighbours:
// the pair was already merged from the large loc's side. Merging every tile before lighting any
// merges that pair twice and adds the neighbour's normal in twice.
function loc(): ModelData {
    const model = new ModelData();
    model.verticesCount = 3;
    model.usedVertexCount = 3;
    model.faceCount = 1;
    model.verticesX = Int32Array.from([0, 64, 0]);
    model.verticesY = Int32Array.from([0, -100, -100]);
    model.verticesZ = Int32Array.from([0, 0, 64]);
    model.indices1 = Int32Array.from([0]);
    model.indices2 = Int32Array.from([1]);
    model.indices3 = Int32Array.from([2]);
    model.faceColors = Uint16Array.from([64]);
    return model;
}

const scene = new Scene(1, 8, 8);
// A 3x1 loc from (1, 3) and a 1x1 loc at (2, 2): the small one sits beside the middle of the
// large one, and is reached later in the walk than the large loc's first tile.
const large = loc();
const small = loc();
assert.ok(scene.newLoc(0, 1, 3, 0, 3, 1, large, 0, 1n as any, 0));
assert.ok(scene.newLoc(0, 2, 2, 0, 1, 1, small, 0, 2n as any, 0));

const pairs: string[] = [];
const merge = ModelData.mergeNormals;
ModelData.mergeNormals = (a, b, ...rest) => {
    const name = (m: ModelData) => (m === large ? "large" : m === small ? "small" : "other");
    pairs.push(`${name(a)}>${name(b)}`);
    return merge.call(ModelData, a, b, ...rest);
};
try {
    scene.light({ isSd: () => false } as any, -50, -10, -50);
} finally {
    ModelData.mergeNormals = merge;
}

assert.deepEqual(pairs, ["large>small"], "the pair merges once, from the large loc's first tile");
for (const tile of [scene.tiles[0][1][3], scene.tiles[0][2][2]]) {
    assert.ok(!(tile.locs[0].entity instanceof ModelData), "both are lit");
}

console.log("loc-normals-native-order: ok");
