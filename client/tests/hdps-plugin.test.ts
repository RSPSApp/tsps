import "./browser-self";
import { ConfigManager } from "../runelite/client/config/ConfigManager";
import { CLIENT_TOKEN, PluginInjector } from "../runelite/client/plugins/PluginInjector";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { HdpsPlugin } from "../game/plugins/hdps/src/HdpsPlugin";
import { createHdpsProgram, HDPS_SCENE_SHADERS } from "../game/plugins/hdps/src/HdpsShader";
import { HDPS_COMPOSITE_WGSL } from "../game/plugins/hdps/src/HdpsWebGPU";
import { hdpsFog, HDPS_UNIFORM_FLOATS, writeHdpsFrame } from "../game/plugins/hdps/src/HdpsFrame";
import { HdpsConfig, percent } from "../game/plugins/hdps/src/HdpsConfig";
import { createMainShaderModule } from "../render/webgpu/shaders";
import { createActorShaderModule } from "../render/webgpu/shaders/actor.wgsl";
import { prependDefines } from "../render/shaders/ShaderUtil";
import { mat4 } from "gl-matrix";
import { hdpsMaterialColors, HDPS_MATERIAL_LAYERS, HDPS_MATERIAL_ROWS } from "../game/plugins/hdps/src/HdpsMaterials";
import { HDPS_BLOOM_WGSL } from "../game/plugins/hdps/src/HdpsBloom";
import { HDPS_SKY_VERTEX_GLSL, HDPS_SKY_FRAGMENT_GLSL, HDPS_SKY_WGSL } from "../game/plugins/hdps/src/HdpsSkyDraw";

