import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";

import { resolveGpuSettings } from "../game/plugins/gpu/GpuPlugin";
import { createHdSceneShaders } from "../game/plugins/hd/webgpu/hdSceneShaders";
import { smoothBandingEnabled } from "../render/RenderDistancePolicy";
import { createMainFragmentWgsl } from "../render/webgpu/shaders/main.frag.wgsl";
import { createMainVertexWgsl } from "../render/webgpu/shaders/main.vert.wgsl";
import { SCENE_UNIFORM_FLOATS, SCENE_WEATHER_WIND_OFFSET } from "../render/webgpu/bindings";
import { HSL_RGB_MAP } from "../rs/util/ColorUtil";

const read = (file: string) => fs.readFileSync(path.resolve(__dirname, "..", file), "utf8");

// The native rasteriser interpolates a face's packed HSL in screen space and reads the palette
// per pixel; RuneLite's GPU plugin does the same unless "Smooth banding" is on. Interpolating the
// vertices' RGB instead is a different colour: halfway between grey lightness 20 and 100 the
// palette has lightness 60, which is not the mean of the two ends.
const red = (hsl: number) => HSL_RGB_MAP[hsl] >> 16;
assert.deepEqual([red(20), red(60), red(100)], [60, 146, 212]);
assert.equal(Math.round((red(20) + red(100)) / 2), 136, "RGB interpolation is 10 darker at the middle");

// Resolve the helper's parameter precision in the expanded shader, not the location or spelling
// of the fix: an explicit highp parameter also works. GLSL ES fragment ints default to mediump.
function shader(file: string): string {
    return read(file).replace(/^#include "([^"]+)";?/gm,
        (_, include) => shader(path.posix.join(path.posix.dirname(file), include)));
}
function hslParameterMaximum(source: string): number {
    const clean = source.replace(/\/\*[^]*?\*\/|\/\/[^\n]*/g, "");
    const parameter = /\bhslToRgb\(\s*(?:(?:const|in)\s+)*(?:(lowp|mediump|highp)\s+)?int\s+hsl\b/.exec(clean);
    assert.ok(parameter, "the actual packed-HSL conversion parameter exists");
    const defaults = [...clean.slice(0, parameter.index).matchAll(/\bprecision\s+(lowp|mediump|highp)\s+int\s*;/g)];
    const precision = (parameter[1] ?? defaults.at(-1)?.[1] ?? "mediump") as "lowp" | "mediump" | "highp";
    return { lowp: 255, mediump: 32767, highp: 2147483647 }[precision]!;
}
const packedMask = /int hsl = int\(\(v1 >> 15u\) & (0x[\da-f]+)u\)/i.exec(read("render/shaders/includes/vertex.glsl"));
assert.ok(packedMask, "use the production vertex decoder's packed colour domain");
const maximumPackedHsl = Number(packedMask[1]);
assert.equal(maximumPackedHsl, 65535);
assert.ok((HSL_RGB_MAP[41664] & 255) > (HSL_RGB_MAP[41664] >>> 16), "blue is in the upper signed-16-bit half");
for (const file of ["render/shaders/main.frag.glsl", "render/shaders/player.frag.glsl"]) {
    const maximum = hslParameterMaximum(shader(file));
    assert.ok(maximum >= maximumPackedHsl,
        `${file}: hslToRgb parameter guarantees only ${maximum}, but the vertex decoder supplies ${maximumPackedHsl}`);
}
// Qualifier/default precedence controls: widening after the function is too late, and an
// explicit parameter can either widen a medium default or narrow a high default.
const explicitHighp = read("render/shaders/includes/hsl-to-rgb.glsl").replace(/\bint hsl\b/, "highp int hsl");
assert.ok(hslParameterMaximum(explicitHighp) >= maximumPackedHsl);
assert.ok(hslParameterMaximum("vec3 hslToRgb(int hsl) {} precision highp int;") < maximumPackedHsl);
assert.ok(hslParameterMaximum("precision highp int; vec3 hslToRgb(mediump int hsl) {}") < maximumPackedHsl);

// Every vertex shader that feeds the scene fragment shaders passes the HSL screen-linearly
// (times w, with w beside it: GLSL ES 3.00 has no noperspective).
for (const file of [
    "render/shaders/main.vert.glsl", "render/shaders/npc.vert.glsl", "render/shaders/player.vert.glsl",
    "render/shaders/projectile.vert.glsl", "game/plugins/editmode/loc-placement-preview.vert.glsl",
]) {
    const source = read(file);
    assert.match(source, /centroid out vec2 v_hslScreen;/, file);
    assert.match(source, /gl_Position = u_projectionMatrix \* viewPos;\n(?:\s*gl_Position\.z = [^\n]*\n)?\s*v_hslScreen = vec2\(vertex\.hsl, 1\.0\) \* gl_Position\.w;/, file);
}
assert.match(read("render/shaders/includes/vertex.glsl"), /return Vertex\(vec3\(x, y, z\), color, float\(hsl\),/,
    "the HSL handed on is the one after the actor and scene overrides");

// The fragment shaders look untextured faces up per pixel unless smooth banding is on.
for (const file of ["render/shaders/main.frag.glsl", "render/shaders/player.frag.glsl"]) {
    const source = read(file);
    assert.match(source, /centroid in vec2 v_hslScreen;/, file);
    assert.match(source, /if \(v_texId == 0u && u_smoothBanding < 0\.5\) \{[^}]*hslToRgb\(int\(v_hslScreen\.x \/ v_hslScreen\.y \+ 0\.02\), u_brightness\)/, file);
    // 117 HD patches these lines.
    assert.ok(source.includes("    float banding ="), file);
}
for (const file of ["render/webgpu/shaders/main.frag.wgsl.ts", "render/webgpu/shaders/actor.wgsl.ts"]) {
    assert.match(read(file), /if \(input\.v_texId == 0u && scene\.u_smoothBanding < 0\.5\) \{[^}]*hslToRgb\(i32\(input\.v_hsl \+ 0\.02\), scene\.u_brightness\)/, file);
}
for (const file of ["render/webgpu/shaders/main.vert.wgsl.ts", "render/webgpu/shaders/actor.wgsl.ts"]) {
    const source = read(file);
    assert.match(source, /@interpolate\(linear, centroid\) v_hsl: f32/, `${file}: screen-space interpolation`);
    assert.match(source, /out\.v_hsl = vertex\.hsl;/, file);
}
assert.match(read("render/webgpu/shaders/sceneUniforms.wgsl.ts"), /u_fogBaseHeight: f32,\n[^}]*u_smoothBanding: f32,\n\s*u_weatherWind: vec4<f32>,/, "smooth banding precedes the aligned weather wind vector");
// 117 HD always interpolates RGB and its own varyings fill the fragment inputs: no HSL varying there.
{
    const hd = createHdSceneShaders(true);
    assert.doesNotMatch(createMainVertexWgsl(hd) + createMainFragmentWgsl(false, hd), /v_hsl/);
    assert.match(createMainVertexWgsl() + createMainFragmentWgsl(false), /hslToRgb\(i32\(input\.v_hsl \+ 0\.02\), scene\.u_brightness\)/);
}

// The uniform block is declared the same way wherever it is written out.
const glslBlock = /uniform SceneUniforms \{([^}]*)\}/.exec(read("render/shaders/includes/scene-uniforms.glsl"))![1];
const glslMembers = [...glslBlock.matchAll(/^\s*(?:mat4|vec4|vec2|float) (\w+);/gm)].map((m) => m[1]);
assert.deepEqual(glslMembers.slice(-2), ["u_smoothBanding", "u_weatherWind"]);
const inlineBlocks = [...read("render/render/init/shaders.ts").replaceAll("\\n", "\n")
    .matchAll(/uniform SceneUniforms \{([^}]*)\}/g)];
