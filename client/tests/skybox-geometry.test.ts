import assert from "node:assert/strict";

import { buildSkyboxGeometry } from "../render/SkyboxGeometry";
import { WebGPUSkybox } from "../render/webgpu/WebGPUSkybox";

// One flat face, one smooth face, one hidden by lighting (colour3 -2), one fully transparent.
const model = {
    faceCount: 4,
    indices1: Int32Array.of(0, 0, 0, 0),
    indices2: Int32Array.of(1, 1, 1, 1),
    indices3: Int32Array.of(2, 2, 2, 2),
    verticesX: [0, 128, 0],
    verticesY: [-256, 0, 0],
    verticesZ: [0, 0, 128],
    faceColors1: Int32Array.of(100, 100, 100, 100),
    faceColors2: Int32Array.of(0, 200, 0, 0),
    faceColors3: Int32Array.of(-1, 300, -2, 0),
    faceAlphas: Int8Array.of(0, 128 - 256, 0, -1),
};
const geometry = buildSkyboxGeometry(model);
assert.equal(geometry.vertexCount, 6);
// Positions stay in model units; the shader divides by 128 around the camera.
assert.deepEqual(Array.from(geometry.positions.slice(0, 9)), [0, -256, 0, 128, 0, 0, 0, 0, 128]);
// A flat face repeats colour1 at every corner and is opaque.
assert.deepEqual(Array.from(geometry.colors.slice(0, 4)), Array.from(geometry.colors.slice(8, 12)));
assert.equal(geometry.colors[3], 1);
// Alpha byte 128 is about half transparent.
assert.ok(Math.abs(geometry.colors[12 + 3] - (1 - 128 / 255)) < 1e-6);

const pipelines: GPURenderPipelineDescriptor[] = [];
const removed: string[] = [];
const lit: number[] = [];
const requestedModels: number[] = [];
const drawn: number[] = [];
const uniforms: number[] = [];
let available = false;
const device = {
    createBuffer: ({ label }: GPUBufferDescriptor) => ({ destroy: () => removed.push(label!) }),
    createBindGroupLayout: () => ({}),
    createBindGroup: () => ({}),
    createPipelineLayout: () => ({}),
    createShaderModule: () => ({}),
    createRenderPipeline: (descriptor: GPURenderPipelineDescriptor) => { pipelines.push(descriptor); return {}; },
    queue: {
        writeBuffer: (_buffer: unknown, _offset: number, data: Float32Array) => {
            if (data.length === 20) uniforms.splice(0, uniforms.length, ...data.slice(16, 19));
        },
    },
} as unknown as GPUDevice;
const skybox = new WebGPUSkybox(device, () => ({
    textureLoader: {} as any,
    modelLoader: {
        getModel(id: number) {
            requestedModels.push(id);
            if (!available) return undefined;
            return { light: (_textures: unknown, ...args: number[]) => { lit.push(...args); return model; } } as any;
        },
    },
}));
const pass = {
    setPipeline() {}, setBindGroup() {}, setVertexBuffer() {}, draw: (count: number) => drawn.push(count),
} as unknown as GPURenderPassEncoder;
const camera = {
    viewProjMatrix: Float32Array.of(1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1),
    getPosX: () => 3200, getPosY: () => -5, getPosZ: () => 3400,
} as any;
skybox.setModel(61359);
skybox.draw(pass, camera, "bgra8unorm", 1, false);
assert.deepEqual(drawn, [], "Wait for the streamed cache model without drawing stale geometry");
available = true;
skybox.draw(pass, camera, "bgra8unorm", 1, false);
skybox.draw(pass, camera, "rgba16float", 4, true);
assert.deepEqual(requestedModels, [61359, 61359], "Keep the full model id and build only once after the retry");
assert.deepEqual(lit, [64, 768, -50, -10, -50], "Use the same light as the WebGL model");
assert.deepEqual(drawn, [6, 6]);
assert.deepEqual(uniforms, [3200, -5, 3400], "Center the cache model on the current camera");
assert.deepEqual(pipelines.map(pipeline => [
    pipeline.fragment?.entryPoint, pipeline.multisample?.count, pipeline.depthStencil?.depthWriteEnabled,
]), [
    // The HDR pass is only drawn multisampled here, so its single-sampled pipeline is never built.
    ["fs_skybox", 1, false], ["fs_hdrSkybox", 4, false],
], "SD and HDR pipelines keep alpha blending and never write world depth");
skybox.setModel(-1);
skybox.draw(pass, camera, "bgra8unorm", 1, false);
assert.deepEqual(removed, ["scripted skybox positions", "scripted skybox colors"]);
assert.deepEqual(drawn, [6, 6], "The signed clear value stops drawing immediately");
skybox.dispose();
assert.equal(removed.at(-1), "scripted skybox uniforms");
console.log("skybox geometry: ok");
