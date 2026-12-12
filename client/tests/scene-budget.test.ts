import assert from "node:assert/strict";
import {
    chooseMsaaSamples,
    chooseWebGPUSampleCount,
    sceneTargetBytes,
} from "../game/performance/SceneBudget";

assert.equal(sceneTargetBytes(100, 100, 0), 100 * 100 * 12, "no-MSAA colour + depth + resolve");
assert.equal(sceneTargetBytes(100, 100, 4), 100 * 100 * 36, "4x colour/depth + resolve");

// 4 MP at 4x is about 137 MiB; 2x is about 76 MiB.
const fourMegapixels = 2_000 * 2_000;
assert.equal(chooseMsaaSamples(2_000, 2_000, 4, 150 << 20), 4);
assert.equal(chooseMsaaSamples(2_000, 2_000, 4, 100 << 20), 2, "drop to the largest level that fits");
assert.equal(chooseMsaaSamples(2_000, 2_000, 4, 50 << 20), 0, "never return a level that does not fit");
assert.equal(chooseMsaaSamples(2_000, 2_000, 0, 512 << 20), 0, "no MSAA stays off");
assert.equal(chooseMsaaSamples(2_000, 2_000, 2, 512 << 20), 2);

assert.equal(chooseWebGPUSampleCount(2_000, 2_000, 4, 150 << 20), 4);
assert.equal(chooseWebGPUSampleCount(2_000, 2_000, 4, 100 << 20), 1, "WebGPU falls back to one sample");
assert.equal(chooseWebGPUSampleCount(2_000, 2_000, 1, 512 << 20), 1);

assert.ok(sceneTargetBytes(2_000, 2_000, 4) > 0);
assert.ok(fourMegapixels > 0);

console.log("scene budget: MSAA levels fit the GPU pool, WebGPU falls back to one sample");
