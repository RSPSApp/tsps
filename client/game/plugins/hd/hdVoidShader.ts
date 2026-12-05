import { HD_VOID_DENSE_DENSITY } from "./HdVoidMaterial";

// Port of 117HD/RLHD void_shader.glsl at 828a758e (BSD 2-Clause).
// Includes David Hoskins' MIT-licensed hash functions. See public/images/water/LICENSE-117HD.txt.
export const HD_VOID_VERTEX_GLSL = `
uniform vec4 u_hdVoid;
float hdVoidDensity(uint layer, bool dense, bool untextured) {
    if (u_hdVoid.x <= 0.5) return 0.0;
    if (untextured) return ${HD_VOID_DENSE_DENSITY};
    if (layer == 0u || layer != uint(u_hdVoid.y)) return 0.0;
    return dense ? ${HD_VOID_DENSE_DENSITY} : 1.0;
}
`;

export const HD_VOID_GLSL = `
const vec3 HD_VOID_BACKGROUND = vec3(0.000235294, 0.000235294, 0.000403251);

float hdVoidHash13(vec3 p) {
    p = fract(p * 0.1031);
    p += dot(p, p.zyx + 33.33);
    return fract((p.x + p.y) * p.z);
}

vec2 hdVoidHash23(vec3 p) {
    p = fract(p * vec3(0.1031, 0.1030, 0.0973));
    p += dot(p, p.yzx + 33.33);
    return fract((p.xx + p.yz) * p.zy);
}

vec4 hdVoidHash42(vec2 p) {
    vec4 q = fract(p.xyxy * vec4(0.1031, 0.1030, 0.0973, 0.1099));
    q += dot(q, q.wzxy + 33.33);
    return fract((q.xxyz + q.yzzw) * q.zywx);
}

float hdVoidValueNoise(vec3 p) {
    vec3 i = floor(p), f = fract(p);
    f = f * f * f * (f * (f * 6.0 - 15.0) + 10.0);
    return mix(
        mix(mix(hdVoidHash13(i), hdVoidHash13(i + vec3(1,0,0)), f.x),
            mix(hdVoidHash13(i + vec3(0,1,0)), hdVoidHash13(i + vec3(1,1,0)), f.x), f.y),
        mix(mix(hdVoidHash13(i + vec3(0,0,1)), hdVoidHash13(i + vec3(1,0,1)), f.x),
            mix(hdVoidHash13(i + vec3(0,1,1)), hdVoidHash13(i + vec3(1,1,1)), f.x), f.y), f.z);
}

vec3 hdVoidGaussian(vec2 seed) {
    vec4 u = hdVoidHash42(seed);
    vec2 radius = sqrt(-2.0 * log(max(u.xy, vec2(1e-6))));
    vec2 angle = 6.283185307 * u.zw;
    return vec3(radius.x * cos(angle.x), radius.x * sin(angle.x), radius.y * cos(angle.y));
}

vec3 hdVoidNoise(float time, float seed) {
    float cell = floor(time), t = fract(time);
    float w = t * t * t * (t * (t * 6.0 - 15.0) + 10.0);
    return mix(hdVoidGaussian(vec2(cell, seed)), hdVoidGaussian(vec2(cell + 1.0, seed)), w)
        * inversesqrt((1.0 - w) * (1.0 - w) + w * w);
}

vec3 hdVoidScintillation(vec2 hash, vec3 position, float size, float brightness, float elapsed) {
    float seed = hash.x * 4096.0;
    float time = elapsed * (8.59 * mix(0.8, 1.2, hash.y)) + hash.y;
    vec3 noise = 0.8 * hdVoidNoise(time, seed) + 0.6 * hdVoidNoise(time * 0.19, seed + 8192.0);
    const float sigma = 0.315;
    vec3 chromaField = position + elapsed * vec3(0.017, -0.013, 0.011);
    float hotspot = smoothstep(0.78, 0.95, hdVoidValueNoise(chromaField + vec3(73.0)));
    float chroma = 0.455 * mix(0.2, 1.35, hotspot);
    const vec3 redBlue = vec3(1.0, 0.0, -1.0);
    const vec3 green = vec3(-0.0525, 0.105, -0.0525);
    vec3 logGain = vec3(sigma * noise.x) + chroma * (noise.y * redBlue + noise.z * green);
    vec3 variance = vec3(sigma * sigma) + chroma * chroma * (redBlue * redBlue + green * green);
    vec3 scintillation = exp(logGain - 0.5 * variance);
    return mix(vec3(1.0), scintillation, 1.0 - 0.45 * size * sqrt(brightness / 0.4));
}

vec3 hdVoidLayer(vec2 uv, float cellsPerUv, float density, mat2 pixelsPerUv, float uvPerPixel,
    float footprintScale, float seed, float elapsed) {
    float cellsPerPixel = uvPerPixel * cellsPerUv;
    float visibility = 1.0 - smoothstep(0.25, 0.5, cellsPerPixel);
    if (visibility <= 0.0) return vec3(0);
    vec2 grid = uv * cellsPerUv, cell = floor(grid);
    vec4 h = hdVoidHash42(cell + seed * 1013.0);
    if (h.x >= density) return vec3(0);
    vec2 starPos = cell + 0.2 + 0.6 * h.yz;
    vec2 pixelOffset = pixelsPerUv * ((grid - starPos) / cellsPerUv);
    float size = h.w * h.w;
    float trueRadius = 0.05 * mix(0.6, 1.4, size) / max(cellsPerPixel * footprintScale, 1e-6);
    float radius = clamp(trueRadius, 1.25, 4.0), radiusSquared = radius * radius;
    float distanceSquared = dot(pixelOffset, pixelOffset) / radiusSquared;
    if (distanceSquared >= 4.0) return vec3(0);
    float baseBrightness = min(size * sqrt(h.w) * 0.6 + 0.02, 0.4);
    float brightness = baseBrightness * min(1.0, trueRadius * trueRadius / radiusSquared);
    vec3 tint = mix(vec3(0.75, 0.85, 1.0), vec3(1.0, 0.9, 0.7), h.y);
    tint *= hdVoidScintillation(hdVoidHash23(vec3(cell, seed)),
        vec3(starPos / cellsPerUv * 6.0, seed), size, baseBrightness, elapsed);
    return tint * brightness * exp(-4.4 * distanceSquared) * visibility * 4.0;
}

vec3 hdVoidSurface(vec3 position, vec3 normal, vec3 viewDir, vec3 dx, vec3 dy, float density, float elapsed) {
    // Browser scene positions and derivatives are in tiles, so no divide by 128 is needed.
    vec3 a = abs(normal);
    vec2 uv;
    vec3 viewTS;
    mat2 derivatives;
    if (a.y >= a.x && a.y >= a.z) {
        uv = position.xz;
        viewTS = viewDir.xzy;
        derivatives = mat2(dx.xz, dy.xz);
    } else if (a.x >= a.z) {
        uv = position.zy;
        viewTS = viewDir.zyx;
        derivatives = mat2(dx.zy, dy.zy);
    } else {
        uv = position.xy;
        viewTS = viewDir;
        derivatives = mat2(dx.xy, dy.xy);
    }
    float det = determinant(derivatives);
    if (abs(det) < 4e-12) return HD_VOID_BACKGROUND;
    mat2 pixelsPerUv = inverse(derivatives);
    float uvPerPixel = sqrt(abs(det));
    float viewCosine = abs(viewTS.z);
    float compensation = smoothstep(1.0, 2.0, density) * (1.0 - smoothstep(0.15, 0.6, viewCosine));
    float footprintScale = mix(1.0, sqrt(max(viewCosine, 0.25)), compensation);
    vec2 shift = -viewTS.xy / max(viewCosine, 0.25);
    float starDensity = density * 0.08;
    return HD_VOID_BACKGROUND
        + hdVoidLayer(uv + shift * 0.6, 3.0, starDensity, pixelsPerUv, uvPerPixel, footprintScale, 1.0, elapsed)
        + hdVoidLayer(uv + shift * 1.6, 5.0, starDensity, pixelsPerUv, uvPerPixel, footprintScale, 2.0, elapsed) * 0.7
        + hdVoidLayer(uv + shift * 3.6, 8.0, starDensity, pixelsPerUv, uvPerPixel, footprintScale, 3.0, elapsed) * 0.5;
}
`;

