/** Source water.vert background and main.frag underworld equations, before output gamma. */
export const HDPS_UNDERWATER_GLSL = `
vec3 hdpsUnderwaterBackground(vec3 waterColor, vec3 environmentLight) {
    return waterColor * environmentLight * 0.58823526;
}
vec3 hdpsUnderwaterShade(vec3 color, vec3 position, vec3 waterColor, float surfaceHeight,
    float density, vec3 environmentLight, vec3 fogColor, float beyondFogEnd) {
    float waterDepth = clamp((surfaceHeight + position.y * 128.0) / max(density, 0.000001), 0.0, 1.0);
    vec3 tintedWater = hdpsUnderwaterBackground(waterColor, environmentLight);
    vec3 uv = vec3(position.x * 0.128 + position.y * 0.1152,
        position.z * 0.128 + position.y * 0.1152, u_currentTime * 0.25);
    color += texture(u_hdpsWaterWaves, uv).rrr;
    color = mix(mix(color, tintedWater, 0.5), tintedWater, waterDepth);
    return mix(color, fogColor, beyondFogEnd * (1.0 - waterDepth));
}
`;

export const HDPS_UNDERWATER_WGSL = `
fn hdpsUnderwaterBackground(waterColor: vec3<f32>, environmentLight: vec3<f32>) -> vec3<f32> {
    return waterColor * environmentLight * 0.58823526;
}
fn hdpsUnderwaterShade(colorIn: vec3<f32>, position: vec3<f32>, waterColor: vec3<f32>, surfaceHeight: f32,
    density: f32, environmentLight: vec3<f32>, fogColor: vec3<f32>, beyondFogEnd: f32) -> vec3<f32> {
    let waterDepth = clamp((surfaceHeight + position.y * 128.0) / max(density, 0.000001), 0.0, 1.0);
    let tintedWater = hdpsUnderwaterBackground(waterColor, environmentLight);
    let uv = vec3<f32>(position.x * 0.128 + position.y * 0.1152,
        position.z * 0.128 + position.y * 0.1152, scene.u_currentTime * 0.25);
    var color = colorIn + textureSampleLevel(u_hdpsWaterWaves, u_hdpsWaterSampler, uv, 0.0).rrr;
    color = mix(mix(color, tintedWater, 0.5), tintedWater, waterDepth);
    return mix(color, fogColor, beyondFogEnd * (1.0 - waterDepth));
}
`;

/** Native linear lookup at vertex positions, expressed for each map square's bordered grid. */
export const HDPS_WATER_COLUMN_GLSL = `
uniform highp sampler2D u_hdpsWaterColumns;
vec4 hdpsWaterColumn(vec3 position) {
    ivec2 size = textureSize(u_hdpsWaterColumns, 0);
    vec2 p = clamp(position.xz - u_mapPos * 64.0 + float(u_sceneBorderSize) - 0.5, vec2(0.0), vec2(size - 1));
    ivec2 a = ivec2(floor(p)), b = min(a + 1, size - 1);
    vec2 f = fract(p);
    return mix(mix(texelFetch(u_hdpsWaterColumns, a, 0), texelFetch(u_hdpsWaterColumns, ivec2(b.x, a.y), 0), f.x),
        mix(texelFetch(u_hdpsWaterColumns, ivec2(a.x, b.y), 0), texelFetch(u_hdpsWaterColumns, b, 0), f.x), f.y);
}
`;

export const HDPS_WATER_COLUMN_WGSL = `
@group(3) @binding(4) var u_hdpsWaterColumns: texture_2d<f32>;
fn hdpsWaterColumn(position: vec3<f32>) -> vec4<f32> {
    let size = vec2<i32>(textureDimensions(u_hdpsWaterColumns));
    let p = clamp(position.xz - mapU.u_mapPos * 64.0 + f32(mapU.u_sceneBorderSize) - 0.5,
        vec2<f32>(0.0), vec2<f32>(size - vec2<i32>(1)));
    let a = vec2<i32>(floor(p)); let b = min(a + vec2<i32>(1), size - vec2<i32>(1));
    let f = fract(p);
    return mix(mix(textureLoad(u_hdpsWaterColumns, a, 0), textureLoad(u_hdpsWaterColumns, vec2<i32>(b.x, a.y), 0), f.x),
        mix(textureLoad(u_hdpsWaterColumns, vec2<i32>(a.x, b.y), 0), textureLoad(u_hdpsWaterColumns, b, 0), f.x), f.y);
}
`;

/** vI.v's RGBA32F metadata alpha, including the native float conversion. */
export function hdpsWaterColumnAlpha(surfaceY: number, opacity: number): number {
    return Math.fround(((-surfaceY & 65535) << 16) | (opacity & 255));
}

export function hdpsDecodeWaterColumn(alpha: number): { surfaceHeight: number; density: number } {
    const packed = Math.trunc(alpha) | 0;
    return { surfaceHeight: (packed >>> 16) & 65535, density: (packed & 65535) * 8 };
}
