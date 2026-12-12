import assert from "node:assert/strict";
import { test } from "node:test";
import { mat4 } from "gl-matrix";
import { HdpsSkyResources } from "../game/plugins/hdps/src/HdpsSkyResources";
import { HdpsSkyWebGPU } from "../game/plugins/hdps/src/HdpsSkyWebGPU";
import { HdpsSkyWebGL } from "../game/plugins/hdps/src/HdpsSkyWebGL";
import { HdpsSkyFrameState } from "../game/plugins/hdps/src/HdpsSkyFrame";
import { createHdpsServerSky } from "../game/plugins/hdps/src/HdpsSkyServer";
import { writeHdpsSkyUniforms } from "../game/plugins/hdps/src/HdpsSkyDraw";
import { HDOS_ENVIRONMENT_DEFAULTS } from "../game/plugins/hdps/src/HdpsEnvironmentDefaults";
import { ClientPluginManager } from "../game/plugins/ClientPluginManager";
import { GroupMissingError } from "../rs/cache/js5/GroupMissingError";

const native = { ...HDOS_ENVIRONMENT_DEFAULTS, regionId: 0 };
const vertices = new Float32Array([0, 0, 0, 0, 0, 6000, 10971, 1, 128, 0, 0, 1, 0, 6000, 10971, 1, 0, 128, 0, 0, 1, 6000, 10971, 1]);
const source = new HdpsSkyResources({ definitions: [{ id: 51, textureId: -1, modelId: 50679, decorationIds: [], dominantDecoration: -1, fillMode: "fit" }],
    meshes: [{ id: 50679, vertexCount: 3, vertices: Buffer.from(vertices.buffer).toString("base64") }],
    textures: [{ id: 10971, size: 1, pixels: Buffer.from([0x33, 0x22, 0x11, 0xff]).toString("base64"), averageHsl: 0, transparent: false,
        material: { animU: 0, animV: 0, frameCount: 1, animSpeed: 0, alphaCutOff: 0 } }], nativeSettings: { overrideEnabled: false, overrideSkyId: 51 } });
const camera = { viewMatrix: mat4.create(), projectionMatrix: mat4.create() };

test("native sky uniforms remove camera translation and retain native height, motion and lighting", () => {
    const selection = source.select(native, { override: true })!;
    const uniform = writeHdpsSkyUniforms(camera, selection, native, 0, false);
    const moved = mat4.clone(camera.viewMatrix); moved[12] = 3200; moved[13] = -120; moved[14] = 3200;
    assert.deepEqual(uniform, writeHdpsSkyUniforms({ ...camera, viewMatrix: moved }, selection, native, 0, false));
    assert.equal(uniform[13], 100 / 128);
    assert.equal(uniform[23], 1);
    const animated = { ...selection, definition: { ...selection.definition, id: 126 } };
    const start = writeHdpsSkyUniforms(camera, animated, native, 0, true);
    const end = writeHdpsSkyUniforms(camera, animated, native, 1, true);
    assert.equal(start[13], 800 / 128);
    assert.equal(start[23], 1.25);
    assert.ok(Math.abs(start[19] - 0.6) < 1e-7);
    assert.notEqual(end[0], start[0]);
    assert.equal(start[28], 1);
});

test("WebGPU sky is lazy, matches active MSAA and never writes world depth", () => {
    let buffers = 0, images = 0, destroyedBuffers = 0, destroyedImages = 0, draws = 0;
    const pipelines: GPURenderPipelineDescriptor[] = [];
    const device = { queue: { writeBuffer() {}, writeTexture() {} },
        createBuffer() { buffers++; return { destroy() { destroyedBuffers++; } }; },
        createTexture() { images++; return { createView: () => ({}), destroy() { destroyedImages++; } }; },
        createSampler: () => ({}), createBindGroupLayout: () => ({}), createPipelineLayout: () => ({}),
        createShaderModule: () => ({}), createBindGroup: () => ({}),
        createRenderPipeline(descriptor: GPURenderPipelineDescriptor) { pipelines.push(descriptor); return {}; },
    } as unknown as GPUDevice;
    const pass = { setPipeline() {}, setVertexBuffer() {}, setBindGroup() {}, draw(count: number) { assert.equal(count, 3); draws++; } } as unknown as GPURenderPassEncoder;
    const sky = new HdpsSkyWebGPU(device, "rgba16float");
    assert.equal(sky.draw(pass, 4, source, camera, native, {}, 0, true), false);
    assert.equal(buffers + images, 0, "the native default does not allocate a forced global sky");
    sky.draw(pass, 4, source, camera, native, { override: true }, 0, true);
    sky.draw(pass, 4, source, camera, native, { override: true }, 1, true);
    assert.equal(pipelines.length, 1); assert.equal(buffers, 2); assert.equal(images, 1); assert.equal(draws, 2);
    assert.equal(pipelines[0].multisample?.count, 4);
    assert.equal(pipelines[0].depthStencil?.depthWriteEnabled, false);
    assert.equal(pipelines[0].depthStencil?.depthCompare, "always");
    assert.equal(pipelines[0].fragment?.targets[0]?.format, "rgba16float");
    sky.draw(pass, 1, source, camera, native, { override: true }, 1, true);
    assert.equal(pipelines.length, 2); assert.equal(buffers, 2);
    sky.dispose(); sky.dispose();
    assert.equal(destroyedBuffers, buffers); assert.equal(destroyedImages, images);
});