assert.equal(inlineBlocks.length, 2);
for (const [, block] of inlineBlocks) {
    const members = [...block.matchAll(/^\s*(?:mat4|vec4|vec2|float) (\w+);/gm)].map((m) => m[1]);
    assert.deepEqual(members, glslMembers, "hover and hitsplat shaders use the same block layout");
}
const bufferMembers = [...read("render/render/init/core.ts").matchAll(/PicoGL\.FLOAT\w*, \/\/ \w+ (\w+);/g)].map((m) => m[1]);
assert.deepEqual(bufferMembers, glslMembers, "the WebGL uniform buffer has the block's members in order");
assert.match(read("render/render/frame/render.ts"), /\.set\(15, \(host\.smoothTerrain \|\| smoothBandingEnabled\(/);
assert.match(read("render/render/frame/render.ts"), /\.set\(16, host\.weatherWind\)/);
assert.equal(SCENE_WEATHER_WIND_OFFSET, 72, "wind starts at the next 16-byte boundary");
assert.equal(SCENE_UNIFORM_FLOATS, 76, "69 floats, aligned to 72, then four weather wind floats");
assert.match(read("render/webgpu/WebGPURenderer.ts"), /data\[68\] = smoothBandingEnabled\(/);

// Off by default, as RuneLite's option; 117 HD lights vertices itself and keeps the RGB path.
const base = { antiAliasingMode: "", drawDistance: 25, fpsLimit: 0, colorBanding: 0, autoFog: true, fogStart: 85, manualFogStart: 24 };
assert.equal(resolveGpuSettings(base).smoothBanding, false);
assert.equal(resolveGpuSettings({ ...base, smoothBanding: true }).smoothBanding, true);
const plugins = (gpu: any, hd: boolean) => ({ gpuSettings: () => gpu, hdEnabled: () => hd });
assert.equal(smoothBandingEnabled(plugins(undefined, false)), false, "plain client: native lookup");
assert.equal(smoothBandingEnabled(plugins(resolveGpuSettings(base), false)), false, "GPU plugin default: native lookup");
assert.equal(smoothBandingEnabled(plugins(resolveGpuSettings({ ...base, smoothBanding: true }), false)), true);
assert.equal(smoothBandingEnabled(plugins(undefined, true)), true, "117 HD");

console.log("per-pixel-palette-lookup: ok");
