// The renderer draws the world once its startup pipelines have compiled in the background, and
// after a limit regardless: a compile that never settles must not keep the world away for good.
import assert from "node:assert/strict";
import fs from "node:fs";
import { mock, test } from "node:test";

require.extensions[".glsl"] = (module, file) => { module.exports = fs.readFileSync(file, "utf8"); };
for (const ext of [".png", ".jpg", ".webp", ".svg", ".mp3", ".ogg"]) {
    require.extensions[ext] = (module, file) => { module.exports = file; };
}
(globalThis as any).self ??= globalThis;
(globalThis as any).window ??= globalThis;
const { WebGPURenderer } = require("../render/webgpu/WebGPURenderer");
const { WorldResources } = require("../render/webgpu/WorldResources");
const { createScenePipeline } = require("../render/webgpu/multisample");

/** Lets the promise chain of `initWorldResources` run; `setImmediate` is not mocked. */
const settle = () => new Promise<void>((resolve) => setImmediate(resolve));

/**
 * A renderer whose world creates one scene pipeline with a compile the test holds. Actor and
 * overlay init fail on the fake device, which `initWorldResources` survives, as in the client.
 */
async function startInit() {
    let compiled!: () => void;
    const device = {
        createRenderPipeline: () => ({}),
        createRenderPipelineAsync: () => new Promise<object>((resolve) => { compiled = () => resolve({}); }),
    };
    const world = { destroy() {} };
    const renderer = Object.create(WebGPURenderer.prototype);
    // Object.create skips the class field initialisers.
    Object.assign(renderer, { device, format: "bgra8unorm", osrsClient: { loadedCache: true }, scenePipelinesReady: false });
    const create = WorldResources.create;
    const error = console.error, warn = console.warn;
    WorldResources.create = async () => {
        createScenePipeline(device, { label: "startup", layout: "auto", vertex: {} });
        return world;
    };
    console.error = console.warn = () => {};
    try {
        void renderer.initWorldResources();
        await settle();
    } finally {
        WorldResources.create = create;
        console.error = error;
        console.warn = warn;
    }
    assert.equal(renderer.world, world);
    return { renderer, compiled: () => compiled() };
}

test("the world is drawn once the startup pipelines have compiled", async () => {
    mock.timers.enable({ apis: ["setTimeout"] });
    try {
        const { renderer, compiled } = await startInit();
        assert.equal(renderer.scenePipelinesReady, false, "not while the compile is pending");
        compiled();
        await settle();
        assert.equal(renderer.scenePipelinesReady, true);
    } finally {
        mock.timers.reset();
    }
});

test("a world replaced while its pipelines compiled is not marked ready", async () => {
    mock.timers.enable({ apis: ["setTimeout"] });
    try {
        const { renderer, compiled } = await startInit();
        renderer.world = { destroy() {} };
        compiled();
        await settle();
        mock.timers.tick(15_000);
        await settle();
        assert.equal(renderer.scenePipelinesReady, false);
    } finally {
        mock.timers.reset();
    }
});

test("after 15 seconds the world is drawn even if a compile never settles", async () => {
    mock.timers.enable({ apis: ["setTimeout"] });
    try {
        const { renderer, compiled } = await startInit();
        mock.timers.tick(14_999);
        await settle();
        assert.equal(renderer.scenePipelinesReady, false);
        mock.timers.tick(1);
        await settle();
        assert.equal(renderer.scenePipelinesReady, true);
        // Release the module's pending set for whatever runs after this test.
        compiled();
        await settle();
    } finally {
        mock.timers.reset();
    }
});