export const HD_VOID_WGSL = `
fn hdVoidDensity(layer: u32, dense: bool, untextured: bool) -> f32 {
    if (hd.u_hdVoid.x <= 0.5) { return 0.0; }
    if (untextured) { return ${HD_VOID_DENSE_DENSITY}; }
    if (layer == 0u || layer != u32(hd.u_hdVoid.y)) { return 0.0; }
    return select(1.0, ${HD_VOID_DENSE_DENSITY}, dense);
}

const HD_VOID_BACKGROUND: vec3<f32> = vec3<f32>(0.000235294, 0.000235294, 0.000403251);

fn hdVoidHash13(input: vec3<f32>) -> f32 {
    var p = fract(input * 0.1031);
    p += vec3<f32>(dot(p, p.zyx + vec3<f32>(33.33)));
    return fract((p.x + p.y) * p.z);
}

fn hdVoidHash23(input: vec3<f32>) -> vec2<f32> {
    var p = fract(input * vec3<f32>(0.1031, 0.1030, 0.0973));
    p += vec3<f32>(dot(p, p.yzx + vec3<f32>(33.33)));
    return fract((p.xx + p.yz) * p.zy);
}

fn hdVoidHash42(p: vec2<f32>) -> vec4<f32> {
    var q = fract(p.xyxy * vec4<f32>(0.1031, 0.1030, 0.0973, 0.1099));
    q += vec4<f32>(dot(q, q.wzxy + vec4<f32>(33.33)));
    return fract((q.xxyz + q.yzzw) * q.zywx);
}

fn hdVoidValueNoise(p: vec3<f32>) -> f32 {
    let i = floor(p);
    var f = fract(p);
    f = f * f * f * (f * (f * 6.0 - vec3<f32>(15.0)) + vec3<f32>(10.0));
    return mix(
        mix(mix(hdVoidHash13(i), hdVoidHash13(i + vec3<f32>(1,0,0)), f.x),
            mix(hdVoidHash13(i + vec3<f32>(0,1,0)), hdVoidHash13(i + vec3<f32>(1,1,0)), f.x), f.y),
        mix(mix(hdVoidHash13(i + vec3<f32>(0,0,1)), hdVoidHash13(i + vec3<f32>(1,0,1)), f.x),
            mix(hdVoidHash13(i + vec3<f32>(0,1,1)), hdVoidHash13(i + vec3<f32>(1,1,1)), f.x), f.y), f.z);
}

fn hdVoidGaussian(seed: vec2<f32>) -> vec3<f32> {
    let u = hdVoidHash42(seed);
    let radius = sqrt(-2.0 * log(max(u.xy, vec2<f32>(1e-6))));
    let angle = 6.283185307 * u.zw;
    return vec3<f32>(radius.x * cos(angle.x), radius.x * sin(angle.x), radius.y * cos(angle.y));
}

fn hdVoidNoise(time: f32, seed: f32) -> vec3<f32> {
    let cell = floor(time);
    let t = fract(time);
    let w = t * t * t * (t * (t * 6.0 - 15.0) + 10.0);
    return mix(hdVoidGaussian(vec2<f32>(cell, seed)), hdVoidGaussian(vec2<f32>(cell + 1.0, seed)), w)
        * inverseSqrt((1.0 - w) * (1.0 - w) + w * w);
}

fn hdVoidScintillation(hash: vec2<f32>, position: vec3<f32>, size: f32, brightness: f32, elapsed: f32) -> vec3<f32> {
    let seed = hash.x * 4096.0;
    let time = elapsed * (8.59 * mix(0.8, 1.2, hash.y)) + hash.y;
    let noise = 0.8 * hdVoidNoise(time, seed) + 0.6 * hdVoidNoise(time * 0.19, seed + 8192.0);
    let sigma = 0.315;
    let chromaField = position + elapsed * vec3<f32>(0.017, -0.013, 0.011);
    let hotspot = smoothstep(0.78, 0.95, hdVoidValueNoise(chromaField + vec3<f32>(73.0)));
    let chroma = 0.455 * mix(0.2, 1.35, hotspot);
    let redBlue = vec3<f32>(1.0, 0.0, -1.0);
    let green = vec3<f32>(-0.0525, 0.105, -0.0525);
    let logGain = vec3<f32>(sigma * noise.x) + chroma * (noise.y * redBlue + noise.z * green);
    let variance = vec3<f32>(sigma * sigma) + chroma * chroma * (redBlue * redBlue + green * green);
    let scintillation = exp(logGain - 0.5 * variance);
    return mix(vec3<f32>(1.0), scintillation, 1.0 - 0.45 * size * sqrt(brightness / 0.4));
}

fn hdVoidLayer(uv: vec2<f32>, cellsPerUv: f32, density: f32, pixelsPerUv: mat2x2<f32>, uvPerPixel: f32,
    footprintScale: f32, seed: f32, elapsed: f32) -> vec3<f32> {
    let cellsPerPixel = uvPerPixel * cellsPerUv;
    let visibility = 1.0 - smoothstep(0.25, 0.5, cellsPerPixel);
    if (visibility <= 0.0) { return vec3<f32>(0.0); }
    let grid = uv * cellsPerUv;
    let cell = floor(grid);
    let h = hdVoidHash42(cell + vec2<f32>(seed * 1013.0));
    if (h.x >= density) { return vec3<f32>(0.0); }
    let starPos = cell + vec2<f32>(0.2) + 0.6 * h.yz;
    let pixelOffset = pixelsPerUv * ((grid - starPos) / cellsPerUv);
    let size = h.w * h.w;
    let trueRadius = 0.05 * mix(0.6, 1.4, size) / max(cellsPerPixel * footprintScale, 1e-6);
    let radius = clamp(trueRadius, 1.25, 4.0);
    let radiusSquared = radius * radius;
    let distanceSquared = dot(pixelOffset, pixelOffset) / radiusSquared;
    if (distanceSquared >= 4.0) { return vec3<f32>(0.0); }
    let baseBrightness = min(size * sqrt(h.w) * 0.6 + 0.02, 0.4);
    let brightness = baseBrightness * min(1.0, trueRadius * trueRadius / radiusSquared);
    var tint = mix(vec3<f32>(0.75, 0.85, 1.0), vec3<f32>(1.0, 0.9, 0.7), h.y);
    tint *= hdVoidScintillation(hdVoidHash23(vec3<f32>(cell, seed)),
        vec3<f32>(starPos / cellsPerUv * 6.0, seed), size, baseBrightness, elapsed);
    return tint * brightness * exp(-4.4 * distanceSquared) * visibility * 4.0;
}

fn hdVoidSurface(position: vec3<f32>, normal: vec3<f32>, viewDir: vec3<f32>, dx: vec3<f32>, dy: vec3<f32>,
    density: f32, elapsed: f32) -> vec3<f32> {
    let a = abs(normal);
    var uv = position.xy;
    var viewTS = viewDir;
    var uvDx = dx.xy;
    var uvDy = dy.xy;
    if (a.y >= a.x && a.y >= a.z) {
        uv = position.xz;
        viewTS = viewDir.xzy;
        uvDx = dx.xz;
        uvDy = dy.xz;
    } else if (a.x >= a.z) {
        uv = position.zy;
        viewTS = viewDir.zyx;
        uvDx = dx.zy;
        uvDy = dy.zy;
    }
    let det = uvDx.x * uvDy.y - uvDx.y * uvDy.x;
    if (abs(det) < 4e-12) { return HD_VOID_BACKGROUND; }
    let pixelsPerUv = mat2x2<f32>(vec2<f32>(uvDy.y, -uvDx.y), vec2<f32>(-uvDy.x, uvDx.x)) * (1.0 / det);
    let uvPerPixel = sqrt(abs(det));
    let viewCosine = abs(viewTS.z);
    let compensation = smoothstep(1.0, 2.0, density) * (1.0 - smoothstep(0.15, 0.6, viewCosine));
    let footprintScale = mix(1.0, sqrt(max(viewCosine, 0.25)), compensation);
    let shift = -viewTS.xy / max(viewCosine, 0.25);
    let starDensity = density * 0.08;
    return HD_VOID_BACKGROUND
        + hdVoidLayer(uv + shift * 0.6, 3.0, starDensity, pixelsPerUv, uvPerPixel, footprintScale, 1.0, elapsed)
        + hdVoidLayer(uv + shift * 1.6, 5.0, starDensity, pixelsPerUv, uvPerPixel, footprintScale, 2.0, elapsed) * 0.7
        + hdVoidLayer(uv + shift * 3.6, 8.0, starDensity, pixelsPerUv, uvPerPixel, footprintScale, 3.0, elapsed) * 0.5;
}
`;