test("WebGL sky restores depth, culling and blend state and releases its own allocations", () => {
    const caps = new Map([[1, true], [2, true], [3, false]]);
    let depthWrite = true, deleted = 0, allocated = 0, draws = 0;
    let blend = [1, 0, 1, 0];
    const gl = { DEPTH_TEST: 1, CULL_FACE: 2, BLEND: 3, DEPTH_WRITEMASK: 4,
        BLEND_SRC_RGB: 5, BLEND_DST_RGB: 6, BLEND_SRC_ALPHA: 7, BLEND_DST_ALPHA: 8,
        FLOAT: 5126, TRIANGLES: 4, RGBA8: 32856, UNSIGNED_BYTE: 5121, LINEAR: 9729,
        CLAMP_TO_EDGE: 33071, REPEAT: 10497, SRC_ALPHA: 770, ONE_MINUS_SRC_ALPHA: 771,
        isEnabled: (cap: number) => caps.get(cap), getParameter: (name: number) => name === 4 ? depthWrite : blend[name - 5] };
    const allocation = () => { allocated++; return { delete() { deleted++; } }; };
    const array = () => ({ ...allocation(), vertexAttributeBuffer() { return this; } });
    const app = { gl, createProgram: allocation, createVertexBuffer: allocation, createVertexArray: array, createTexture2D: allocation,
        createDrawCall: () => ({ primitive() { return this; }, uniform() { return this; }, texture() { return this; }, drawRanges() { return this; },
            draw() { assert.equal(depthWrite, false); assert.equal(caps.get(1), false); assert.equal(caps.get(2), false); assert.equal(caps.get(3), true); draws++; } }),
        enable(cap: number) { caps.set(cap, true); }, disable(cap: number) { caps.set(cap, false); },
        depthMask(value: boolean) { depthWrite = value; }, blendFunc(a: number, b: number) { blend = [a, b, a, b]; },
        blendFuncSeparate(a: number, b: number, c: number, d: number) { blend = [a, b, c, d]; } };
    const sky = new HdpsSkyWebGL(app as any, gl as any);
    assert.equal(sky.draw(source, camera, native, {}, 0), false); assert.equal(allocated, 0);
    assert.equal(sky.draw(source, camera, native, { override: true }, 0), true);
    assert.equal(draws, 1); assert.equal(depthWrite, true);
    assert.deepEqual([...caps.values()], [true, true, false]); assert.deepEqual(blend, [1, 0, 1, 0]);
    sky.dispose(); sky.dispose(); assert.equal(deleted, allocated);
});

test("server sky fallback precedes the user override and regional suppression precedes both", () => {
    let loads = 0;
    const model = { verticesCount: 3, faceCount: 1, verticesX: new Int32Array([0, 128, 0]), verticesY: new Int32Array([0, 0, 128]), verticesZ: new Int32Array(3),
        indices1: new Int32Array([0]), indices2: new Int32Array([1]), indices3: new Int32Array([2]), faceColors: new Uint16Array([6000]) };
    const cache = { visualAssets: { environments: [native] } };
    const renderer = { playerPosUni: [0, 0], skyboxModel: 42, osrsClient: { loadedCache: cache,
        modelLoader: { getModel: () => {
            if (loads++ === 0) throw new GroupMissingError(7, 42, 0, 512);
            return model;
        } }, textureLoader: {} } } as any;
    const state = new HdpsSkyFrameState();
    const options = { enabled: true, override: true, overrideId: 51 };
    assert.equal(state.get(renderer, source, options).handled, false, "the host draws the fallback during a sparse cache miss");
    let frame = state.get(renderer, source, options);
    assert.equal(frame.resources?.select(frame.environment, frame.options)?.mesh?.id, 42);
    state.get(renderer, source, { override: true }); assert.equal(loads, 2);
    renderer.skyboxModel = -1;
    frame = state.get(renderer, source, { override: true });
    assert.equal(frame.resources, source);
    cache.visualAssets = { environments: [{ ...native, skybox: { id: -1, x: 0, y: 0, z: 0, clip: 0 } }] } as any;
    renderer.skyboxModel = 42;
    frame = state.get(renderer, source, { override: true });
    assert.equal(frame.handled, true); assert.equal(frame.resources?.select(frame.environment, frame.options), undefined);
    assert.equal(loads, 2);
    assert.equal(state.get(renderer, source, { enabled: false }).handled, false);
    state.reset();
});

test("server skies read imported textures from the mounted cache", () => {
    const model = { verticesCount: 3, faceCount: 1, verticesX: new Int32Array([0, 128, 0]), verticesY: new Int32Array([0, 0, 128]),
        verticesZ: new Int32Array(3), indices1: new Int32Array([0]), indices2: new Int32Array([1]), indices3: new Int32Array([2]),
        faceColors: new Uint16Array([6000]), faceTextures: new Int16Array([10971]) } as any;
    const pixels = { cache: "hdps", index: 30, archive: 972, file: 7, byteOrder: "big" as const };
    const texture = { ...source.texture(10971)!, pixels };
    const sky = createHdpsServerSky(42, model, { isSd: () => true } as any, [texture], reference => {
        assert.deepEqual(reference, pixels);
        return new Int8Array([255, 17, 34, 51]);
    });
    assert.deepEqual(Array.from(sky.texturePixels(sky.texture(10971)!)), [17, 34, 51, 255]);
});

test("generic background dispatch preserves the base path and stops at the active provider", () => {
    const manager = new ClientPluginManager();
    let active = false, second = 0;
    manager.add({ drawSceneBackground: () => active });
    manager.add({ drawSceneBackground: () => { second++; return false; } });
    assert.equal(manager.drawSceneBackground({} as any), false); assert.equal(second, 1);
    active = true;
    assert.equal(manager.drawSceneBackground({} as any), true); assert.equal(second, 1);
});
