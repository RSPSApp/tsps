import { mat4 } from "gl-matrix";
import type { VisualSkyMesh } from "../../../../common/cache/VisualSky";
import type { VisualTexture } from "../../../../common/cache/VisualAssetBundle";
import type { VisualEnvironment } from "../../../../common/cache/VisualEnvironment";
import { HSL_RGB_MAP } from "../../../../rs/util/ColorUtil";
import { HdpsSkyResources, type HdpsSkySelection } from "./HdpsSkyResources";
import { hdpsRgb } from "./HdpsEnvironment";

export const HDPS_SKY_DRAW_FLOATS = 9;
export const HDPS_SKY_UNIFORM_FLOATS = 32;
export interface HdpsSkyBatch { textureId: number; first: number; count: number }
export interface HdpsSkyGeometry { vertices: Float32Array; batches: HdpsSkyBatch[] }

/** Native Hd.o applies model ambient and the texture's grey/brightness controls before drawing. */
export function buildHdpsSkyGeometry(resources: HdpsSkyResources, mesh: VisualSkyMesh): HdpsSkyGeometry {
    const source = resources.meshVertices(mesh);
    const vertices = new Float32Array(mesh.vertexCount * HDPS_SKY_DRAW_FLOATS);
    const batches: HdpsSkyBatch[] = [];
    const ambient = mesh.id >= 50677 && mesh.id <= 50680 ? 255 : 128;
    for (let vertex = 0; vertex < mesh.vertexCount; vertex++) {
        const from = vertex * 8, to = vertex * HDPS_SKY_DRAW_FLOATS;
        const textureId = source[from + 6];
        const texture = resources.texture(textureId);
        const hsl = source[from + 5] | 0;
        const shaded = (hsl & 65408) | Math.max(2, Math.min(126, ((hsl & 127) * ambient) >> 7));
        const rgb = HSL_RGB_MAP[shaded] ?? 0;
        const gray = texture?.color?.grayBlend ?? 0, brightness = texture?.color?.brightness ?? 1;
        vertices.set(source.subarray(from, from + 5), to);
        for (let channel = 0; channel < 3; channel++) {
            const value = (rgb >> ((2 - channel) * 8) & 255) / 255;
            vertices[to + 5 + channel] = Math.min(1, ((1 - gray) * value + gray * Math.min(ambient / 127, 1)) * brightness);
        }
        vertices[to + 8] = source[from + 7];
        const batch = batches[batches.length - 1];
        if (batch?.textureId === textureId) batch.count++;
        else batches.push({ textureId, first: vertex, count: 1 });
    }
    return { vertices, batches };
}

export interface HdpsSkyCamera { viewMatrix: ArrayLike<number>; projectionMatrix: ArrayLike<number> }

/** FHf.F's camera-centred transform. Native Fsy.pB is Wh/100, fifty units per second. */
export function writeHdpsSkyUniforms(camera: HdpsSkyCamera, selection: HdpsSkySelection, environment: VisualEnvironment,
    seconds: number, bloom: boolean, texture?: VisualTexture,
    output = new Float32Array(HDPS_SKY_UNIFORM_FLOATS)): Float32Array {
    const view = mat4.clone(camera.viewMatrix as mat4);
    view[12] = view[13] = view[14] = 0;
    const id = selection.definition.id;
    mat4.translate(view, view, [0, (id === 126 ? 800 : 100) / 128, 0]);
    if (id === 126) mat4.rotateY(view, view, -Math.trunc(Math.trunc(seconds * 50) * 0.35) * Math.PI / 1024);
    mat4.multiply(output.subarray(0, 16), camera.projectionMatrix as mat4, view);
    output.set([...hdpsRgb(environment.fogColor), id === 126 ? 0.6 : id === 115 ? 0.9 : 0], 16);
    output.set([...hdpsRgb(environment.lightColor), texture?.color?.effect === 6 ? 1 : id === 126 ? 1.25 : id === 115 ? 2 : 1], 20);
    output.set([(texture?.material.animU ?? 0) * seconds * 50 / 128,
        (texture?.material.animV ?? 0) * seconds * 50 / 128, texture?.material.alphaCutOff ?? 0, 0], 24);
    output.set([bloom ? 1 : 0, texture?.color?.effect === 1 ? 1 : 0, 0, 0], 28);
    return output;
}

export const HDPS_SKY_VERTEX_GLSL = `#version 300 es
precision highp float;
layout(location=0) in vec3 a_position;
layout(location=1) in vec2 a_uv;
layout(location=2) in vec4 a_color;
uniform mat4 u_skyMatrix;
out vec2 v_uv;
out vec4 v_color;
void main() {
    gl_Position = u_skyMatrix * vec4(a_position / 128.0, 1.0);
    v_uv = a_uv; v_color = a_color;
}`;

export const HDPS_SKY_FRAGMENT_GLSL = `#version 300 es
precision highp float;
uniform sampler2D u_skyTexture;
uniform vec4 u_skyFog;
uniform vec4 u_skyLight;
uniform vec4 u_skyUv;
uniform vec4 u_skyControls;
in vec2 v_uv;
in vec4 v_color;
out vec4 color;
void main() {
    vec4 texel = texture(u_skyTexture, v_uv + u_skyUv.xy);
    float alpha = v_color.a * (u_skyControls.y > 0.5 ? 1.0 : texel.a);
    if (alpha <= u_skyUv.z) discard;
    vec3 rgb = texel.rgb * v_color.rgb * u_skyLight.rgb * u_skyLight.a;
    float brightness = length(rgb) / sqrt(3.0);
    if (u_skyControls.x < 0.5 && brightness > 1.0) rgb /= brightness;
    rgb = mix(rgb, u_skyFog.rgb, u_skyFog.a);
    color = vec4(rgb, alpha);
}`;

export const HDPS_SKY_WGSL = `
struct Sky { matrix: mat4x4<f32>, fog: vec4<f32>, light: vec4<f32>, uv: vec4<f32>, controls: vec4<f32> };
@group(0) @binding(0) var<uniform> sky: Sky;
@group(0) @binding(1) var skyTexture: texture_2d<f32>;
@group(0) @binding(2) var skySampler: sampler;
struct Output { @builtin(position) position: vec4<f32>, @location(0) uv: vec2<f32>, @location(1) color: vec4<f32> };
@vertex fn vs_main(@location(0) position: vec3<f32>, @location(1) uv: vec2<f32>, @location(2) color: vec4<f32>) -> Output {
    var output: Output;
    let clip = sky.matrix * vec4<f32>(position / 128.0, 1.0);
    output.position = vec4<f32>(clip.xy, (clip.z + clip.w) * 0.5, clip.w);
    output.uv = uv; output.color = color;
    return output;
}
@fragment fn fs_main(input: Output) -> @location(0) vec4<f32> {
    let texel = textureSample(skyTexture, skySampler, input.uv + sky.uv.xy);
    let alpha = input.color.a * select(texel.a, 1.0, sky.controls.y > 0.5);
    if (alpha <= sky.uv.z) { discard; }
    var rgb = texel.rgb * input.color.rgb * sky.light.rgb * sky.light.a;
    let brightness = length(rgb) / sqrt(3.0);
    if (sky.controls.x < 0.5 && brightness > 1.0) { rgb /= brightness; }
    rgb = mix(rgb, sky.fog.rgb, sky.fog.a);
    return vec4<f32>(rgb, alpha);
}`;
