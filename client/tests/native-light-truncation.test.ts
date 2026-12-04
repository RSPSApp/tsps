import assert from "node:assert/strict";

import { ModelData } from "../rs/model/ModelData";
import { Scene } from "../rs/scene/Scene";

// The native client divides in integers and then adds the base light: on a face turned away
// from the light the quotient is negative and truncates toward zero. Adding the base first and
// truncating the sum is one unit darker (96 - 12.02 is 83; 96 + -12 is 84).

// Flat ground: normal (0, 256, 0), light (-50, -10, -50), magnitude 71 * 768 >> 8 = 213.
const scene = new Scene(4, 8, 8);
const lights = scene.calculateTileLights(0, true);
assert.equal(lights[3][3], 84, "a flat tile is lit 96 + trunc(-2560 / 213)");

function flatTriangle(flip: boolean): ModelData {
    const model = new ModelData();
    model.verticesCount = 3;
    model.usedVertexCount = 3;
    model.faceCount = 1;
    model.verticesX = Int32Array.from([0, 128, 0]);
    model.verticesY = Int32Array.from([0, 0, 0]);
    model.verticesZ = Int32Array.from([0, 0, 128]);
    model.indices1 = Int32Array.from([0]);
    model.indices2 = Int32Array.from([flip ? 2 : 1]);
    model.indices3 = Int32Array.from([flip ? 1 : 2]);
    model.faceColors = Uint16Array.from([127]);
    return model;
}

const textureLoader = { isSd: () => false } as any;
const lightness = [false, true].map((flip) => {
    const model = flatTriangle(flip).light(textureLoader, 64, 768, -50, -10, -50);
    return model.faceColors1[0] >> 17;
});
// One winding faces the light (64 + 12), the other away from it (64 - 12, not 51).
assert.deepEqual(lightness.sort(), [52, 76]);

console.log("native-light-truncation: ok");
