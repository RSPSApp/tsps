import assert from "node:assert/strict";
import { test } from "node:test";

import { createMainFragmentWgsl } from "../render/webgpu/shaders/main.frag.wgsl";
import { HD_SCENE_SHADERS } from "../game/plugins/hd/webgpu/hdSceneShaders";
import { HdBloomPass } from "../game/plugins/hd/webgpu/hd-bloom";
import { HdPostProcess } from "../game/plugins/hd/webgpu/hdPostProcess";
import { HdTonemapPass } from "../game/plugins/hd/webgpu/hd-tonemap";
import { HdColorGrade } from "../game/plugins/hd/HdColorGrade";
import type { HdOptions } from "../game/plugins/hd/HdConfig";
import { RoofCutaway } from "../render/RoofCutaway";
import type { WebGPURenderer } from "../render/webgpu/WebGPURenderer";
import type { WebGPUSceneFrameTargets } from "../render/webgpu/sceneExtension";
import { resolveWebGPULodDistance, resolveWebGPURenderDistance } from "../render/webgpu/frameConfig";
import { ConfigManager } from "../runelite/client/config/ConfigManager";
import { PerformanceConfig, PerformanceMode } from "../game/performance/PerformanceConfig";
import { initPerformancePolicy } from "../game/performance/PerformancePolicy";

const performanceConfig = new ConfigManager();
performanceConfig.setConfigValue(PerformanceConfig, "mode", PerformanceMode.HIGH);
initPerformancePolicy(performanceConfig);

function postProcessGpu() {
    const uploads: Float32Array[] = [];
    const draws: Array<{ pipeline: any; groups: any[]; target: any }> = [];
    const textures = new Set<GPUTexture>();
    const device = {
        createShaderModule: () => ({}),
        createBindGroupLayout: () => ({}),
        createPipelineLayout: () => ({}),
        createRenderPipeline: (descriptor: any) => descriptor,
        createSampler: () => ({}),
        createTexture: (descriptor: any) => {
            const texture = {
                label: descriptor.label, width: descriptor.size[0], height: descriptor.size[1],
                createView: () => ({}), destroy() { textures.delete(texture); },
            } as GPUTexture;
            textures.add(texture);
            return texture;
        },
        createBuffer: () => ({ data: new Float32Array(0), destroy() {} }),
        createBindGroup: (descriptor: any) => descriptor,
        queue: {
            writeTexture() {},
            writeBuffer(buffer: any, _offset: number, data: Float32Array) {
                buffer.data = Float32Array.from(data);
                uploads.push(buffer.data);
            },
        },
    } as unknown as GPUDevice;
    const encoder = {
        beginRenderPass(descriptor: any) {
            const draw = { pipeline: undefined as any, groups: [] as any[], target: descriptor.colorAttachments[0] };
            return {
                setPipeline(pipeline: any) { draw.pipeline = pipeline; },
                setBindGroup(index: number, group: any) { draw.groups[index] = group; },
                draw() { draws.push(draw); },
                end() {},
            };
        },
    } as unknown as GPUCommandEncoder;
    return { device, encoder, uploads, draws, textures };
}

test("HD allocates postprocess textures only while the effects use them", () => {
    const gpu = postProcessGpu();
    const post = new HdPostProcess(gpu.device, "bgra8unorm");
    const renderer = {
        canvas: { width: 800, height: 600 }, followCamZoom: 1, followCamDistance: 12,
        osrsClient: { followPlayerCamera: true, clientPlugins: { shaderFx: () => undefined },
            camera: { projectionMatrix: new Float32Array([1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1]) } },
        getSceneViewportClipRect: () => ({ x: 0, y: 0, width: 800, height: 600 }),
    } as unknown as WebGPURenderer;
    const frame = { colorTexture: { width: 800, height: 600 }, colorView: {}, depthView: {}, canvasView: {} } as WebGPUSceneFrameTargets;
    const options = { hdr: true, ambientOcclusion: false, bloom: false, depthOfField: true } as HdOptions;
    const optionalTextures = () => [...gpu.textures].filter(texture => !texture.label.startsWith("hd-tonemap"));

    post.encode(renderer, gpu.encoder, frame, options, false);
    assert.deepEqual(optionalTextures(), [], "Disabled effects and default zoom allocate no optional targets");
    assert.equal(gpu.draws.length, 1, "Tonemap is still applied");

    options.ambientOcclusion = options.bloom = true;
    renderer.followCamZoom = 0.75;
    post.encode(renderer, gpu.encoder, frame, options, true);
    const activeTextures = optionalTextures();
    assert.equal(activeTextures.length, 10, "Two AO, six bloom, one DOF and one FXAA target");
    post.encode(renderer, gpu.encoder, frame, options, true);
    assert.deepEqual(optionalTextures(), activeTextures, "A steady frame reuses every target");

    options.ambientOcclusion = options.bloom = false;
    renderer.followCamZoom = 1;
    post.encode(renderer, gpu.encoder, frame, options, false);
    assert.deepEqual(optionalTextures(), [], "Inactive effects immediately release their targets");
    renderer.followCamZoom = 0.75;
    post.encode(renderer, gpu.encoder, frame, options, false);
    assert.deepEqual(optionalTextures().map(texture => texture.label), ["hd-dof scene"], "Zooming in allocates DOF again");
    post.dispose();
    assert.equal(gpu.textures.size, 0);
});

