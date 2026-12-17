import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { inflateSync } from "node:zlib";
import { HD_AUTHORED_LOOKUP_OFFSET, HD_AUTHORED_FORCE, HD_AUTHORED_NONE, HD_AUTHORED_METADATA_ONLY,
    HD_AUTHORED_CACHE_LAYER_SHIFT, HD_MATERIAL_ALPHA_CUTOUT } from "../game/plugins/hd/HdAuthoredMaterialLayout";
import { HD_LOC_HIDDEN, HD_LOC_HIDE_EXCEPT_WINTER } from "../game/plugins/hd/HdFaceOverrides";
import { HdConfig, migrateHdConfig, readHdOptions } from "../game/plugins/hd/HdConfig";
import { HD_SKY_FLOATS } from "../game/plugins/hd/HdSky";
import { readWeatherOptions, WeatherConfig, type WeatherOptions } from "../game/plugins/realweather/WeatherConfig";
import { clearWeatherFrame, sampleWeatherSceneSky } from "../game/plugins/realweather/WeatherSceneLighting";
import { environmentAt } from "../render/render/environment";
import { ProjectionType } from "../game/Camera";
import { HD_FULL_UNLIT_HSL, HD_LIGHT_SOURCE_FACE, packHdModelColor } from "../game/plugins/hd/HdModelShading";
import { createHdProgram } from "../game/plugins/hd/HdShader";
import { resolveHdEnvironment } from "../game/plugins/hd/HdEnvironment";
import { animateHdLight, hdLightOffset } from "../game/plugins/hd/HdLights";
import { HD_OBJECT_LIGHTS_BY_ID } from "../game/plugins/hd/hdObjectLightData";
import { prependDefines } from "../render/shaders/ShaderUtil";
import { VertexBuffer } from "../render/buffer/VertexBuffer";
import { HD_SCENE_SHADERS, createHdSceneShaders } from "../game/plugins/hd/webgpu/hdSceneShaders";
import { createActorShaderModule, type ActorShaderOptions } from "../render/webgpu/shaders/actor.wgsl";
import { createMainVertexWgsl } from "../render/webgpu/shaders/main.vert.wgsl";
import { createMainFragmentWgsl } from "../render/webgpu/shaders/main.frag.wgsl";

function shader(file: string): string {
    return fs.readFileSync(file, "utf8").replace(/^#include "([^"]+)";?/gm,
        (_, include) => shader(path.resolve(path.dirname(file), include)));
}

const lighting = shader(path.resolve(__dirname, "../game/plugins/hd/hd-lighting.glsl"));
assert.match(lighting, /max\(edgeFog, ringFog\) \* sceneFogHeight\(position\.y\)/,
    "The WebGL HD ring fades at the stream edge without fogging terrain above its height limit");
