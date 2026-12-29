// World-pass pipelines compile off the GPU thread: creating or selecting one must not call the
// synchronous `createRenderPipeline`, which holds every frame back until its shaders are built.
import assert from "node:assert/strict";
import { test } from "node:test";
import {
    createScenePipeline,
    scenePipelinesCompiled,
    WEBGPU_MSAA_SAMPLES,
    withSampleCount,
} from "../render/webgpu/multisample";
import { WorldResources } from "../render/webgpu/WorldResources";

type Pending = { descriptor: GPURenderPipelineDescriptor; resolve(): void; reject(): void };

function fakeDevice() {
    const sync: GPURenderPipelineDescriptor[] = [];
    const pending: Pending[] = [];
    const device = {
        createRenderPipeline(descriptor: GPURenderPipelineDescriptor) {
            sync.push(descriptor);
            return { label: descriptor.label, how: "sync", samples: descriptor.multisample?.count };
        },
        createRenderPipelineAsync(descriptor: GPURenderPipelineDescriptor) {
            return new Promise((resolve, reject) => {
                pending.push({
                    descriptor,
                    resolve: () => resolve({ label: descriptor.label, how: "async" }),
                    reject: () => reject(new Error("device lost")),
                });
            });
        },
    } as unknown as GPUDevice;
    return { device, sync, pending };
}

/** A background compile starts a turn after its handle is made. */
const flush = async () => { for (let i = 0; i < 5; i++) await Promise.resolve(); };

const descriptor = (label: string) =>
    ({ label, layout: "auto", vertex: {} } as unknown as GPURenderPipelineDescriptor);

test("a scene pipeline compiles in the background and is used once ready", async () => {
    const { device, sync, pending } = fakeDevice();
    const handle = createScenePipeline(device, descriptor("main"));
    await flush();
    assert.equal(sync.length, 0, "creating it builds nothing on the GPU thread");
    assert.equal(pending.length, 1);
    assert.equal(pending[0].descriptor.multisample?.count, 1);

    let compiled = false;
    const ready = scenePipelinesCompiled().then(() => { compiled = true; });
    await Promise.resolve();
    assert.equal(compiled, false, "not ready while the compile is pending");
    pending[0].resolve();
    await ready;

    const pipeline = withSampleCount(handle, 1) as unknown as { how: string };
    assert.equal(pipeline.how, "async");
    assert.equal(withSampleCount(handle, 1), pipeline);
    assert.equal(sync.length, 0, "the compiled pipeline is used as it is");

    const twin = withSampleCount(handle, WEBGPU_MSAA_SAMPLES);
    assert.notEqual(twin, pipeline);
    assert.equal(sync.length, 1, "only the multisampled twin is built on first use");
    assert.equal(sync[0].multisample?.count, WEBGPU_MSAA_SAMPLES);
    assert.equal(withSampleCount(handle, WEBGPU_MSAA_SAMPLES), twin);
});

test("a warmed pipeline has its multisampled twin compiled in the background", async () => {
    const { device, sync, pending } = fakeDevice();
    const handle = createScenePipeline(device, descriptor("extended"), true);
    await flush();
    pending[0].resolve();
    await scenePipelinesCompiled();
    assert.equal(pending.length, 2, "the twin follows, without holding the world back");
    assert.equal(pending[1].descriptor.multisample?.count, WEBGPU_MSAA_SAMPLES);
    pending[1].resolve();
    await flush();
    const twin = withSampleCount(handle, WEBGPU_MSAA_SAMPLES) as unknown as { how: string };
    assert.equal(twin.how, "async");
    assert.equal(sync.length, 0, "switching to multisampling builds nothing on the GPU thread");
});

test("a pipeline drawn before its compile finishes is built at once and kept", async () => {
    const { device, sync, pending } = fakeDevice();
    const handle = createScenePipeline(device, descriptor("early"));
    await flush();
    const early = withSampleCount(handle, 1) as unknown as { how: string };
    assert.equal(early.how, "sync");
    assert.equal(sync.length, 1);
    pending[0].resolve();
    await scenePipelinesCompiled();
    assert.equal(withSampleCount(handle, 1), early, "a bound pipeline is never swapped for the late one");
    assert.equal(sync.length, 1);
});

test("a failed background compile leaves the synchronous path", async () => {
    const { device, sync, pending } = fakeDevice();
    const handle = createScenePipeline(device, descriptor("lost"));
    await flush();
    const warnings: unknown[][] = [];
    const warn = console.warn;
    console.warn = (...args: unknown[]) => { warnings.push(args); };
    try {
        pending[0].reject();
        await scenePipelinesCompiled();
    } finally {
        console.warn = warn;
    }
    assert.equal(warnings.length, 1, "the failure is reported");
    assert.match(String(warnings[0][0]), /"lost"/);
    assert.equal(sync.length, 0);
    assert.equal((withSampleCount(handle, 1) as unknown as { how: string }).how, "sync");
});

