import assert from "node:assert/strict";

import { SceneryDrawBundle } from "../render/webgpu/SceneryDrawBundle";

/**
 * A scenery bundle keeps its command storage between frames and counts this frame's draws. A
 * frame with fewer draws than the last must draw only its own, never the stale tail, and a
 * bundle is recorded once its list repeats, as before.
 */
const recorded: number[][] = [];
let builds = 0;
let executions = 0;
const device = {
    createRenderBundleEncoder: () => {
        builds++;
        return { finish: () => ({}) };
    },
} as unknown as GPUDevice;
const pass = { executeBundles: () => { executions++; } } as unknown as GPURenderPassEncoder;
const pipeline = {} as GPURenderPipeline;
const descriptor = { colorFormats: [] } as unknown as GPURenderBundleEncoderDescriptor;
const encode = (_encoder: unknown, bundle: SceneryDrawBundle) => {
    const draws: number[] = [];
    for (let i = 0; i < bundle.count; i++) draws.push(bundle.commands[i]);
    recorded.push(draws);
};

const bundle = new SceneryDrawBundle();
// The renderer reuses one bindings array for every batch: the bundle must copy what it compares.
const bindings = [{}, {}, {}, {}] as unknown as GPUBindGroup[];
const frame = (draws: number[][]) => {
    recorded.length = 0;
    bundle.reset();
    for (const [a, b, c, d] of draws) bundle.add(a, b, c, d);
    bundle.draw(device, pass, pipeline, bindings, descriptor, encode);
    return recorded[0];
};

const three = [[0, 6, 1, 0], [256, 6, 1, 6], [512, 3, 1, 12]];
const two = [[0, 6, 1, 0], [256, 6, 1, 6]];
assert.deepEqual(frame(three), three.flat(), "a new list draws directly");
const storage = bundle.commands;
assert.deepEqual(frame(three), three.flat(), "a repeated list is recorded into a bundle");
assert.equal(builds, 1);
assert.equal(frame(three), undefined, "and replayed without encoding again");
assert.equal(executions, 2);

assert.deepEqual(frame(two), two.flat(), "a shorter list draws only its own commands");
assert.equal(bundle.commands, storage, "in the same storage");
assert.ok(bundle.commands.length >= 12, "which keeps its size for the next long frame");
assert.deepEqual(frame(two), two.flat(), "and is recorded once it repeats");
assert.equal(builds, 2);
assert.deepEqual(frame([[0, 6, 1, 0]]), [0, 6, 1, 0], "a single draw stays direct, as before");

// A changed binding in the reused array is seen, though the array is the same object.
frame(two);
frame(two);
assert.equal(frame(two), undefined, "two draws again: recorded, then replayed from the bundle");
bindings[2] = {} as GPUBindGroup;
assert.deepEqual(frame(two), two.flat(), "a new bind group in the reused array is drawn directly, not replayed");

// A list that differs only after the previous count is still a new list.
frame(two);
frame(two);
const before = builds;
assert.deepEqual(frame([[0, 6, 1, 0], [512, 6, 1, 6]]), [0, 6, 1, 0, 512, 6, 1, 6]);
assert.equal(builds, before, "a changed command is drawn directly, not replayed");

console.log("Scenery bundles reuse their command storage and draw only this frame's commands");