// A standalone renderer must never start importing another rendering plugin again.
for (const file of fs.readdirSync(path.resolve(__dirname, "../game/plugins/hdps/src")).filter(file => file.endsWith(".ts"))) {
    const code = fs.readFileSync(path.resolve(__dirname, "../game/plugins/hdps/src", file), "utf8");
    assert.doesNotMatch(code, /from ["'][^"']*(?:\.\.\/hd\/|render\/environment)/, file);
}

function shader(file: string): string {
    return fs.readFileSync(file, "utf8").replace(/^#include "([^"]+)";?/gm,
        (_, include) => shader(path.resolve(path.dirname(file), include)));
}

const programs: { name: string; vertex: string; fragment: string }[] = [];
for (const kind of ["main", "player", "npc", "projectile"]) {
    for (const alpha of [false, true]) for (const multi of [false, true]) {
        const defines = [...(alpha ? ["DISCARD_ALPHA"] : []), ...(multi ? ["MULTI_DRAW"] : []),
            ...(kind === "main" ? ["WORLD_GEOMETRY"] : [])];
        const vertex = prependDefines(shader(path.resolve(__dirname, `../render/shaders/${kind}.vert.glsl`)), defines);
        const fragment = prependDefines(shader(path.resolve(__dirname, `../render/shaders/${kind === "player" ? "player" : "main"}.frag.glsl`)), defines);
        const result = createHdpsProgram([vertex, fragment]);
        assert.ok(!result[1].includes("u_hdMaterials"), "HDOS must not sample another renderer's material table");
        assert.ok(!result[1].includes("u_hdTextures"), "native cache textures must remain available");
        if (kind !== "player") assert.ok(result[1].includes("const bool hdWater = false;"), "117's water is not an HDOS asset");
        programs.push({ name: `${kind}-${alpha}-${multi}`, vertex: result[0], fragment: result[1] });
    }
}
assert.throws(() => createHdpsProgram(["invalid", "invalid"]), /unsupported scene shader/);
programs.push({ name: "hdps-native-sky", vertex: HDPS_SKY_VERTEX_GLSL, fragment: HDPS_SKY_FRAGMENT_GLSL });

const wgsl: { name: string; code: string }[] = [];
const device = { createShaderModule: ({ code, label }: { code: string; label: string }) => { wgsl.push({ name: label, code }); return {}; } } as GPUDevice;
for (const alpha of [false, true]) {
    createMainShaderModule(device, { alpha, ext: HDPS_SCENE_SHADERS });
    createActorShaderModule(device, { alpha, ext: HDPS_SCENE_SHADERS });
}
wgsl.push({ name: "hdos-composite", code: HDPS_COMPOSITE_WGSL });
wgsl.push({ name: "hdps-gaussian-bloom", code: HDPS_BLOOM_WGSL });
wgsl.push({ name: "hdps-native-sky", code: HDPS_SKY_WGSL });

// Native interior haze runs even when the host's outer-scene fog is zero.
for (const { fragment } of programs.filter(program => program.name !== "hdps-native-sky")) {
    assert.match(fragment, /fog = max\(fog, hdFogAmount\(v_hdPosition\.xz\)\);/);
}
// HDOS's default scene target combines display values for both fog and bloom.
for (const { name, code } of wgsl) {
    assert.doesNotMatch(code, /vec3<f32>\((?:1\.0 \/ )?2\.2\)/, name);
}

// Underwater geometry can extend beyond the visible surface, so its own depth tint
// must not bypass the scene's fog before the final color mix.
for (const fragment of [
    ...programs.filter(program => program.name.startsWith("main-")).map(program => program.fragment),
    ...wgsl.filter(shader => shader.name.startsWith("main")).map(shader => shader.code),
]) {
    const end = fragment.indexOf("mix(surface, fogColor, fog)");
    const start = fragment.lastIndexOf("fog = max(fog,", end);
    assert.ok(start >= 0 && end > start);
    assert.equal(fragment.slice(start, end).match(/\bfog\s*=/g)?.length, 1,
        "the main shader must retain scene fog for the underwater bed and background");
}

const configs = new ConfigManager(undefined);
let loggedIn = true;
const client = { loginState: {}, isLoggedIn: () => loggedIn, editorRenderDistance: undefined as number | undefined };
const plugin = new PluginInjector(configs).provide(ConfigManager, configs).provide(CLIENT_TOKEN, client).runWith(() => new HdpsPlugin());
assert.equal(plugin.isEnabled(), false);
assert.equal(plugin.scenerySettingsPolicy(), undefined);
assert.equal(plugin.scenerySettings(), undefined);
assert.equal(plugin.transparentWorldDepthWrite(), undefined, "disabled HDPS preserves the renderer's world depth policy");
assert.equal(plugin.sceneSkyColor(), undefined);
assert.equal(plugin.objectSettings(), undefined, "disabled HDPS must allow another scenery provider");
assert.equal(plugin.smoothsPlayer(808), false);
assert.equal(plugin.smoothsGraphics(), false);
plugin.setEnabledState(true);
assert.deepEqual(plugin.scenerySettingsPolicy(), { owner: "HDPS", mode: "shared", renderer: true });
assert.deepEqual(plugin.scenerySettings(), { drawDistance: 64, detailDistance: 48, fallback: true });
configs.setConfigValue(HdpsConfig, "renderDistance", 1000);
assert.deepEqual(plugin.scenerySettings(), { drawDistance: 160, detailDistance: 48, fallback: true });
configs.setConfigValue(HdpsConfig, "renderDistance", 12);
assert.deepEqual(plugin.scenerySettings(), { drawDistance: 25, detailDistance: 25, fallback: true });
client.editorRenderDistance = 80;
assert.equal(plugin.scenerySettings(), undefined);
client.editorRenderDistance = undefined;
loggedIn = false;
assert.equal(plugin.scenerySettings(), undefined, "title scenery keeps its original distance");
loggedIn = true;
plugin.setEnabledState(false);
assert.equal(plugin.scenerySettings(), undefined);
plugin.setEnabledState(true);
configs.setConfigValue(HdpsConfig, "customRenderDistance", false);
assert.equal(plugin.scenerySettings(), undefined, "the client supplies render distance when HDPS distance is turned off");
assert.equal(plugin.transparentWorldDepthWrite(), false, "native terrain materials compose against opaque depth only");
assert.ok(plugin.sceneSkyColor());
assert.equal(plugin.smoothsPlayer(808), true);
assert.equal(plugin.smoothsPlayer(8977), false, "demonbane must not interpolate its alternating pose");
assert.equal(plugin.smoothsNpc(8610, 808, false), false, "wyrm idle remains excluded");
assert.equal(plugin.smoothsNpc(8610, 808, true), true);
assert.equal(plugin.smoothsGraphics(), true);
assert.deepEqual(plugin.objectSettings(), { smoothLocAnimations: true, smoothLocAnimationSteps: 4 });
assert.equal(percent(-5, 100), 0);
assert.equal(percent(500, 200), 2);
assert.equal(percent(NaN, 200), 0);
assert.equal(hdpsFog(0, 15, 25, 0.01, true), 0);
assert.equal(hdpsFog(25, 15, 25, 0.01, true), 1);
assert.equal(hdpsFog(10, 15, 25, 0.01, false), 0);
assert.ok(hdpsFog(10, 15, 25, 0.01, true) > 0);

const host = { playerPosUni: [3200, 3200], osrsClient: { camera: { viewMatrix: mat4.create() },
    clientPlugins: { gpuSettings: () => undefined } }, autoFogDepth: true, autoFogDepthFactor: 0.85, fogDepth: 0 } as any;
const uniforms = writeHdpsFrame(host, { lighting: false, fog: false, ambient: 1, diffuse: 0.7, reverseDiffuse: 0.15,
    fogDensity: 0.25, bloom: true, smoothAnimations: true, smoothScenery: true }, 25);
assert.equal(uniforms.length, HDPS_UNIFORM_FLOATS);
assert.deepEqual(Array.from(uniforms.subarray(24, 27)), [1, 1, 1]);
assert.deepEqual(Array.from(uniforms.subarray(28, 35)), [0, 0, 0, 0, 0, 0, 0]);
assert.equal(uniforms[43], 0, "disabled haze is represented in both backends' shared uniforms");
assert.ok(Array.from(uniforms).every(Number.isFinite));
assert.ok(uniforms[21] < 0, "the overworld sun must face upward in the renderer's y-down coordinates");
const materialColors = hdpsMaterialColors([{ id: 10070, color: { grayBlend: 0.5, brightness: 1.25 } }], new Map([[10070, 7]]));
assert.deepEqual(Array.from(materialColors.subarray(28, 32)), [1, 0.5, 1.25, 0]);
assert.deepEqual(Array.from(materialColors.subarray(0, 4)), [0, 0, 0, 0], "ordinary OSRS vertices must retain their original texture shading");

// WebGL toggles compile once per pending change and restore the plain path after disable.
let rebuilds = 0;
let finish = () => {};
let deleted = 0;
const values = new Map<string, unknown>();
class TestWebGL2 {
    readonly RGBA8 = 32856;
    readonly RGBA16UI = 36214;
    readonly RGBA32F = 34836;
    readonly FLOAT = 5126;
    readonly UNSIGNED_SHORT = 5123;
    readonly LINEAR = 9729;
    readonly LINEAR_MIPMAP_LINEAR = 9987;
    readonly NEAREST = 9728;
    createTexture() { return {}; }
    deleteTexture(texture: unknown) { if (texture) deleted++; }
    activeTexture() {}
    bindTexture() {}
    texParameteri() {}
    texStorage3D() {}
    texSubImage3D() {}
    pixelStorei() {}
    generateMipmap() {}
}
Object.assign(globalThis, { WebGL2RenderingContext: TestWebGL2 });
const gl = new TestWebGL2();
const texture = (width: number, height: number, internalFormat?: number) => ({
    width, height, internalFormat, bind() {}, data() {}, delete: () => deleted++,
});
const renderer = { ...host, getFrameRenderDistanceTiles: () => 25,
    textureIdIndexMap: new Map(), gl,
    app: { gl, state: { textures: [], activeTexture: 0 },
        createTexture2D: (pixels: Float32Array | Uint16Array | number, width: number,
            height: number | { internalFormat?: number }, options?: { internalFormat?: number }) => {
            if (typeof pixels === "number") return texture(pixels, width, (height as { internalFormat?: number }).internalFormat);
            if (width === HDPS_MATERIAL_LAYERS) {
                assert.equal(pixels.length, HDPS_MATERIAL_LAYERS * HDPS_MATERIAL_ROWS * 4);
                assert.equal(height, HDPS_MATERIAL_ROWS);
            } else {
                assert.equal(width, 1); assert.equal(height, 1);
            }
            return texture(width, height as number, options?.internalFormat);
        },
        createTexture3D: () => texture(1, 1),
    },
    rebuildScenePrograms: () => { rebuilds++; return { then: (done: () => void) => { finish = done; } }; } } as any;
const program = { samplers: {}, bind() {}, uniform: (name: string, value: unknown) => values.set(name, value) } as any;
plugin.setEnabledState(false);
plugin.transformSceneProgram(["vertex", "fragment"]);
plugin.sceneProgramsReady(renderer, [program]);
plugin.setEnabledState(true);
plugin.beforeSceneRender(renderer);
plugin.beforeSceneRender(renderer);
assert.equal(rebuilds, 1);
finish();

// The host adopts the rebuilt shader in place. PicoGL binds every reserved slot by index,
// including the slots which were inactive when these programs were first created.
program.samplers.u_hdpsTerrainShadow = Object.keys(program.samplers).length;
function configureBindings() {
    const bindings = new Map<number, ReturnType<typeof texture>>();
    plugin.configureSceneDrawCall(renderer, {
        currentProgram: program,
        uniform() { return this; },
        texture(name: string, value: ReturnType<typeof texture>) { bindings.set(program.samplers[name], value); return this; },
    } as any);
    for (const [name, unit] of Object.entries(program.samplers)) {
        assert.equal(typeof bindings.get(unit as number)?.bind, "function", `${name} must have a binding after in-place rebuild`);
    }
    return bindings;
}
const placeholders = configureBindings();
const pointTiles = program.samplers.u_hdpsPointLightTiles;
assert.equal(placeholders.get(pointTiles)?.width, 1, "the full grid is unnecessary before the pack loads");
assert.equal(placeholders.get(pointTiles)?.internalFormat, gl.RGBA16UI);
assert.equal(placeholders.get(program.samplers.u_hdpsFilteredTextures)?.internalFormat, gl.RGBA8);
plugin.beforeSceneRender(renderer);
assert.equal(values.get("u_hdEnabled"), true);
assert.equal(values.get("u_hdpsWaterEnabled"), false, "the water toggle cannot enable absent native resources");
Object.assign(plugin, { pointLightSource: {} });
renderer.instanceActive = true;
plugin.beforeSceneRender(renderer);
const enabled = configureBindings();
assert.ok((enabled.get(pointTiles)?.width ?? 0) > 1, "native light loading replaces the placeholder with the full tile grid");
assert.equal(enabled.get(program.samplers.u_hdpsFilteredTextures), placeholders.get(program.samplers.u_hdpsFilteredTextures),
    "native materials retain the filtered array that fills the pre-toggle sampler slot");
plugin.setEnabledState(false);
plugin.beforeSceneRender(renderer);
assert.equal(values.get("u_hdEnabled"), false, "disable takes effect before asynchronous shader replacement");
finish();
plugin.beforeSceneRender(renderer);
assert.equal(rebuilds, 2);
configureBindings();
plugin.disposeRenderer(renderer);
assert.equal(deleted, 8, "disposing a renderer releases all lookup textures and placeholders");
plugin.beforeSceneRender(renderer);
assert.equal(rebuilds, 2);

// Optional machine-readable sources for an actual browser GPU compiler, kept outside the repo.
if (process.argv[2]) fs.writeFileSync(process.argv[2], JSON.stringify({ programs, wgsl }));
console.log("HDPS shader isolation, controls, interpolation exclusions and toggle lifecycle passed");
