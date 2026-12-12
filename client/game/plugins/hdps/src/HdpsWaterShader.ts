/**
 * Native main.frag sampling equations in browser tile coordinates and seconds.
 * Surface materials use the source volumes. The native underwater geometry pass is separate.
 */
export const HDPS_WATER_GLSL = `
uniform highp sampler3D u_hdpsWaterWaves;
uniform highp sampler3D u_hdpsWaterfall;
uniform highp sampler2D u_hdpsFluidNoise;

vec2 hdpsFluidUv(vec3 position, int argument) {
    vec2 coords = fract(vec2(position.x + position.z, position.z - position.x) / 64.0) * 256.0;
    int row = int(mod(floor(u_currentTime * 50.0), 256.0));
    vec2 noise = vec2(texelFetch(u_hdpsFluidNoise, ivec2(int(coords.x), row), 0).r,
        texelFetch(u_hdpsFluidNoise, ivec2(int(coords.y), row), 0).g);
    return position.xz + 0.025 * exp2(float(argument & 3)) * noise;
}
vec4 hdpsWaveTexel(vec3 position, int argument) {
    float phase = (argument & 1) != 0 ? u_currentTime * 0.25 : 0.0;
    return texture(u_hdpsWaterWaves, vec3(position.xz / 8.0, phase)).rrrg;
}
vec4 hdpsFluidWaveAddition(vec3 position, int argument) {
    if ((argument & 128) != 0) return vec4(0.0);
    return texture(u_hdpsWaterWaves, vec3(position.xz / 8.0, u_currentTime * 0.25)).rrrg;
}
vec4 hdpsWaterfallTexel(vec3 position, int argument) {
    float spacing = (argument & 64) == 0 ? 0.0625 : 0.125;
    float speed0 = -0.5 * (float(argument & 3) + 1.0);
    float speed1 = 0.5 * (float((argument >> 3) & 3) + 1.0);
    vec3 uv = vec3(((argument & 128) != 0 ? position.x : position.z) * spacing,
        position.y * spacing + u_currentTime * speed0, u_currentTime * speed1);
    return texture(u_hdpsWaterfall, uv).rrrg;
}
`;

/** Bindings 8-11 follow the existing HDPS uniforms/material table at 6-7. */
export const HDPS_WATER_WGSL = `
@group(1) @binding(8) var u_hdpsWaterWaves: texture_3d<f32>;
@group(1) @binding(9) var u_hdpsWaterfall: texture_3d<f32>;
@group(1) @binding(10) var u_hdpsFluidNoise: texture_2d<f32>;
@group(1) @binding(11) var u_hdpsWaterSampler: sampler;

fn hdpsFluidUv(position: vec3<f32>, argument: i32) -> vec2<f32> {
    let coords = vec2<i32>(fract(vec2<f32>(position.x + position.z, position.z - position.x) / 64.0) * 256.0);
    let row = i32(glslMod(floor(scene.u_currentTime * 50.0), 256.0));
    let noise = vec2<f32>(textureLoad(u_hdpsFluidNoise, vec2<i32>(coords.x, row), 0).r,
        textureLoad(u_hdpsFluidNoise, vec2<i32>(coords.y, row), 0).g);
    return position.xz + 0.025 * exp2(f32(argument & 3)) * noise;
}
fn hdpsWaveTexel(position: vec3<f32>, argument: i32) -> vec4<f32> {
    let phase = select(0.0, scene.u_currentTime * 0.25, (argument & 1) != 0);
    return textureSampleLevel(u_hdpsWaterWaves, u_hdpsWaterSampler, vec3<f32>(position.xz / 8.0, phase), 0.0).rrrg;
}
fn hdpsFluidWaveAddition(position: vec3<f32>, argument: i32) -> vec4<f32> {
    if ((argument & 128) != 0) { return vec4<f32>(0.0); }
    return textureSampleLevel(u_hdpsWaterWaves, u_hdpsWaterSampler, vec3<f32>(position.xz / 8.0, scene.u_currentTime * 0.25), 0.0).rrrg;
}
fn hdpsWaterfallTexel(position: vec3<f32>, argument: i32) -> vec4<f32> {
    let spacing = select(0.125, 0.0625, (argument & 64) == 0);
    let speed0 = -0.5 * (f32(argument & 3) + 1.0);
    let speed1 = 0.5 * (f32((argument >> 3) & 3) + 1.0);
    let uv = vec3<f32>(select(position.z, position.x, (argument & 128) != 0) * spacing,
        position.y * spacing + scene.u_currentTime * speed0, scene.u_currentTime * speed1);
    return textureSampleLevel(u_hdpsWaterfall, u_hdpsWaterSampler, uv, 0.0).rrrg;
}
`;