test("HD bloom retains every filter pass and uploads size-dependent uniforms only on resize", () => {
    const gpu = postProcessGpu();
    const bloom = new HdBloomPass(gpu.device);
    const source = {} as GPUTextureView;
    for (const [width, height] of [[1919, 1081], [1024, 600]]) {
        bloom.ensure(width, height);
        const uploads = gpu.uploads.length;
        assert.equal(uploads, width === 1919 ? 11 : 22);
        const sizes = [[width, height]];
        for (let i = 0; i < 6; i++) sizes.push(sizes.at(-1)!.map(n => Math.max(1, Math.ceil(n / 2))));
        for (let frame = 0; frame < 3; frame++) {
            gpu.draws.length = 0;
            bloom.ensure(width, height);
            bloom.encode(gpu.encoder, source);
            assert.equal(gpu.uploads.length, uploads, "steady frames upload no bloom constants");
            assert.equal(gpu.draws.length, 11, "keep the full six-level bloom chain");
            gpu.draws.forEach((draw, i) => {
                const upsample = i >= 6;
                const src = upsample ? 12 - i : i;
                const dst = upsample ? src - 1 : src + 1;
                const [sw, sh] = sizes[src];
                const [dw, dh] = sizes[dst];
                assert.deepEqual(draw.groups[0].entries[0].resource.buffer.data,
                    Float32Array.from([sw, sh, 1 / sw, 1 / sh, dw, dh, 1 / dw, 1 / dh, 0.8, 0.5, 1, 0]));
                assert.equal(draw.pipeline.fragment.entryPoint,
                    i === 0 ? "fs_prefilter" : upsample ? "fs_upsample" : "fs_downsample");
                assert.equal(draw.target.loadOp, upsample ? "load" : "clear");
            });
        }
    }
    bloom.dispose();
});

test("HD tonemap reuses bindings but refreshes changed sources, dimensions and HDR mode", () => {
    const gpu = postProcessGpu();
    const tonemap = new HdTonemapPass(gpu.device, "bgra8unorm");
    let scene = {} as GPUTextureView;
    let bloom: GPUTextureView | undefined = {} as GPUTextureView;
    let ao: GPUTextureView | undefined = {} as GPUTextureView;
    const encode = (width = 800, hdr = true) => {
        const canvas = {} as GPUTextureView;
        tonemap.encode(gpu.encoder, canvas, scene, bloom, ao, width, 600, hdr);
        const draw = gpu.draws.at(-1)!;
        assert.equal(draw.target.view, canvas, "always draw to the current canvas texture");
        return draw.groups[1];
    };
    const original = encode();
    for (let frame = 0; frame < 100; frame++) assert.equal(encode(), original);
    assert.equal(gpu.uploads.length, 1);
    assert.deepEqual(gpu.uploads[0], Float32Array.from([
        0.6, 0.35, 0.75, 1, 800, 600, 1 / 800, 1 / 600, 1, 1, 1, 0, 0, 0, 1, 0, 0, 0, 0, 0,
    ]));
    bloom = undefined;
    const withoutBloom = encode();
    assert.notEqual(withoutBloom, original);
    assert.equal(encode(), withoutBloom);
    ao = undefined;
    const withoutAo = encode();
    assert.notEqual(withoutAo, withoutBloom);
    assert.equal(encode(), withoutAo);
    scene = {} as GPUTextureView;
    bloom = {} as GPUTextureView;
    ao = {} as GPUTextureView;
    const resized = encode(1024, false);
    assert.deepEqual(resized.entries.slice(0, 3).map((entry: any) => entry.resource), [scene, bloom, ao]);
    assert.equal(gpu.uploads.length, 2, "resizing or toggling HDR refreshes the grade uniforms");
    assert.equal(gpu.uploads.at(-1)![0], 1);
    assert.equal(gpu.uploads.at(-1)![3], 0);
    assert.equal(gpu.uploads.at(-1)![4], 1024);
    encode(1024, true);
    assert.equal(gpu.uploads.length, 3, "an HDR toggle alone must update exposure");
    assert.equal(gpu.uploads.at(-1)![3], 1);
    tonemap.encode(gpu.encoder, {} as GPUTextureView, scene, bloom, ao, 1024, 600, true,
        { saturation: 0, contrast: 90, brightness: 125, colorBlindness: "DEUTERANOPE", colorBlindnessIntensity: 75,
            colorFilter: "CEL_SHADING" }, { x: 20, y: 10, width: 900, height: 555 });
    assert.deepEqual(gpu.uploads.at(-1)!.slice(8), Float32Array.from([0, 0.9, 0.8, 0.75, 7, 0, 0, 2, 20, 10, 920, 565]));
    tonemap.dispose();
});