test("scenePipelinesCompiled waits only for the pipelines created so far", async () => {
    const { device, pending } = fakeDevice();
    createScenePipeline(device, descriptor("startup"));
    const startup = scenePipelinesCompiled();
    createScenePipeline(device, descriptor("later"));
    await flush();
    pending[0].resolve();
    await startup;
    pending[1].resolve();
    await scenePipelinesCompiled();
});

test("pipelines of one shader compile one after another, others side by side", async () => {
    const { device, pending } = fakeDevice();
    const world = {} as GPUShaderModule;
    const actor = {} as GPUShaderModule;
    const of = (label: string, module: GPUShaderModule, entryPoint = "vs_main") =>
        ({ label, layout: "auto", vertex: { module, entryPoint }, fragment: { module, entryPoint: "fs_main", targets: [] } } as GPURenderPipelineDescriptor);
    createScenePipeline(device, of("world", world));
    const punch = createScenePipeline(device, of("world punch", world));
    createScenePipeline(device, of("actor", actor));
    createScenePipeline(device, of("world depth", world, "vs_depth"));
    await flush();
    assert.deepEqual(pending.map(p => p.descriptor.label), ["world", "actor", "world depth"],
        "the second pipeline of the same shader and entry points waits for the first");
    pending[0].reject();
    await flush();
    assert.deepEqual(pending.map(p => p.descriptor.label), ["world", "actor", "world depth", "world punch"],
        "and starts when it settles, failed or not");
    for (const p of pending.slice(1)) p.resolve();
    await scenePipelinesCompiled();
    assert.equal((withSampleCount(punch, 1) as unknown as { how: string }).how, "async");
});

test("a queued pipeline that was drawn meanwhile is not compiled a second time", async () => {
    const { device, sync, pending } = fakeDevice();
    const module = {} as GPUShaderModule;
    const of = (label: string) =>
        ({ label, layout: "auto", vertex: { module, entryPoint: "vs" }, fragment: { module, entryPoint: "fs", targets: [] } } as GPURenderPipelineDescriptor);
    createScenePipeline(device, of("first"));
    const second = createScenePipeline(device, of("second"));
    await flush();
    const drawn = withSampleCount(second, 1);
    pending[0].resolve();
    await scenePipelinesCompiled();
    assert.equal(pending.length, 1);
    assert.equal(sync.length, 1);
    assert.equal(withSampleCount(second, 1), drawn);
});

test("a handle made and drawn in one go is not compiled in the background as well", async () => {
    const { device, sync, pending } = fakeDevice();
    // The skybox and the editor grid make their pipeline in the draw that first needs it.
    const twin = withSampleCount(createScenePipeline(device, descriptor("skybox")), WEBGPU_MSAA_SAMPLES);
    const single = withSampleCount(createScenePipeline(device, descriptor("grid")), 1);
    await scenePipelinesCompiled();
    assert.equal(pending.length, 0);
    assert.deepEqual(sync.map(d => [d.label, d.multisample?.count]), [["skybox msaa", WEBGPU_MSAA_SAMPLES], ["grid", 1]]);
    assert.ok(twin && single);
});

test("other pipelines pass through withSampleCount", () => {
    const plain = {} as GPURenderPipeline;
    assert.equal(withSampleCount(plain, 1), plain);
    assert.equal(withSampleCount(plain, WEBGPU_MSAA_SAMPLES), plain);
});

test("selecting the frame's world pipelines builds none of them", () => {
    const { device, sync } = fakeDevice();
    const pair = (label: string) =>
        [createScenePipeline(device, descriptor(label)), createScenePipeline(device, descriptor(`${label} alpha`))];
    const world = Object.create(WorldResources.prototype) as WorldResources;
    Object.assign(world, {
        basePipelines: pair("base"), extendedPipelines: pair("extended"),
        basePunchPipelines: pair("punch"), extendedPunchPipelines: pair("extended punch"),
        depthPipelines: pair("depth"),
        compactPipelines: { base: pair("compact"), punch: pair("compact punch") },
        worldTextureBindGroup: {}, extensionTextureBindGroup: {},
    });
    // The renderer selects on every frame, the title screen's included.
    world.selectExtension(true, WEBGPU_MSAA_SAMPLES);
    world.selectExtension(false, 1);
    world.selectExtension(true, 1);
    assert.equal(sync.length, 0, "selection alone compiles nothing");

    const label = (pipeline: GPURenderPipeline | undefined) => pipeline?.label;
    assert.equal(label(world.opaquePipeline), "extended");
    assert.equal(label(world.alphaPipeline), "extended alpha");
    assert.equal(label(world.mapPipeline(16, false, false, true)), "extended punch");
    assert.equal(label(world.mapPipeline(16, true, true)), "depth alpha");
    assert.equal(label(world.mapPipeline(12, false)), "compact");
    assert.equal(sync.length, 5, "each pipeline is built by the draw that reads it");
    assert.equal(world.mapPipeline(16, false), world.opaquePipeline, "and reused afterwards");

    world.selectExtension(true, WEBGPU_MSAA_SAMPLES);
    assert.equal(label(world.opaquePipeline), "extended msaa");
    assert.equal(label(world.mapPipeline(16, true, true)), "depth alpha", "the depth pass stays single-sampled");
});