const programs: string[][] = [];
for (const kind of ["main", "npc", "projectile", "player"]) {
    const vertex = shader(path.resolve(__dirname, `../render/shaders/${kind}.vert.glsl`));
    const fragment = shader(path.resolve(__dirname, `../render/shaders/${kind === "player" ? "player" : "main"}.frag.glsl`));
    for (const alpha of [false, true]) for (const multiDraw of [false, true]) {
        const defines = [...(alpha ? ["DISCARD_ALPHA"] : []), ...(multiDraw ? ["MULTI_DRAW"] : [])];
        const result = createHdProgram([prependDefines(vertex, defines), prependDefines(fragment, defines)], lighting);
        assert.match(result[0], /uniform bool u_hdEnabled/);
        assert.ok(result[0].includes(`v_hdTerrain = ${kind === "main" ? "modelInfo.contourGround == 3.0 ? 1.0 : 0.0" : "0.0"};`),
            "Only terrain draws may replace geometric lighting normals");
        assert.match(result[0], /flat out float v_hdTerrain;/);
        assert.match(result[1], /flat in float v_hdTerrain;/);
        assert.match(result[0], /layout\(location = 4\) in uint a_hdMaterial;/);
        assert.match(result[0], /v_hdSurfaceMaterial = [\s\S]*?a_hdMaterial >> 22u/);
        assert.match(result[0], /unpackFloat11\(a_hdMaterial & 2047u\), unpackFloat11\(\(a_hdMaterial >> 11u\) & 2047u\)/);
        assert.ok(result[1].includes(`int hdAuthoredIndex = ${HD_AUTHORED_LOOKUP_OFFSET} + int(hdAuthoredSlot)`));
        assert.match(result[1], /if \(!hdPreserveShadowAlpha \|\| u_hdFastShadows\)/);
        assert.match(result[1], /bool hdLoadedAuthoredImage = hdAuthoredTexture && hdLayer != 0.0;/);
        assert.match(result[1], /hdLoadedAuthoredImage \? alpha <= 0\.0 : .*textureColor\.a < v_alphaCutOff/);
        assert.ok(result[1].includes(`if (!u_hdShadowPass && hdLayer != 0.0 && v_color.a >= 1.0 && (hdMaterialFlags & ${HD_MATERIAL_ALPHA_CUTOUT}) != 0)`));
        if (kind === "main") assert.match(result[0], /if \(modelInfo.contourGround < CONTOUR_GROUND_NONE\) \{\s*localPos.y -= getHeightInterp/);
        if (kind === "main") {
            assert.ok(result[0].includes(`(flags & ${HD_LOC_HIDDEN}u) != 0u && (!u_hdWinterTheme || (flags & ${HD_LOC_HIDE_EXCEPT_WINTER}u) == 0u)`));
            assert.ok(/if \(u_hdShadowPass\) gl_Position = u_hdShadowMatrix[^;]*;\s*if \(u_hdEnabled && v_hdTerrain < 0\.5 &&\s*\(hdHideLoc\(drawInfo\.g\) \|\| hdHideModelFace[^\n]*\{\s*gl_Position = vec4\(0\.0\);/
                .test(result[0]), "scenery clips in the main and shadow passes while 117 HD is enabled");
            assert.ok(!vertex.includes("hdHideLoc"), "the stock world program ignores the hide flag");
            assert.match(result[1], /sampleModelTexture\(hdTextureId, hdCacheUv\)/);
            assert.match(result[1], /hdMetadata\.y = 5\.0/);
            assert.match(result[1], /\(int\(metadata\.y\) & 4\) != 0/);
        } else {
            assert.ok(!result[0].includes("hdHideLoc"), "the scenery flag does not consume actor data");
            assert.match(result[1], /else textureColor = (?:sampleModelTexture\(hdTextureId, hdCacheUv\)|texture\(u_textures, vec3\(hdCacheUv, hdTextureId\))/);
            assert.match(result[1], /!u_hdShadowPass && hdAuthoredTexture && textureColor.a < 0.5/);
        }
        assert.match(result[1], /if \(u_hdEnabled &&/);
        assert.ok(result[1].indexOf("if (hdDistanceFog >= 1.0) discard;") < result[1].indexOf("vec4 textureColor ="),
            "Fully fogged fragments must skip texture and material work");
        assert.match(result[1], /else textureColor = (sampleModelTexture|texture)\(/,
            "The original albedo sample is only needed when no HD replacement is ready");
        assert.match(result[1], /if \(!gl_FrontFacing\) normal = -normal;/);
        assert.match(result[1], /vec3 directional = hdSceneDirectionalLight\(position, dx\.xz, dy\.xz, diffuse\)/);
        assert.ok(!result[1].includes("if (dot(normal, viewDir) < 0.0) normal = -normal;"),
            "Smooth normals must not flip at grazing camera angles");
        if (kind !== "player") {
            assert.match(result[1], /if \(u_hdEnabled && !isFloorWater\)/);
            assert.ok(fragment.includes("const bool hdWater = false;"), "Core water is vanilla without 117 HD");
            assert.ok(result[1].includes("bool hdWater = u_hdEnabled;"), "117 HD switches floor water on");
            assert.match(result[1], /lightSpecularOut = hdWaterSpecular\(viewDir, normals/);
            assert.match(result[1], /if \(abs\(sun\.w\) <= 0\.5\)/, "Weather reflection-only flags use the celestial path");
            assert.match(result[1], /hdWaterColor\(WATER_COLOR_DARK, 0\.05\)/);
            assert.match(result[1], /caustics = u_hdWaterFeatures\.x > 0\.5 && u_hdSurfaceEnvironment\[1\]\.w > 0\.0 \? sampleCaustics/);
        }
        programs.push(result);
    }
}
assert.throws(() => createHdProgram(["invalid", "invalid"], lighting), /unsupported/);
// The WebGPU minimum is 16 fragment inputs. Count front_facing and other
// built-ins that consume a slot, along with the user-defined locations.
const wireframeShaders = createHdSceneShaders(true);
function captureActorWgsl(options: ActorShaderOptions): string {
    let source = "";
    createActorShaderModule({ createShaderModule: ({ code }: GPUShaderModuleDescriptor) => {
        source = code;
    } } as GPUDevice, options);
    return source;
}
function checkFragmentInputLimit(source: string, output: string, entry: string): void {
    const outputs = source.match(new RegExp(`struct ${output} \\{([\\s\\S]*?)\\};`))?.[1];
    const inputs = source.match(new RegExp(`fn ${entry}\\(([\\s\\S]*?)\\s*->`))?.[1];
    assert.ok(outputs && inputs);
    assert.match(outputs, /v_hdTriangleCorner: vec3<f32>/);
    assert.match(outputs, /v_hdAuthoredUv: vec2<f32>/);
    assert.match(inputs, /@builtin\(front_facing\)/);
    const fragmentInputs = outputs + inputs;
    const locations = Array.from(fragmentInputs.matchAll(/@location\(\d+\)/g)).length;
    const builtins = Array.from(fragmentInputs.matchAll(/@builtin\((\w+)\)/g)).filter(match => match[1] !== "position").length;
    assert.ok(locations + builtins <= 16, "Wireframe must fit the minimum WebGPU fragment input limit");
}
const wireframeFragment = createMainFragmentWgsl(false, wireframeShaders);
checkFragmentInputLimit(createMainVertexWgsl(wireframeShaders) + wireframeFragment, "VertexOutput", "fs_main");
const actorColor = captureActorWgsl({ alpha: false, ext: wireframeShaders });
checkFragmentInputLimit(actorColor, "ActorVertexOutput", "fs_actor");
assert.match(actorColor, /if \(authored\.useTexture && textureColor\.a < 0\.5\)/);
assert.doesNotMatch(captureActorWgsl({ alpha: false }), /a_hdMaterial/);
const actorDepth = captureActorWgsl({ alpha: false, ext: wireframeShaders, depth: true });
assert.match(actorDepth, /fn vs_npc_depth\([^\n]*@location\(4\) a_hdMaterial: u32/);
assert.match(actorDepth, /let hdPreserveShadowAlpha = authored\.useTexture/);
assert.match(actorDepth, /if \(!hdCastsShadow\(alpha, input\.position\.xy\)\)/);
for (const source of [
    createMainFragmentWgsl(true, HD_SCENE_SHADERS),
    captureActorWgsl({ alpha: true, ext: HD_SCENE_SHADERS }),
]) {
    assert.match(source, /textureColor\.a < input\.v_alphaCutOff, alpha <= 0\.0, authored\.useTexture && hdLayer != 0\.0/);
    assert.ok(source.includes(`if (hdLayer != 0.0 && input.v_color.a >= 1.0 && (i32(hdMetadata.y) & ${HD_MATERIAL_ALPHA_CUTOUT}) != 0)`));
}
assert.match(wireframeFragment, /hdFogAmount\(input\.v_hdPosition\), 0\.0, mapU\.u_isWorldEntity != 0u/);
assert.match(HD_SCENE_SHADERS.world.declarations, /max\(edgeFog, ringFog\) \* sceneFogHeight\(position\.y\)/,
    "The WebGPU HD ring uses the same stream edge and height limit");
assert.ok(HD_SCENE_SHADERS.world.declarations.includes(
    `(flags & ${HD_LOC_HIDDEN}u) != 0u && (hd.u_hdExtraOptions.y <= 0.5 || (flags & ${HD_LOC_HIDE_EXCEPT_WINTER}u) == 0u)`));
assert.match(HD_SCENE_SHADERS.world.vertex, /if \(hd.u_hdEnabled > 0\.5 && out.v_hdTerrain < 0\.5 &&\s*\(hdHideLoc\(drawInfo\.g\) \|\| hdHideModelFace[^\n]*\{\s*out.position = vec4<f32>\(0\.0\);/);
assert.match(HD_SCENE_SHADERS.world.depthVertex!, /if \(hd.u_hdEnabled > 0\.5 && out.v_terrain == 0u &&\s*\(hdHideLoc\(drawInfo\.g\) \|\| hdHideModelFace[^\n]*\{\s*out.position = vec4<f32>\(0\.0\);/);
assert.match(createMainVertexWgsl(HD_SCENE_SHADERS, true), /fn vs_main_depth\([\s\S]*?@location\(1\) a_hdMaterial: u32/);
assert.match(createMainFragmentWgsl(false, HD_SCENE_SHADERS, true), /let hdPreserveShadowAlpha = authored\.useTexture/);
assert.match(createMainFragmentWgsl(false, HD_SCENE_SHADERS), /if \(authored\.useTexture && textureColor\.a < 0\.5\)/);
assert.doesNotMatch(createMainVertexWgsl(), /hdHideLoc|a_hdMaterial/);
assert.doesNotMatch(HD_SCENE_SHADERS.actor.vertex, /hdHideLoc/);
const hdWaterShader = createMainFragmentWgsl(false, HD_SCENE_SHADERS);
assert.ok(hdWaterShader.includes("if (hd.u_hdSurfaceOptions.y > 0.5 && hd.u_hdSurfaceEnvironment[1].w > 0.0) {"), "WebGPU gates the caustics samples");
assert.ok(HD_SCENE_SHADERS.world.declarations?.includes("if (hd.u_hdSurfaceOptions.z <= 0.5)"),
    "WebGPU gates the reflection calculation");
assert.ok(hdWaterShader.includes("hdWaterColor(WATER_COLOR_DARK, 0.05)"));
assert.ok(hdWaterShader.includes("let lightSpecularOut = hdWaterSpecular("));
assert.match(HD_SCENE_SHADERS.world.declarations, /if \(abs\(sun\.w\) <= 0\.5\)/, "Weather reflection-only flags use the celestial path");
for (const slots of [HD_SCENE_SHADERS.world, HD_SCENE_SHADERS.actor]) {
    assert.match(slots.declarations, /let directional = hdSceneDirectionalLight\(position, dx\.xz, dy\.xz, diffuse\)/);
}
assert.ok(!/hdWaterSpecular|u_hdSurfaceOptions/.test(createMainFragmentWgsl(false)),
    "The base WebGPU shader does not depend on HD water settings");
assert.equal(resolveHdEnvironment(0, 0).name, "default");
assert.equal(resolveHdEnvironment(2595 >> 8 << 6, (2595 & 255) << 6).name, "OVERWORLD");
const torch = HD_OBJECT_LIGHTS_BY_ID[196][0];
assert.ok(Number.isFinite(animateHdLight(torch, 5, 1234)));
assert.equal(animateHdLight({ ...torch, type: "STATIC" }, 1, 0), 1);
assert.deepEqual(hdLightOffset("CENTER", 3, 2, 4), [0, 0]);
assert.deepEqual(hdLightOffset("NORTH", 3, 2, 4), [0, 2]);
assert.ok(Math.abs(hdLightOffset("FRONT", 0, 2, 4)[1] + 2) < 1e-6);

const packedModelVertices = new VertexBuffer(2);
const bakedModelHsl = 0x5d14;
const unlitModelHsl = 0x5d36;
const shadeData = packHdModelColor(bakedModelHsl, unlitModelHsl, 1, true);
assert.equal(shadeData, HD_LIGHT_SOURCE_FACE | (59 << 7) | 0x36);
assert.equal(packHdModelColor(bakedModelHsl, 0x7d36, 1, false), HD_FULL_UNLIT_HSL | 0x7d36);
const packedModelIdx = packedModelVertices.addVertex(5, -11, 7, bakedModelHsl, 128, 0, 0, -1, true, 6, true, 0, shadeData);
const packedTerrainIdx = packedModelVertices.addVertex(5, -11, 7, bakedModelHsl, 128, -1, 0, -1, true, 6, true);
assert.notEqual(packedModelIdx, packedTerrainIdx);
const modelWord0 = packedModelVertices.view.getUint32(packedModelIdx * VertexBuffer.STRIDE, true);
const modelWord1 = packedModelVertices.view.getUint32(packedModelIdx * VertexBuffer.STRIDE + 4, true);
const modelWord2 = packedModelVertices.view.getUint32(packedModelIdx * VertexBuffer.STRIDE + 8, true);
const packedU = ((modelWord0 >>> 11) & 63) | ((modelWord2 & 31) << 6);
assert.equal((packedU << 9) | (modelWord0 & 511), shadeData);
assert.equal(modelWord0 & 0x600, 0x600);
assert.equal((modelWord1 >>> 15) & 0xffff, bakedModelHsl);
assert.equal((modelWord2 >>> 6) & 7, 6);
assert.equal((modelWord2 >>> 9) & 255, 128);
assert.ok(Math.abs(hdLightOffset("FRONT", 1, 2, 4)[0] + 1) < 1e-6);

// Stub only asset loading; exercise the real plugin and its renderer lifecycle.
require.extensions[".glsl"] = (module, file) => { module.exports = fs.readFileSync(file, "utf8"); };
require.extensions[".png"] = (module, file) => { module.exports = file; };
require.extensions[".jpg"] = (module, file) => { module.exports = file; };
require.extensions[".webp"] = (module, file) => { module.exports = file; };
(globalThis as any).self = globalThis;
const { HdPlugin } = require("../game/plugins/hd/HdPlugin");
const storage = new Map<string, string>();
(globalThis as any).localStorage = { getItem: (key: string) => storage.get(key), setItem: (key: string, value: string) => storage.set(key, value) };
(globalThis as any).Image = class { onload = null; onerror = null; src = ""; };
// Exercise the same ConfigChanged path used by the settings panel, without manual refreshes.
const { ConfigManager } = require("../runelite/client/config/ConfigManager");
const { EventBus } = require("../runelite/client/eventbus/EventBus");
const { PluginInjector } = require("../runelite/client/plugins/PluginInjector");
const bus = new EventBus();
const config = new ConfigManager(bus);
const injector = new PluginInjector(config).provide(ConfigManager, config);
const livePlugin = injector.runWith(() => new HdPlugin());
livePlugin.setEnabledState(true);
bus.register(livePlugin);
for (const [key, value] of [["brightness", 150], ["nightBrightness", 200], ["darkAreaBrightness", 175],
    ["playerLight", true], ["objectLightRange", 150]] as const) {
    config.setConfigValue(HdConfig, key, value);
    assert.equal(livePlugin.hdSettings()[key], value);
}
const reloadedPlugin = injector.runWith(() => new HdPlugin());
reloadedPlugin.setEnabledState(true);
assert.deepEqual(livePlugin.hdSettings(), reloadedPlugin.hdSettings(), "Live brightness changes match the persisted settings on reload");
bus.unregister(livePlugin);
config.destroy();
const plugin = new HdPlugin();
plugin.configManager.setConfiguration("hd", "legacyGreyColors", "true");
migrateHdConfig(plugin.configManager);
assert.equal(plugin.configManager.getConfiguration("hd", "legacyGreyColors"), undefined);
assert.equal(plugin.configManager.getConfig(HdConfig).legacyGreyColors(), true);
plugin.configManager.unsetConfiguration("hd", "reduceOverExposure");
plugin.configManager.setConfigValue(HdConfig, "seasonalTheme", "SUMMER");
plugin.onConfigChanged({ getGroup: () => HdConfig.group });
let frameTime = 0;
const originalNow = performance.now;
performance.now = () => frameTime;
assert.equal(plugin.isEnabled(), false, "Fresh installs must keep HD disabled");
let deleted = 0;
let shadows = 0;
let actorShadows = 0;
let shadowCopies = 0;
let viewport: number[] = [];
let created = 0;
let atlasUploads = 0;
const changedTextureParameters: number[][] = [];
const textureGl = {
    getExtension: () => null, getParameter: () => null,
    TEXTURE_2D_ARRAY: 0x8c1a, TEXTURE_BINDING_2D_ARRAY: 0x8c1d,
    TEXTURE_MIN_FILTER: 0x2801, TEXTURE_MAG_FILTER: 0x2800,
    LINEAR_MIPMAP_LINEAR: 0x2703, LINEAR: 0x2601, NEAREST: 0x2600,
    bindTexture() {},
    texSubImage3D() { atlasUploads++; },
    texParameteri(target: number, name: number, value: number) {
        changedTextureParameters.push([target, name, value]);
    },
};
const resource = () => {
    created++;
    return { gl: textureGl, texture: {}, delete: () => deleted++, data() {}, bind() {}, resize() {}, depthTarget() { return this; } };
};
const values = new Map<string, unknown>();
let programBinds = 0;
const program = { bind() { programBinds++; }, uniform: (name: string, value: unknown) => values.set(name, value), samplers: { u_textures: 0 } as Record<string, number> };
let rebuilds = 0, terrainSamples = 0, terrainHeight = 0;
let sceneryFog: import("../game/plugins/ScenePresentation").SceneryFog | undefined;
let weatherOptions: WeatherOptions | undefined;
const weatherDefaults = readWeatherOptions(plugin.configManager.getConfig(WeatherConfig));
let finishRebuild = () => {};
const app = {
    gl: textureGl,
    createTexture2D: resource, createTextureArray: resource, createFramebuffer: resource,
    drawFramebuffer(value: unknown) { this.target = value; return this; }, target: undefined as unknown,
    readFramebuffer() { return this; }, defaultReadFramebuffer() { return this; },
    blitFramebuffer(mask: number) { assert.equal(mask, 256); shadowCopies++; return this; },
    viewport(...rect: number[]) { viewport = rect; return this; }, disable() { return this; }, enable() { return this; }, depthMask() { return this; },
};
const renderer = {
    app, gl: { getParameter: () => [0, 0, 640, 480], isEnabled: () => false, clear() {}, drawBuffers() {} },
    skyboxModel: -1,
    stats: { frameCount: 1 },
    autoFogDepth: true, autoFogDepthFactor: 0.85, fogDepth: 24,
    playerPosUni: [0, 0], getFrameRenderDistanceTiles: () => 50, getPlayerRawPlane: () => 0,
    osrsClient: { isLoggedIn: () => true, clientPlugins: { gpuSettings: () => undefined, realWeather: () => weatherOptions, hdSettings: () => plugin.hdSettings(),
        scenerySettings: () => sceneryFog ? { drawDistance: 50, detailDistance: 25, fog: sceneryFog, fogHeight: 16 } : undefined },
        camera: { projectionType: ProjectionType.PERSPECTIVE, viewMatrix: [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1] } },
    mapManager: { visibleMaps: [], visibleMapCount: 0, getGridTileBounds: () => ({ minX: -16, minY: -24, maxX: 80, maxY: 104 }) },
    textureIdIndexMap: new Map(),
    sampleHeightAtExactPlane: () => { terrainSamples++; return terrainHeight; }, shouldUseDirectTextureScenePass: () => true,
    framebuffer: {}, textureFramebuffer: {},
    // The swap lands when the test calls finishRebuild (a real compile takes frames).
    rebuildScenePrograms: () => { rebuilds++; return { then: (done: () => void) => { finishRebuild = done; } }; },
    renderOpaquePass: () => {
        assert.deepEqual(viewport, [0, 0, 2048, 2048]);
        assert.equal(values.get("u_hdShadowPass"), true);
        assert.equal(values.get("u_hdEnabled"), true);
        assert.equal(values.get("u_hdShadowStrength"), 0.5);
        assert.deepEqual(values.get("u_hdGrading"), [1, 1, 0.6, 0]);
        shadows++;
    }, renderTransparentPass() {},
};
assert.equal(plugin.transformSceneProgram(["vertex", "fragment"])[1], "fragment", "HD off compiles no HD code");
const originalRandom = Math.random;
Math.random = () => 0;
plugin.sceneProgramsReady(renderer, [program]);
Math.random = originalRandom;
assert.deepEqual(program.samplers, { u_textures: 0, u_hdShadowMap: 1, u_hdMaterials: 2, u_hdTextures: 3, u_hdDetailTextures: 4,
    u_hdLightGrid: 5 },
    "Keep units free for the HD samplers so draw calls already hold their textures");
plugin.beforeSceneRender(renderer, () => actorShadows++);
assert.equal(shadows, 0);
assert.equal(programBinds, 0, "Plain programs take no HD uniforms");
assert.equal(created, 2, "With HD off only the two 1x1 placeholders exist: no HD materials or shadow maps");
assert.equal(rebuilds, 0);
plugin.setEnabledState(true);
plugin.beforeSceneRender(renderer, () => actorShadows++);
plugin.beforeSceneRender(renderer, () => actorShadows++);
assert.equal(rebuilds, 1, "Enabling HD recompiles the scene programs, once");
assert.equal(shadows, 0, "No HD pass while the plain programs draw");
finishRebuild();
programBinds = 0;
plugin.beforeSceneRender(renderer, () => actorShadows++);
assert.equal(programBinds, 2, "Bind once for shadow uniforms and once to restore the scene pass");
assert.equal(shadows, 1);
assert.equal(terrainSamples, 82, "first frame samples 81 mist points and the shadow target");
assert.deepEqual(values.get("u_hdFog"), [45, 50, 125], "HD uses upstream indoor fallback fog at an unmatched map coordinate");
assert.deepEqual(values.get("u_hdFogBounds"), [-15, -23, 79, 103], "Standalone HD uses the padded scene boundary");
assert.deepEqual((values.get("u_hdWaterFeatures") as number[]).slice(0, 2), [1, 1], "Caustics and celestial reflections start enabled");
assert.deepEqual(viewport, [0, 0, 640, 480], "Restore scene viewport after the smaller shadow pass");
assert.equal(actorShadows, 1);
assert.equal(shadowCopies, 1);
assert.equal(app.target, renderer.textureFramebuffer, "Restore the active direct-texture target");
assert.equal(values.get("u_hdShadowPass"), false);
const shadowMatrix = Array.from(values.get("u_hdShadowMatrix") as Float32Array);
for (const i of [12, 13]) assert.equal(shadowMatrix[i] * 1024, Math.round(shadowMatrix[i] * 1024), "Snap the shadow projection to texels");
frameTime = 8;
renderer.playerPosUni[0] = 0.1;
programBinds = 0;
plugin.beforeSceneRender(renderer, () => actorShadows++);
assert.equal(shadows, 1, "Reuse the shadow map between 15 Hz updates");
assert.equal(terrainSamples, 163, "sub-tile movement resamples the mist target");
assert.equal(actorShadows, 2, "Moving actor shadows must use the current pose every frame");
assert.equal(shadowCopies, 2, "Replace previous actor depth with cached world depth");
assert.equal(programBinds, 2);
assert.deepEqual(Array.from(values.get("u_hdShadowMatrix") as Float32Array), shadowMatrix);
assert.equal((values.get("u_hdLightPositions[0]") as Float32Array).length, 16 * 4);
frameTime = 68;
plugin.beforeSceneRender(renderer, () => actorShadows++);
assert.equal(shadows, 2, "Refresh moving shadows at the next deadline");
assert.equal(terrainSamples, 164, "stationary frames reuse mist samples while refreshing the shadow target");
renderer.playerPosUni[0] = 10;
plugin.beforeSceneRender(renderer, () => actorShadows++);
assert.equal(shadows, 3, "Teleporting must refresh shadows immediately");
plugin.configManager.setConfigValue(HdConfig, "underwaterCaustics", false);
plugin.onConfigChanged({ getGroup: () => HdConfig.group });
plugin.beforeSceneRender(renderer, () => {});
assert.deepEqual((values.get("u_hdWaterFeatures") as number[]).slice(0, 2), [0, 1], "Disabling caustics keeps water reflections");
plugin.configManager.setConfigValue(HdConfig, "waterSpecularReflections", false);
plugin.onConfigChanged({ getGroup: () => HdConfig.group });
plugin.beforeSceneRender(renderer, () => {});
assert.deepEqual((values.get("u_hdWaterFeatures") as number[]).slice(0, 2), [0, 0], "Water reflections have their own toggle");
plugin.configManager.setConfigValue(HdConfig, "playerLight", true);
plugin.configManager.setConfigValue(HdConfig, "playerLightRange", 12);
plugin.configManager.setConfigValue(HdConfig, "playerLightFadeStart", 50);
plugin.configManager.setConfigValue(HdConfig, "playerLightStrength", 200);
plugin.onConfigChanged({ getGroup: () => HdConfig.group });
plugin.beforeSceneRender(renderer, () => {});
assert.deepEqual(Array.from(values.get("u_hdPlayerLight") as Float32Array), [10, -1.25, 0, 12]);
assert.deepEqual(Array.from(values.get("u_hdPlayerLightParams") as Float32Array), [2, 0.5, 0, 0]);
plugin.configManager.setConfigValue(HdConfig, "playerLight", false);
plugin.onConfigChanged({ getGroup: () => HdConfig.group });
plugin.beforeSceneRender(renderer, () => {});
assert.deepEqual(Array.from(values.get("u_hdPlayerLightParams") as Float32Array), [0, 0, 0, 0]);
renderer.playerPosUni = [3600, 3350]; // Darkmeyer has authored ground fog.
terrainHeight = 2;
renderer.skyboxModel = 61359;
plugin.beforeSceneRender(renderer, () => {});
assert.deepEqual(values.get("u_hdFog"), [0, -1, 0]);
assert.equal((values.get("u_hdGroundFog") as number[])[2], 0.5);
assert.equal((values.get("u_hdMist") as number[])[1], 0.4, "HD mist follows authored opacity");
weatherOptions = { ...weatherDefaults, lighting: false, weather: true };
plugin.beforeSceneRender(renderer, () => {});
assert.equal((values.get("u_hdGroundFog") as number[])[2], 0, "Real Weather takes over outdoor ground fog");
assert.equal((values.get("u_hdMist") as number[])[1], 0, "Real Weather also takes over outdoor HD mist");
weatherOptions = undefined;
plugin.beforeSceneRender(renderer, () => {});
assert.equal((values.get("u_hdMist") as number[])[1], 0.4, "Disabling Real Weather restores authored HD mist");
sceneryFog = { mode: "off" };
plugin.beforeSceneRender(renderer, () => {});
assert.deepEqual(values.get("u_hdFog"), [0, -1, 0]);
assert.equal((values.get("u_hdGroundFog") as number[])[2], 0, "Distant World Fog Off clears ground fog even with a retained skybox");
assert.equal((values.get("u_hdMist") as number[])[1], 0);
sceneryFog = { mode: "custom", start: 30, end: 40 };
plugin.beforeSceneRender(renderer, () => actorShadows++);
assert.deepEqual(values.get("u_hdFog"), [30, 40, 0], "Distant World's fog range bypasses HD haze and edge fading");
sceneryFog = undefined;
renderer.skyboxModel = -1;
// Verify the actual WebGL uniform update while switching between adjacent indoor areas.
for (const [x, z] of [[1760, 5168], [1760, 5090], [1240, 1226], [3165, 9563]]) {
    renderer.playerPosUni = [x, z];
    plugin.configManager.setConfigValue(HdConfig, "daylightCycle", "day");
    plugin.configManager.setConfigValue(HdConfig, "darkAreaBrightness", 100);
    plugin.onConfigChanged({ getGroup: () => HdConfig.group });
    plugin.beforeSceneRender(renderer, () => {});
    const baseline = Array.from(values.get("u_hdAmbient") as Float32Array);
    plugin.configManager.setConfigValue(HdConfig, "daylightCycle", "night");
    plugin.configManager.setConfigValue(HdConfig, "nightBrightness", 200);
    plugin.onConfigChanged({ getGroup: () => HdConfig.group });
    plugin.beforeSceneRender(renderer, () => {});
    assert.deepEqual(Array.from(values.get("u_hdAmbient") as Float32Array), baseline);
    plugin.configManager.setConfigValue(HdConfig, "darkAreaBrightness", 200);
    plugin.onConfigChanged({ getGroup: () => HdConfig.group });
    plugin.beforeSceneRender(renderer, () => {});
    assert.ok(Array.from(values.get("u_hdAmbient") as Float32Array)
        .every((value, index) => Math.abs(value - 2 * baseline[index]) < 1e-6));
}
plugin.configManager.setConfigValue(HdConfig, "daylightCycle", "default");
plugin.configManager.setConfigValue(HdConfig, "nightBrightness", 100);
plugin.configManager.setConfigValue(HdConfig, "darkAreaBrightness", 100);
plugin.onConfigChanged({ getGroup: () => HdConfig.group });
frameTime = 136;
renderer.renderOpaquePass = () => { throw new Error("draw failed"); };
assert.throws(() => plugin.beforeSceneRender(renderer, () => {}), /draw failed/);
assert.equal(values.get("u_hdShadowPass"), false, "Restore shadow state even after a failed draw");
assert.equal(app.target, renderer.textureFramebuffer);
plugin.setEnabledState(false);
plugin.beforeSceneRender(renderer, () => {});
assert.equal(rebuilds, 2, "Disabling HD recompiles the plain programs");
assert.equal(values.get("u_hdEnabled"), false, "The HD programs draw plain until the swap");
assert.equal(deleted, 7, "Disabling HD frees the shadow targets, lookup and material arrays");
finishRebuild();
programBinds = 0;
plugin.beforeSceneRender(renderer, () => {});
assert.equal(programBinds, 0);
assert.equal(deleted, 7, "Plain frames retain their placeholders without disposing HD resources twice");
const createdWhileDisabled = created;
renderer.renderOpaquePass = () => {};
plugin.setEnabledState(true);
plugin.beforeSceneRender(renderer, () => {});
finishRebuild();
plugin.beforeSceneRender(renderer, () => {});
assert.equal(created - createdWhileDisabled, 7, "Re-enabling HD rebuilds the released scene resources");
function checkWeatherReflections(host: typeof renderer, sky: Float32Array) {
    const [x, z] = host.playerPosUni;
    const frame = sampleWeatherSceneSky(host, environmentAt(host, x, z), weatherOptions);
    assert.ok(frame, "Real Weather owns the outdoor sky");
    assert.deepEqual(sky.slice(0, 4), new Float32Array([frame.sunDirection[0], -frame.sunDirection[1], frame.sunDirection[2], -1]));
    assert.deepEqual(sky.slice(4, 8), new Float32Array([frame.moonDirection[0], -frame.moonDirection[1], frame.moonDirection[2], frame.moonPhase]));
    const transmission = 1 - 0.78 * frame.cloud;
    assert.equal(sky[16], Math.fround((1 - frame.night) * transmission));
    assert.equal(sky[22], Math.fround(frame.night * transmission));
    assert.equal(sky[23], 1);
    assert.equal(sky[47], 0, "Legacy HD lightning is off by default");
    return frame;
}

renderer.playerPosUni = [3220, 3220];
plugin.configManager.setConfigValue(HdConfig, "daylightCycle", "day");
plugin.configManager.setConfigValue(HdConfig, "waterSpecularReflections", true);
plugin.onConfigChanged({ getGroup: () => HdConfig.group });
plugin.beforeSceneRender(renderer, () => {});
const glSky = () => values.get("u_hdSky[0]") as Float32Array;
assert.equal(glSky()[3], 1, "117 HD supplies its own sky when Real Weather is off");
weatherOptions = { ...weatherDefaults, previewTime: "Night", previewWeather: "Rain" };
renderer.stats.frameCount++;
renderer.skyboxModel = 61359;
plugin.beforeSceneRender(renderer, () => {});
assert.equal(values.get("u_hdWeatherLighting"), true);
assert.ok(checkWeatherReflections(renderer, glSky()).night > 0.9);
assert.ok((values.get("u_hdFog") as number[])[1] > 0, "Weather-owned sky uses outdoor fog despite a scripted model");
assert.equal(plugin.drawSceneBackground(renderer), true, "Weather owns the background even after an HD sky was visible");
renderer.playerPosUni = [1288, 1240];
renderer.stats.frameCount++;
plugin.beforeSceneRender(renderer, () => {});
assert.equal(values.get("u_hdWeatherLighting"), false);
assert.equal(glSky()[3], 0, "An authored indoor scripted sky is retained");
assert.deepEqual(values.get("u_hdFog"), [0, -1, 0]);
assert.equal(plugin.drawSceneBackground(renderer), false);
weatherOptions = { ...weatherOptions, lighting: false };
renderer.playerPosUni = [3220, 3220];
renderer.skyboxModel = -1;
renderer.stats.frameCount++;
plugin.beforeSceneRender(renderer, () => {});
assert.equal(glSky()[3], 1, "Pausing weather lighting restores HD's sky");
const originalDateNow = Date.now;
let lightningTime = originalDateNow();
Date.now = () => lightningTime;
try {
    renderer.playerPosUni = [3550, 3290]; // Barrows has authored lightning.
    plugin.configManager.setConfigValue(HdConfig, "legacyLightning", true);
    plugin.onConfigChanged({ getGroup: () => HdConfig.group });
    weatherOptions = undefined;
    renderer.stats.frameCount++;
    plugin.beforeSceneRender(renderer, () => {});
    assert.equal(glSky()[47], 0);
    lightningTime += 40;
    weatherOptions = { ...weatherDefaults, previewTime: "Day", previewWeather: "Clear" };
    renderer.stats.frameCount++;
    plugin.beforeSceneRender(renderer, () => {});
    assert.equal(glSky()[3], -1);
    assert.equal(glSky()[47], 7, "Real Weather keeps the scheduled HD lightning flash");
    plugin.configManager.setConfigValue(HdConfig, "legacyLightning", false);
    plugin.onConfigChanged({ getGroup: () => HdConfig.group });
    plugin.beforeSceneRender(renderer, () => {});
    assert.equal(glSky()[47], 0, "Disabling legacy lightning clears the flash with Real Weather active");
} finally {
    Date.now = originalDateNow;
}
weatherOptions = undefined;
clearWeatherFrame(renderer);
plugin.disposeRenderer(renderer);
assert.equal(deleted, created, "Disposing the renderer releases both rebuilt resources and placeholders");
assert.equal(new HdPlugin().isEnabled(), false, "Disabled by default");
performance.now = originalNow;

const { HdMaterials, HD_LOOKUP_WIDTH, HD_TEXTURE_SIZE, resolveHdModelMaterial, resolveHdTextureSize, uploadHdTextureMips } = require("../game/plugins/hd/HdMaterials");
const { HD_MATERIALS, HD_GROUND_MATERIALS, HD_DETAIL_TEXTURES, HD_DISPLACEMENT_MAPS, HD_SEASONAL_MODEL_MATERIALS } = require("../game/plugins/hd/HdMaterialData");
assert.equal(HD_DETAIL_TEXTURES.length, 0, "The upstream pack uses the normal 256px atlas");
for (const material of [...HD_MATERIALS, ...HD_GROUND_MATERIALS]) {
    for (const file of [material.file, material.normal]) {
        if (file) assert.ok(!file.includes("/local/"), "Upstream materials must not retain photographic overrides");
    }
}
assert.equal(new Set([13, 17, 18].map(id => HD_GROUND_MATERIALS.find((m: any) => m.id === id).file)).size, 3,
    "Stone patterns, Falador paving and jagged tiles retain their distinct upstream textures");
for (const id of [6, 16, 44, 45, 50, 55]) {
    assert.equal(HD_MATERIALS.find((m: any) => m.id === id).params[0], 0, "Roofs, including the wood-grain replacement, stay matte");
}
for (const id of [1, 2, 3, 4, 5]) {
    assert.equal(HD_GROUND_MATERIALS.find((m: any) => m.id === id).params[0], 0, "Dry natural ground stays matte");
}
const images: any[] = [];
(globalThis as any).Image = class { onload: any; src = ""; constructor() { images.push(this); } };
(globalThis as any).document = { createElement: () => ({ getContext: () => ({
    setTransform() {}, drawImage() {},
    getImageData: (_x: number, _y: number, width: number, height: number) => ({
        data: new Uint8ClampedArray(width * height * 4).fill(192),
    }),
}) }) };
let lookup: Float32Array;
let atlasDeletes = 0;
const atlasWidths: number[] = [];
const materialState = new HdMaterials({
    gl: textureGl,
    createTexture2D: () => ({ data: (data: Float32Array) => { lookup = data.slice(); }, delete() {} }),
    createTextureArray: (mips: unknown[], width: number, height: number, depth: number, options: any) => {
        assert.ok(width === 128 || width === HD_TEXTURE_SIZE || width === 512);
        assert.equal(height, width);
        assert.ok(depth <= 256 && depth < width * 2, "Stay within the minimum layer limit and PicoGL's mip allocation");
        assert.deepEqual(mips, []);
        assert.equal(options.maxAnisotropy, 8);
        atlasWidths.push(width);
        return { width, texture: {}, bind() {}, delete: () => atlasDeletes++ };
    },
} as any);
const layers = new Map([[2, 5], [3, 0], [8, 12]]);
const { HD_AUTHORED_MATERIALS, HD_AUTHORED_MATERIAL_VARIANTS } = require("../game/plugins/hd/HdMaterialData");
materialState.update(layers, 8, "HD");
const metadata = (layer: number) => Array.from(lookup!.slice((HD_LOOKUP_WIDTH + layer) * 4, (HD_LOOKUP_WIDTH + layer + 1) * 4));
assert.deepEqual(metadata(0), [0, 0, 0, 1], "An exhausted cache layer must not turn every untextured floor into wood");
assert.equal(metadata(5)[0], 0, "Use the cache texture until the HD image loads");
const authored = (slot: number) => metadata(HD_AUTHORED_LOOKUP_OFFSET + slot);
assert.equal(authored(1)[1], HD_AUTHORED_FORCE | HD_AUTHORED_NONE);
assert.equal(authored(2)[1], HD_AUTHORED_FORCE | HD_AUTHORED_METADATA_ONLY);
assert.equal(authored(7)[1] >> HD_AUTHORED_CACHE_LAYER_SHIFT, 12, "Resolve the authored cache ID to its atlas layer");
assert.equal(authored(129)[0], 0, "An authored file remains inactive until its upload");
assert.equal(materialState.authoredAlphaReady(129, true), false);
const projectedRock = HD_AUTHORED_MATERIALS.find((m: any) => m.id === 129);
images.find(image => image.src === projectedRock.file).onload();
images.find(image => image.src === projectedRock.displacementMap.file).onload();
materialState.update(layers, 8, "HD");
assert.ok(authored(129)[0] > 0);
assert.equal(materialState.authoredAlphaReady(129, true), true);
assert.equal(materialState.authoredAlphaReady(129, false), false, "Model textures off keeps the stock draw pass");
assert.equal(materialState.authoredAlphaReady(1, true), false, "Explicit NONE has no image to move to a blend pass");
const projectedOffset = (2 * HD_LOOKUP_WIDTH + HD_AUTHORED_LOOKUP_OFFSET + 129) * 4;
assert.ok(lookup![projectedOffset] > 0);
assert.equal(lookup![projectedOffset + 2], 2);
assert.ok(Math.abs(lookup![projectedOffset + 3] - 1.3) < 1e-6);

const brick = HD_MATERIALS.find((m: any) => m.id === 2);
const redLeaves = HD_AUTHORED_MATERIAL_VARIANTS.find(([season, , material]: [string, boolean, any]) =>
    season === "AUTUMN" && material.id === 22)[2];
const redLeavesPng = fs.readFileSync(redLeaves.file);
assert.deepEqual([...redLeavesPng.subarray(24, 26)], [8, 3], "The bundled PNG uses 8-bit palette indices");
const redLeavesData: Buffer[] = [];
let redLeavesAlpha = Buffer.alloc(0);
for (let offset = 8; offset < redLeavesPng.length;) {
    const length = redLeavesPng.readUInt32BE(offset);
    const type = redLeavesPng.toString("ascii", offset + 4, offset + 8);
    const data = redLeavesPng.subarray(offset + 8, offset + 8 + length);
    if (type === "IDAT") redLeavesData.push(data);
    if (type === "tRNS") redLeavesAlpha = data;
    offset += length + 12;
}
const redLeavesRow = inflateSync(Buffer.concat(redLeavesData));
const filter = redLeavesRow[0];
assert.ok(filter <= 4);
const rowAlpha = new Uint8Array(128);
let left = 0;
for (let x = 0; x < rowAlpha.length; x++) {
    // On the PNG's first row the previous row is zero, including its Paeth predictor inputs.
    const predictor = filter === 1 || filter === 4 ? left : filter === 3 ? left >> 1 : 0;
    left = (redLeavesRow[x + 1] + predictor) & 255;
    rowAlpha[x] = redLeavesAlpha[left] ?? 255;
}
// Cache oak 10820 uses U=0 on its upper side seam. Both shaders scale around the texture centre.
const seam = Math.floor((0.5 - 0.5 / redLeaves.params[2]) * rowAlpha.length);
assert.equal(rowAlpha[seam], 0);
assert.equal(rowAlpha[rowAlpha.length - 1 - seam], 255);
const materialDocument = (globalThis as any).document;
let transforms: number[][];
try {
    (globalThis as any).document = {
        createElement: () => {
            let reflected = false;
            return {
                set width(_value: number) { reflected = false; },
                set height(_value: number) { reflected = false; },
                getContext: () => ({
                    setTransform(...transform: number[]) {
                        reflected = transform[0] === -1;
                        transforms.push(transform);
                    },
                    drawImage() {},
                    getImageData(_x: number, _y: number, width: number, height: number) {
                        const data = new Uint8ClampedArray(width * height * 4);
                        if (width === rowAlpha.length) {
                            for (let column = 0; column < width; column++) {
                                data[column * 4 + 3] = rowAlpha[reflected ? width - 1 - column : column];
                            }
                        }
                        return { data };
                    },
                }),
            };
        },
    };
    const uploadedSeam = (file: string) => {
        transforms = [];
        let alpha = -1;
        assert.ok(uploadHdTextureMips(file, {}, 128, (pixels: Uint8ClampedArray, _width: number, mip: number) => {
            if (mip === 0) alpha = pixels[seam * 4 + 3];
        }));
        return alpha;
    };
    assert.equal(uploadedSeam(redLeaves.file), 255, "The real leaf image keeps the oak's upper seam opaque");
    assert.deepEqual(transforms!, Array.from({ length: 8 }, (_, mip) => [-1, 0, 0, 1, 128 >> mip, 0]),
        "Each mip uses the same source orientation");
    const legacyWillow = HD_SEASONAL_MODEL_MATERIALS.find(([season, , material]: [string, boolean, any]) =>
        season === "AUTUMN" && material.id === 30)[2];
    const baseLeaf = HD_AUTHORED_MATERIALS.find((m: any) => m.id === 16);
    assert.equal(uploadedSeam(legacyWillow.file), 255);
    assert.equal(uploadedSeam(baseLeaf.file), 255, "The alternate base image shares its seasonal material convention");
    const roof = HD_SEASONAL_MODEL_MATERIALS.find(([, , material]: [string, boolean, any]) => material.id === 27)[2];
    for (const file of [brick.file, roof.file, HD_AUTHORED_MATERIALS.find((m: any) => m.id === 232).file]) {
        assert.equal(uploadedSeam(file), 0, "Non-foliage atlas images retain their source orientation");
        assert.equal(transforms!.length, 0);
    }
} finally {
    (globalThis as any).document = materialDocument;
}

images.find(image => image.src === brick.file).onload();
materialState.update(layers, 8, "HD");
assert.ok(metadata(5)[0] > 0, "A loaded upstream wall selects the 256px array");
assert.equal(metadata(5)[1], 0, "Upstream masonry retains cache UVs and normal lighting");
assert.equal(metadata(5)[2], 0, "Keep geometric normals until the normal image loads");
images.find(image => image.src === brick.normal).onload();
materialState.update(layers, 8, "HD");
assert.ok(metadata(5)[2] > 0);
const displacementOffset = (2 * HD_LOOKUP_WIDTH + 5) * 4;
assert.equal(lookup![displacementOffset], 0, "A material samples no height layer before upload");
const displacement = HD_DISPLACEMENT_MAPS.get(brick.file);
images.find(image => image.src === displacement.file).onload();
materialState.update(layers, 8, "HD");
assert.ok(lookup![displacementOffset] > 0, "The displacement image is published once loaded");
assert.ok(Math.abs(lookup![displacementOffset + 1] - 0.05) < 1e-6);
const uploadsBeforeRemap = atlasUploads;
layers.set(2, 9);
materialState.update(layers, 8, "HD");
assert.equal(metadata(5)[0], 0);
assert.ok(metadata(9)[0] > 0, "Follow cache-layer remaps without reuploading image pixels");
assert.equal(atlasUploads, uploadsBeforeRemap);
const cape = HD_MATERIALS.find((material: any) => material.id === 59);
const legacyCape = resolveHdModelMaterial(cape, "LEGACY");
layers.set(59, 7);
for (const file of [cape.file, legacyCape.file]) images.find(image => image.src === file).onload();
materialState.update(layers, 8, "HD");
const capeLayer = metadata(7)[0];
assert.ok(capeLayer > 0);
materialState.update(layers, 8, "LEGACY");
assert.ok(metadata(7)[0] > 0 && metadata(7)[0] !== capeLayer, "The legacy cape selects its own atlas layer");
materialState.update(layers, 8, "VANILLA");
assert.deepEqual(metadata(7), [0, 0, 0, 1], "Vanilla cape uses the cache material and original shading");
const uploadsBeforeDispose = atlasUploads;
changedTextureParameters.length = 0;
materialState.update(layers, 0, "VANILLA");
assert.deepEqual(changedTextureParameters, [
    [textureGl.TEXTURE_2D_ARRAY, textureGl.TEXTURE_MIN_FILTER, textureGl.NEAREST],
    [textureGl.TEXTURE_2D_ARRAY, textureGl.TEXTURE_MAG_FILTER, textureGl.NEAREST],
    [textureGl.TEXTURE_2D_ARRAY, textureGl.TEXTURE_MIN_FILTER, textureGl.NEAREST],
    [textureGl.TEXTURE_2D_ARRAY, textureGl.TEXTURE_MAG_FILTER, textureGl.NEAREST],
], "Turning filtering off changes both sampler configurations");
assert.equal(atlasUploads, uploadsBeforeDispose, "Sampler changes reuse existing pixels");
layers.set(30, 10);
layers.set(27, 11);
for (const [, , material] of HD_SEASONAL_MODEL_MATERIALS) {
    if (material.id === 30 || material.id === 27) images.find(image => image.src === material.file).onload();
}
materialState.update(layers, 8, "VANILLA", "AUTUMN", true);
const autumnWillow = metadata(10)[0];
assert.ok(autumnWillow > 0 && metadata(11)[0] === 0);
assert.equal(metadata(10)[1] & 8, 8, "Seasonal foliage uses its own texture gate");
assert.equal(metadata(10)[1] & HD_MATERIAL_ALPHA_CUTOUT, HD_MATERIAL_ALPHA_CUTOUT, "The legacy willow replacement uses cutout depth writes");
images.find(image => image.src === redLeaves.file).onload();
materialState.update(layers, 8, "VANILLA", "AUTUMN", true);
assert.ok(authored(22)[0] > 0);
assert.equal(authored(22)[1] & HD_MATERIAL_ALPHA_CUTOUT, HD_MATERIAL_ALPHA_CUTOUT, "Authored foliage uses the same cutoff");
assert.equal(authored(232)[1] & HD_MATERIAL_ALPHA_CUTOUT, 0, "Authored droplets keep smooth alpha blending");
materialState.update(layers, 8, "VANILLA", "WINTER", true);
assert.ok(metadata(10)[0] > 0 && metadata(10)[0] !== autumnWillow && metadata(11)[0] > 0);
materialState.update(layers, 8, "VANILLA", "WINTER", false);
assert.ok(metadata(10)[0] === 0 && metadata(11)[0] > 0, "Foliage does not control winter roofs");
assert.equal(authored(22)[1] & HD_MATERIAL_ALPHA_CUTOUT, 0, "The stock fallback keeps its cache alpha rules");
const winterRoofLayer = metadata(11)[0];
const originalAtlas = materialState.textures;
materialState.update(layers, 8, "VANILLA", "WINTER", false, "RES_128");
assert.notEqual(materialState.textures, originalAtlas);
assert.equal(atlasWidths.at(-1), 128);
assert.equal(atlasDeletes, 1, "A resolution change releases the previous atlas");
assert.equal(metadata(11)[0], winterRoofLayer, "The resized atlas republishes decoded source images");
materialState.update(layers, 8, "VANILLA", "WINTER", false, "RES_128");
assert.equal(atlasDeletes, 1, "Repeated frames reuse the resized atlas");
materialState.update(layers, 8, "VANILLA", "WINTER", false, "RES_256");
assert.equal(atlasWidths.at(-1), 256);
assert.equal(metadata(11)[0], winterRoofLayer);
assert.equal(resolveHdTextureSize("RES_256", 128), 128);
const uploadsAfterSeasonalImages = atlasUploads;
materialState.dispose();
images.find(image => image.src === brick.file).onload();
assert.equal(atlasUploads, uploadsAfterSeasonalImages, "Ignore image completions after renderer disposal");

const { createHdWebGPUExtension } = require("../game/plugins/hd/webgpu/HdWebGPU");
const gpuOptions = readHdOptions(plugin.configManager.getConfig(HdConfig));
gpuOptions.shadowMode = "OFF";
gpuOptions.dynamicLights = "NONE";
gpuOptions.textureResolution = "RES_256";
gpuOptions.seasonalTheme = "SUMMER";
let gpuLookup: Float32Array;
let gpuUniforms: Float32Array;
const uploadedGpuLayers = new Map<unknown, Set<number>>();
const gpuDevice = {
    limits: { maxTextureDimension2D: 4096 },
    createBuffer: () => ({ destroy() {} }), createSampler: () => ({}),
    queue: {
        writeBuffer(_buffer: unknown, _offset: number, data: ArrayBufferView) {
            if (data instanceof Float32Array) gpuUniforms = data.slice();
        },
        writeTexture(destination: { texture: unknown; origin?: number[] }, data: ArrayBufferView) {
            if (data instanceof Float32Array) gpuLookup = data.slice();
            const layer = destination.origin?.[2];
            if (layer === undefined) return;
            const layers = uploadedGpuLayers.get(destination.texture) ?? new Set<number>();
            layers.add(layer);
            uploadedGpuLayers.set(destination.texture, layers);
        },
    },
    createTexture({ size, mipLevelCount }: { size: number[]; mipLevelCount?: number }) {
        return { width: size[0], depthOrArrayLayers: size[2] ?? 1, mipLevelCount: mipLevelCount ?? 1, destroyed: false,
            createView({ dimension }: GPUTextureViewDescriptor = {}) { return { texture: this, dimension }; },
            destroy() { this.destroyed = true; } };
    },
};
let hdGpuEnabled = false;
Math.random = () => 0;
const hdGpu = createHdWebGPUExtension(() => hdGpuEnabled, () => gpuOptions, { device: gpuDevice, textureIdIndexMap: layers });
Math.random = originalRandom;
const hdGpuAtlas = () => hdGpu.bindGroupEntries.find((entry: GPUBindGroupEntry) => entry.binding === 8).resource;
const depthAtlas = () => hdGpu.depthBindGroupEntries.find((entry: GPUBindGroupEntry) => entry.binding === 8).resource;
const gpuPlaceholder = hdGpuAtlas();
assert.equal(hdGpu.isActive(), false);
assert.equal(gpuPlaceholder.texture.width, 1, "A cold disabled WebGPU client only binds a one-pixel material atlas");
assert.equal(gpuPlaceholder.texture.depthOrArrayLayers, 1);
assert.equal(gpuPlaceholder.texture.mipLevelCount, 1);
assert.equal(gpuPlaceholder.dimension, "2d-array");
assert.equal(depthAtlas(), gpuPlaceholder);
const gpuDetail = hdGpu.bindGroupEntries.find((entry: GPUBindGroupEntry) => entry.binding === 10).resource;
assert.equal(gpuDetail.texture.width, 1, "The upstream pack has no detail textures, so only a fallback is needed");
hdGpuEnabled = true;
assert.equal(hdGpu.isActive(), true);
assert.equal(hdGpu.updateBindings(), true, "Activation replaces the small atlas in both bind groups");
const oldGpuAtlas = hdGpuAtlas();
assert.equal(oldGpuAtlas.texture.width, 256);
assert.equal(gpuPlaceholder.texture.destroyed, true);
assert.equal(depthAtlas(), oldGpuAtlas);
assert.equal(hdGpu.updateBindings(), false);

const gpuRenderer = { ...renderer, getRoofPlaneLimit: () => 3, getSceneSkyColor: () => [0.6, 0.7, 1],
    shouldDrawScriptedSkybox: () => gpuRenderer.skyboxModel >= 0,
    osrsClient: { ...renderer.osrsClient, clientPlugins: { ...renderer.osrsClient.clientPlugins,
        hdEnabled: () => hdGpuEnabled, hdSettings: () => gpuOptions } } };
const newImagesAt = images.length;
hdGpu.prepareActorVisibility(gpuRenderer);
const winterRoof = HD_SEASONAL_MODEL_MATERIALS.find(([season, , material]: [string, boolean, any]) =>
    season === "WINTER" && material.id === 27)[2];
const gpuWinterRoof = () => gpuLookup![(HD_LOOKUP_WIDTH + 11) * 4];
images.slice(newImagesAt).find(image => image.src === winterRoof.file).onload();
hdGpu.prepareActorVisibility(gpuRenderer);
assert.equal(gpuWinterRoof(), 0, "Summer keeps the stock roof material");
gpuOptions.seasonalTheme = "WINTER";
hdGpu.prepareActorVisibility(gpuRenderer);
assert.ok(gpuWinterRoof() > 0, "Winter selects the asynchronously loaded roof texture");
const originalWinterGpuLayer = gpuWinterRoof();
gpuOptions.textureResolution = "RES_128";
assert.equal(hdGpu.updateBindings(), true, "The renderer must refresh bind groups when the HD atlas changes");
assert.equal(oldGpuAtlas.texture.destroyed, true);
assert.equal(hdGpuAtlas().texture.width, 128);
assert.equal(depthAtlas(), hdGpuAtlas());
hdGpu.prepareActorVisibility(gpuRenderer);
assert.equal(gpuWinterRoof(), originalWinterGpuLayer, "The new atlas retains the selected winter texture");
assert.ok(uploadedGpuLayers.get(hdGpuAtlas().texture)?.has(originalWinterGpuLayer), "The replacement atlas receives the ready pixels");
assert.equal(hdGpu.updateBindings(), false);
gpuOptions.daylightCycle = "day";
gpuRenderer.playerPosUni = [3220, 3220];
hdGpu.prepareActorVisibility(gpuRenderer);
const gpuSky = () => gpuUniforms.slice(200, 200 + HD_SKY_FLOATS);
assert.equal(gpuSky()[3], 1);
weatherOptions = { ...weatherDefaults, previewTime: "Day", previewWeather: "Rain" };
gpuRenderer.stats.frameCount++;
gpuRenderer.skyboxModel = 61359;
hdGpu.prepareActorVisibility(gpuRenderer);
assert.equal(gpuUniforms[47], 1, "Real Weather owns scene fog");
const rainyDay = checkWeatherReflections(gpuRenderer, gpuSky());
assert.ok(rainyDay.cloud > 0.1 && rainyDay.night < 0.1);
assert.ok(gpuUniforms[49] > 0, "Outdoor fog remains enabled while weather replaces the scripted model");
hdGpu.drawBackground(gpuRenderer, {}, 1); // A weather-owned sky must not create or draw the HD sky pass.
gpuRenderer.playerPosUni = [3600, 3350];
weatherOptions = undefined;
gpuRenderer.stats.frameCount++;
hdGpu.prepareActorVisibility(gpuRenderer);
assert.equal(gpuUniforms[54], 0.5);
assert.equal(gpuUniforms[193], Math.fround(0.4), "WebGPU mist follows authored opacity");
weatherOptions = { ...weatherDefaults, previewTime: "Day", previewWeather: "Rain", weather: true };
gpuRenderer.stats.frameCount++;
hdGpu.prepareActorVisibility(gpuRenderer);
assert.equal(gpuUniforms[54], 0, "Real Weather takes over outdoor WebGPU ground fog");
assert.equal(gpuUniforms[193], 0, "Real Weather also takes over outdoor WebGPU mist");
gpuRenderer.playerPosUni = [1288, 1240];
gpuRenderer.stats.frameCount++;
hdGpu.prepareActorVisibility(gpuRenderer);
assert.equal(gpuUniforms[47], 0);
assert.equal(gpuSky()[3], 0, "Preserve authored indoor skies");
assert.equal(gpuUniforms[49], -1);
weatherOptions = undefined;
gpuRenderer.playerPosUni = [3220, 3220];
gpuRenderer.skyboxModel = -1;
hdGpu.prepareActorVisibility(gpuRenderer);
assert.equal(gpuSky()[3], 1, "Disabling weather restores HD's sky");
lightningTime = originalDateNow();
Date.now = () => lightningTime;
try {
    gpuRenderer.playerPosUni = [3550, 3290];
    gpuOptions.legacyLightning = true;
    weatherOptions = { ...weatherDefaults, previewTime: "Day", previewWeather: "Clear" };
    gpuRenderer.stats.frameCount++;
    hdGpu.prepareActorVisibility(gpuRenderer);
    assert.equal(gpuSky()[47], 0);
    lightningTime += 40;
    gpuRenderer.stats.frameCount++;
    hdGpu.prepareActorVisibility(gpuRenderer);
    assert.equal(gpuSky()[3], -1);
    assert.equal(gpuSky()[47], 7, "WebGPU retains authored lightning while weather owns the sky");
    weatherOptions = undefined;
    gpuRenderer.stats.frameCount++;
    hdGpu.prepareActorVisibility(gpuRenderer);
    assert.equal(gpuSky()[47], 7, "Switching back to HD's sky preserves the same active flash");
} finally {
    Date.now = originalDateNow;
}
clearWeatherFrame(gpuRenderer);
hdGpu.dispose();

const { hdGroundMaterial, HdGroundMaterial } = require("../game/plugins/hd/HdGroundMaterials");
const { SceneTileModel } = require("../rs/scene/SceneTileModel");
const { SceneTile } = require("../rs/scene/SceneTile");
const { SceneBuffer } = require("../render/buffer/SceneBuffer");
const { FloatUtil } = require("../common/utils/FloatUtil");
const { Model } = require("../rs/model/Model");
const { buildActorNormals, ACTOR_VERTEX_STRIDE } = require("../render/buffer/ActorNormals");
const actor = new Model();
actor.verticesCount = 6;
actor.faceCount = 2;
actor.verticesX = new Int32Array([0, 128, 0, 0, 128, 0]);
actor.verticesY = new Int32Array([0, 0, -128, 0, 0, 0]);
actor.verticesZ = new Int32Array([0, 0, 0, 0, 0, 128]);
actor.indices1 = new Int32Array([0, 3]);
actor.indices2 = new Int32Array([1, 5]);
actor.indices3 = new Int32Array([2, 4]);
actor.faceColors = new Uint16Array([5000, 5000]);
actor.faceColors1 = actor.faceColors2 = actor.faceColors3 = new Int32Array([4000, 4000]);
const actorNormals = buildActorNormals(actor).slice();
assert.equal(actorNormals[0], actorNormals[3], "Coincident vertices across body parts share a smooth normal");
assert.equal(actorNormals[1], actorNormals[4]);
assert.notEqual(actorNormals[0], actorNormals[2], "Shared corners blend neighbouring face directions");
const actorBuffer = new SceneBuffer({} as any, new Map(), 16, true);
actorBuffer.addModel(actor, [{ index: 0, alpha: 255, priority: 0, textureId: -1 }]);
assert.equal(actorBuffer.vertexBuf.stride, ACTOR_VERTEX_STRIDE);
const actorWord = actorBuffer.vertexBuf.view.getUint32(12, true);
assert.equal(actorWord & 0xffff, 5000, "HD retains the original colour without baked light");
assert.equal(actorWord >>> 16, actorNormals[0]);
assert.equal(actorBuffer.vertexBuf.view.getUint32(4, true) >>> 15 & 0xffff, 4000, "Disabling HD keeps vanilla vertex colours");
actor.verticesX = actor.verticesX.map((x: number) => -x);
actor.verticesZ = actor.verticesZ.map((z: number) => -z);
assert.notEqual(buildActorNormals(actor)[0], actorNormals[0], "Normals follow animated vertex positions");
assert.equal(hdGroundMaterial(7, false, 10000), HdGroundMaterial.GRASS);
assert.equal(hdGroundMaterial(64, false, (8 << 10) | (5 << 7) | 32), HdGroundMaterial.GRASS, "Olive grass near the ditch must follow its colour instead of being forced to dirt");
assert.equal(hdGroundMaterial(10, true, 10000), HdGroundMaterial.GRAVEL);
assert.equal(hdGroundMaterial(6, true, 10000), HdGroundMaterial.NONE, "Water stays in the water renderer");
assert.equal(hdGroundMaterial(9999, false, 10000), HdGroundMaterial.NONE);
const tile = new SceneTile(0, 1, 1);
tile.tileModel = new SceneTileModel(2, 0, -1, 1, 1, 0, 0, 0, 0, 96, 96, 96, 96, 10000, 10000, 10000, 10000, 10000, 10000, 0, 0);
tile.tileModel.underlayId = 7;
tile.tileModel.overlayId = 10;
const sceneBuffer = new SceneBuffer({} as any, new Map(), 16, false, true);
sceneBuffer.addTerrainTile(tile, 0, 0);
let index = 0;
for (const face of tile.tileModel.faces) for (const vertex of face.vertices) {
    const offset = sceneBuffer.indices.get(index++) * sceneBuffer.vertexBuf.stride;
    const v0 = sceneBuffer.vertexBuf.view.getUint32(offset, true);
    const v2 = sceneBuffer.vertexBuf.view.getUint32(offset + 8, true);
    const material = Math.round(-FloatUtil.unpackFloat11((v0 >>> 11 & 63) | (v2 & 31) << 6) * 64);
    assert.equal(material, face.isOverlay ? HdGroundMaterial.GRAVEL : HdGroundMaterial.GRASS);
    assert.equal(v2 >>> 6 & 7, 0, "Ground recipes must not change face priorities");
}

if (process.argv[2]) {
    fs.writeFileSync(process.argv[2], `<!doctype html><title>HD shader check</title><pre id="result">Running</pre><script>
    (async () => { try {
        const gl = document.createElement('canvas').getContext('webgl2');
        if (!gl) throw Error('WebGL2 unavailable');
        const multiDraw = gl.getExtension('WEBGL_multi_draw');
        let count = 0;
        for (const [vertex, fragment] of ${JSON.stringify(programs)}) {
            if (vertex.includes('#define MULTI_DRAW') && !multiDraw) continue;
            const program = gl.createProgram();
            for (const [type, source] of [[gl.VERTEX_SHADER, vertex], [gl.FRAGMENT_SHADER, fragment]]) {
                const shader = gl.createShader(type); gl.shaderSource(shader, source); gl.compileShader(shader);
                if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS)) throw Error(gl.getShaderInfoLog(shader));
                gl.attachShader(program, shader);
            }
            gl.linkProgram(program);
            if (!gl.getProgramParameter(program, gl.LINK_STATUS)) throw Error(gl.getProgramInfoLog(program));
            count++;
        }
        document.getElementById('result').textContent = 'PASS: ' + count + ' shader programs linked';
    } catch (error) { document.getElementById('result').textContent = 'FAIL: ' + error; }
    document.querySelector('script').remove(); })();
    </script>`);
}
console.log("117 HD shader, water isolation and lifecycle tests passed");
