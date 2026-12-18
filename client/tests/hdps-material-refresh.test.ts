import assert from "node:assert/strict";
import { test } from "node:test";
import { mat4 } from "gl-matrix";
import { HdpsWebGPUExtension } from "../game/plugins/hdps/src/HdpsWebGPU";
import type { HdpsMaterialColor } from "../game/plugins/hdps/src/HdpsMaterials";

test("WebGPU native tint follows late pack loads and atlas layer changes", () => {
    const uploads: Float32Array[] = [];
    const mipLevels: number[] = [];
    const device = { limits: { maxTextureArrayLayers: 256 }, createBuffer: () => ({ destroy() {} }),
        createTexture: (descriptor: GPUTextureDescriptor) => ({ label: descriptor.label, createView: () => ({}), destroy() {} }),
        createSampler: () => ({}), createBindGroupLayout: () => ({}),
        queue: { writeBuffer() {}, writeTexture(target: GPUImageCopyTexture, data: Float32Array) {
            if (target.texture.label === "HDPS material colours") uploads.push(new Float32Array(data));
            if (target.texture.label === "HDPS filtered native textures") mipLevels.push(target.mipLevel ?? 0);
        } } } as unknown as GPUDevice;
    const layers = new Map<number, number>();
    let rows: HdpsMaterialColor[] = [];
    const extension = new HdpsWebGPUExtension(() => true, () => ({ water: false, lighting: false, fog: false,
        ambient: 1, diffuse: 1, reverseDiffuse: 1, fogDensity: 1, bloom: false, smoothAnimations: true, smoothScenery: true }),
        { device, textureIdIndexMap: layers }, () => rows);
    assert.equal(extension.transparentWorldDepthWrite, false, "native translucent layers keep testing the opaque scene's depth");
    const renderer = { playerPosUni: [3211, 3425], osrsClient: { camera: { viewMatrix: mat4.create() },
        textureLoader: { isSd: () => true, getPixelsArgb: (_id: number, size: number) => new Int32Array(size * size).fill(0xff182838) },
        clientPlugins: { gpuSettings: () => undefined, hdEnabled: () => true } } } as any;
    assert.equal(uploads.length, 0, "constructing the extension does not reserve or upload a native atlas");
    rows = [{ id: 10250, color: { grayBlend: 0, brightness: 1 } }];
    layers.set(10250, 23);
    extension.beforeScene(renderer);
    assert.deepEqual(Array.from(uploads.at(-1)!.subarray(23 * 4, 23 * 4 + 4)), [2, 0, 1, 0]);
    assert.deepEqual(mipLevels, [0, 1, 2, 3, 4, 5, 6, 7]);
    extension.beforeScene(renderer);
    assert.equal(uploads.length, 1, "stable frames must not re-upload or allocate the lookup");
    assert.equal(mipLevels.length, 8, "stable frames leave the filtered texture layers in place");
    layers.set(10250, 47);
    extension.beforeScene(renderer);
    assert.equal(uploads.length, 2);
    assert.equal(uploads.at(-1)![23 * 4], 0, "old atlas locations must not retain another material's native tint");
    assert.equal(uploads.at(-1)![47 * 4], 2);
    extension.dispose();
});

test("WebGPU bloom retains stable bindings and releases its targets on toggle and resize", () => {
    let bloom = true, bindings = 0, bloomTargets = 0, freedTargets = 0, uniformWrites = 0;
    const device = {
        limits: { maxTextureArrayLayers: 256 },
        createBuffer: () => ({ destroy() {} }),
        createTexture(descriptor: GPUTextureDescriptor) {
            const isBloomTarget = descriptor.label?.startsWith("HDPS bloom target");
            if (isBloomTarget) bloomTargets++;
            return { createView: () => ({}), destroy() { if (isBloomTarget) freedTargets++; } };
        },
        createSampler: () => ({}),
        createBindGroupLayout: () => ({}),
        createPipelineLayout: () => ({}),
        createShaderModule: () => ({}),
        createRenderPipeline: () => ({}),
        createBindGroup() { bindings++; return {}; },
        queue: { writeBuffer() { uniformWrites++; }, writeTexture() {} },
    } as unknown as GPUDevice;
    const extension = new HdpsWebGPUExtension(() => true, () => ({ lighting: true, fog: true, ambient: 1,
        diffuse: 1, reverseDiffuse: 1, fogDensity: 1, bloom, smoothAnimations: true, smoothScenery: true }),
        { device, textureIdIndexMap: new Map() });
    const encoder = {
        beginRenderPass: () => ({ setPipeline() {}, setBindGroup() {}, draw() {}, end() {} }),
    } as unknown as GPUCommandEncoder;
    const renderer = { format: "bgra8unorm" } as Parameters<typeof extension.afterScene>[0];
    const frame = { colorTexture: { width: 640, height: 480 }, colorView: {} } as Parameters<typeof extension.afterScene>[2];
    extension.afterScene(renderer, encoder, frame);
    assert.deepEqual([bindings, bloomTargets, freedTargets, uniformWrites], [4, 2, 0, 1]);
    extension.afterScene(renderer, encoder, frame);
    assert.deepEqual([bindings, bloomTargets, freedTargets, uniformWrites], [4, 2, 0, 1]);
    extension.afterScene(renderer, encoder, { ...frame, colorView: {} as GPUTextureView });
    assert.deepEqual([bindings, bloomTargets, freedTargets, uniformWrites], [6, 2, 0, 1]);
    const resized = { ...frame, colorTexture: { width: 800, height: 600 } as GPUTexture, colorView: {} as GPUTextureView };
    extension.afterScene(renderer, encoder, resized);
    assert.deepEqual([bindings, bloomTargets, freedTargets, uniformWrites], [10, 4, 2, 1]);
    bloom = false;
    extension.afterScene(renderer, encoder, resized);
    assert.deepEqual([bindings, bloomTargets, freedTargets, uniformWrites], [11, 4, 4, 2]);
    extension.dispose();
    assert.equal(freedTargets, bloomTargets);
});