test("117 HD fades between color filters and clears the previous selection when disabled", () => {
    const grade = new HdColorGrade();
    assert.equal(grade.update({}, 0), false);
    assert.equal(grade.update({ colorFilter: "SEPIA" }, 100), true);
    assert.deepEqual(Array.from(grade.filters), [2, 0, 0, 0]);
    grade.update({ colorFilter: "SEPIA" }, 350);
    assert.deepEqual(Array.from(grade.filters), [2, 0, 0.5, 0]);
    grade.update({ colorFilter: "SEPIA" }, 650);
    assert.deepEqual(Array.from(grade.filters), [2, 2, 1, 0]);
    assert.equal(grade.update(undefined, 651), false);
    assert.deepEqual(Array.from(grade.filters), [0, 0, 1, 0]);
});

test("extended world shader writes unclamped linear HDR into the offscreen target", () => {
    const base = createMainFragmentWgsl(false);
    const extended = createMainFragmentWgsl(false, HD_SCENE_SHADERS);

    assert.match(base, /clamp\(finalRgb/, "base pipeline must keep clipping to the canvas");
    assert.ok(
        !extended.includes("clamp(finalRgb"),
        "extended pipeline writes HDR; the tonemap pass owns the display transform",
    );
    assert.match(base, /return clamp\(baseColor/, "base water highlights clip");
    assert.match(
        extended,
        /return max\(baseColor/,
        "extended water keeps specular headroom above 1 for bloom",
    );
});

test("117HD shade returns linear HDR, not the old display-referred grade", () => {
    const wgsl = HD_SCENE_SHADERS.world.declarations;
    const shade = wgsl.slice(wgsl.indexOf("fn hdShade("), wgsl.indexOf("fn hdWaterSpecular("));

    assert.match(wgsl, /HD_EMISSIVE_GAIN/, "unlit HD materials must be emissive for bloom");
    assert.ok(
        !shade.includes("1.0 / 2.2"),
        "hdShade must not gamma-encode into the HDR target",
    );
    assert.match(
        HD_SCENE_SHADERS.world.shade,
        /pow\(max\(surface/,
        "skipped surfaces (floor water) are linearised to match the HDR target",
    );
});

test("117HD metadata.y is read as the HdMaterials.ts bitfield", () => {
    // Bit 0 = unlit, bit 1 = worldUv (castle/red brick walls use world-aligned masonry).
    assert.match(
        HD_SCENE_SHADERS.world.declarations,
        /\(i32\(metadata\.y\) & 1\) != 0/,
        "hdShade must test the unlit bit, not metadata.y > 0.5",
    );
    assert.match(
        HD_SCENE_SHADERS.world.textureSample,
        /i32\(hdMetadata\.y\) & 2/,
        "world shaders must apply the worldUv masonry mapping to wall materials",
    );
});

test("lamp and torch source faces survive the untextured vertex path and emit HDR", () => {
    assert.match(HD_SCENE_SHADERS.world.textureSample, /hdMetadata\.y = 5\.0/);
    assert.match(HD_SCENE_SHADERS.world.declarations, /\(i32\(metadata\.y\) & 4\) != 0/);
});

test("WebGPU uses the HD distance and detail limits while HD is enabled", () => {
    let enabled = true;
    const renderer = { osrsClient: { renderDistance: 160, lodDistance: 160, clientPlugins: {
        hdEnabled: () => enabled, hdSettings: () => enabled ? { drawDistance: 184, detailDistance: 48 } : undefined,
        gpuSettings: () => undefined,
    } } } as any;
    assert.equal(resolveWebGPURenderDistance(renderer), 184);
    assert.equal(resolveWebGPULodDistance(renderer), 48);
    enabled = false;
    assert.equal(resolveWebGPURenderDistance(renderer), 90);
    assert.equal(resolveWebGPULodDistance(renderer), 90);
    renderer.osrsClient.lodDistance = 0;
    assert.equal(resolveWebGPULodDistance(renderer), 0);
});

test("WebGPU HD discards obscured fragments after gradients and before texture samples", () => {
    for (const slots of [HD_SCENE_SHADERS.world, HD_SCENE_SHADERS.actor]) {
        const setup = slots.textureSample;
        assert.ok(setup.indexOf("dpdy(hdUv)") < setup.indexOf("discard;"));
        assert.ok(setup.indexOf("discard;") < setup.indexOf("hdSampleTexture(hdLayer"));
        assert.match(setup, /else \{\s*textureColor = sampleModelTexture/);
        assert.ok(!slots.declarations.includes("dpdx(position)"), "shade uses pre-discard gradients");
        assert.match(slots.declarations, /detail <= 0.0/);
    }
});


test("WebGPU HD uploads its static fog range, then applies the Distant World range when enabled", () => {
    for (const ext of [".jpg", ".png", ".webp", ".glsl"]) {
        require.extensions[ext] = (module, file) => { module.exports = file; };
    }
    (globalThis as any).self = globalThis;
    (globalThis as any).Image = class { src = ""; };
    const { createHdWebGPUExtension } = require("../game/plugins/hd/webgpu/HdWebGPU");
    const { mat4 } = require("gl-matrix");
    let uploaded = new Float32Array();
    const destroyedTextures: string[] = [];
    const device = {
        limits: { maxTextureDimension2D: 4096 },
        createTexture: (descriptor: any) => ({ width: descriptor.size[0], height: descriptor.size[1],
            mipLevelCount: descriptor.mipLevelCount ?? 1, createView: () => ({ label: descriptor.label }),
            destroy() { destroyedTextures.push(descriptor.label); } }),
        createBuffer: () => ({ destroy() {} }), createSampler: () => ({}),
        queue: { writeTexture() {}, writeBuffer(_buffer: unknown, _offset: number, data: Float32Array) {
            uploaded = Float32Array.from(data);
        } },
    };
    const options = { anisotropicFilteringLevel: 1, shadowMode: "OFF", daylightCycle: "off",
        surfaceFog: true, fogDepthMode: "USER_DEFINED", fogDepth: 6, drawDistance: 25,
        tiledLighting: "DISABLED", dynamicLights: "FEW", textureResolution: 256,
        ambientOcclusion: false, depthOfField: false, grass: false,
        playerLight: false, playerLightStrength: 150, playerLightRange: 10, playerLightFadeStart: 25 };
    const gpu = { drawDistance: 90, autoFogDepth: false, autoFogDepthFactor: 0.85, fogDepth: 24 };
    let scenery: unknown;
    let scriptedSkybox = false;
    const renderer = {
        osrsClient: { isLoggedIn: () => true, followPlayerCamera: true, renderDistance: 25, clientPlugins: { gpuSettings: () => gpu, realWeather: () => undefined, hdEnabled: () => true,
            hdSettings: () => options, scenerySettings: () => scenery },
            camera: { viewMatrix: mat4.create() } },
        playerPosUni: [3222, 3218], getPlayerRawPlane: () => 0, getRoofPlaneLimit: () => 3,
        roofCutaway: new RoofCutaway(),
        sampleHeightAtExactPlane: () => -1, getSceneSkyColor: () => [0.6, 0.7, 1],
        shouldDrawScriptedSkybox: () => scriptedSkybox,
        followCamZoom: 1,
        mapManager: { mapSquares: new Map(), worldEntityMapIds: new Set() },
        roofCutaway: { revision: 0 },
    };
    const extension = createHdWebGPUExtension(() => true, () => options, { device, textureIdIndexMap: new Map() });
    assert.equal(extension.needsSceneDepth(renderer, true), false);
    options.ambientOcclusion = true;
    assert.equal(extension.needsSceneDepth(renderer, false), true, "AO still reads depth on a clear frame");
    options.ambientOcclusion = false;
    options.depthOfField = true;
    assert.equal(extension.needsSceneDepth(renderer, true), false, "default zoom has no DoF pass");
    renderer.followCamZoom = 0.9999;
    assert.equal(extension.needsSceneDepth(renderer, true), false, "sub-threshold DoF has no pass");
    renderer.followCamZoom = 0.8;
    assert.equal(extension.needsSceneDepth(renderer, true), true);
    renderer.osrsClient.followPlayerCamera = false;
    assert.equal(extension.needsSceneDepth(renderer, true), false);
    options.depthOfField = false;
    options.grass = true;
    assert.equal(extension.needsSceneDepth(renderer, false), false);
    assert.equal(extension.needsSceneDepth(renderer, true), true, "grass depth-tests against the world");
    options.grass = false;
    extension.prepareActorVisibility(renderer);
    assert.deepEqual(Array.from(uploaded.slice(48, 51)), [20, 25, 15]);
    assert.deepEqual(Array.from(uploaded.slice(-8)), [0, 0, 0, 0, 0, 0, 0, 0]);
    options.playerLight = true;
    extension.prepareActorVisibility(renderer);
    assert.deepEqual(Array.from(uploaded.slice(-8)), [3222, -2.25, 3218, 10, 1.5, 0.25, 0, 0]);
    options.playerLight = false;
    extension.prepareActorVisibility(renderer);
    assert.deepEqual(Array.from(uploaded.slice(-8)), [0, 0, 0, 0, 0, 0, 0, 0]);
    scenery = { drawDistance: 80, detailDistance: 48, fog: { mode: "relative", fadeFraction: 0.5, endFraction: 0.8 } };
    extension.prepareActorVisibility(renderer);
    assert.deepEqual(Array.from(uploaded.slice(48, 51)), [32, 64, 0]);
    renderer.playerPosUni = [3600, 3350];
    scriptedSkybox = true;
    extension.prepareActorVisibility(renderer);
    assert.deepEqual(Array.from(uploaded.slice(48, 51)), [32, 64, 0], "Distant World keeps its fog with a scripted skybox");
    assert.equal(uploaded[54], 0.5);
    scenery = undefined;
    extension.prepareActorVisibility(renderer);
    assert.deepEqual(Array.from(uploaded.slice(48, 51)), [0, -1, 0], "Native 117 HD leaves scripted skyboxes clear by default");
    scenery = { drawDistance: 80, detailDistance: 48, fog: { mode: "off" } };
    extension.prepareActorVisibility(renderer);
    assert.deepEqual(Array.from(uploaded.slice(48, 51)), [0, -1, 0]);
    assert.equal(uploaded[54], 0, "Distant World Fog Off clears ground fog even with a retained skybox");
    assert.equal(uploaded[193], 0);
    scenery = undefined;
    scriptedSkybox = false;
    extension.prepareActorVisibility(renderer);
    assert.deepEqual(Array.from(uploaded.slice(48, 51)), [20, 25, 15], "Disabling Distant World restores native 117 HD fog");
    const lightGridBinding = extension.bindGroupEntries.find((entry: GPUBindGroupEntry) => entry.binding === 12);
    assert.equal(lightGridBinding.resource.label, "webgpu hd material lookup", "Use a complete binding while tiled lights are off");
    options.tiledLighting = "ENABLED";
    assert.equal(extension.updateBindings(), true);
    assert.equal(lightGridBinding.resource.label, "webgpu hd light grid");
    assert.equal(extension.updateBindings(), false, "Steady passes reuse the tiled light binding");

    // Grass goes onto a drawn world only: a logged-in frame can have none while the scene
    // pipelines compile, and beforeScene has not set the blades' light then.
    const grass: string[] = [];
    Object.assign(extension, {
        post: { encode: () => grass.push("post"), dispose() {} },
        clutter: { setLight() {}, update: () => { grass.push("update"); return true; }, draw: () => grass.push("draw"), dispose() {} },
    });
    Object.assign(options, { grass: true });
    Object.assign(renderer.osrsClient, { isLoggedIn: () => true });
    extension.afterScene(renderer, {}, { worldDrawn: false });
    assert.deepEqual(grass, ["post"], "no grass on a frame without the world; the post chain still presents it");
    grass.length = 0;
    extension.afterScene(renderer, {}, { worldDrawn: true });
    assert.deepEqual(grass, ["update", "draw", "post"]);
    options.tiledLighting = "DISABLED";
    assert.equal(extension.updateBindings(), true);
    assert.equal(lightGridBinding.resource.label, "webgpu hd material lookup");
    assert.ok(destroyedTextures.includes("webgpu hd light grid"));
    extension.dispose();
});
