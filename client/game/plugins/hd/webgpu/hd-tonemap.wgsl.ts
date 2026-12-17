/**
 * WGSL for hd-tonemap.ts, the final composite of 117 HD's HDR chain: AO, bloom, exposure, the
 * ACES filmic tonemap (Narkowicz), the 117HD grade and the display gamma encode, read from the
 * linear rgba16float scene and written to the swapchain. Fullscreen triangle, no vertex buffer.
 *
 * The uv derives from @builtin(position) and u_screen; WebGPU textures and the framebuffer
 * share the top-left origin, so it is not flipped. The canvas is non-sRGB, so the encode is an
 * explicit pow(c, 1/2.2).
 */

export const HD_TONEMAP_WGSL = `
struct TonemapUniforms {
    u_hdr: vec4<f32>,     // exposure, bloomStrength, aoStrength, ACES tonemap (0: clip)
    u_screen: vec4<f32>,  // width, height, 1/width, 1/height
    u_adjustments: vec4<f32>, // saturation, contrast, gamma, color blindness intensity
    u_filters: vec4<f32>, // current filter, previous filter, fade, color blindness mode
    u_viewport: vec4<f32>, // scene edges in framebuffer coordinates
};

@group(0) @binding(0) var<uniform> u_tonemap: TonemapUniforms;
@group(1) @binding(0) var u_scene: texture_2d<f32>;
@group(1) @binding(1) var u_bloom: texture_2d<f32>;
@group(1) @binding(2) var u_ao: texture_2d<f32>;
@group(1) @binding(3) var u_sampler: sampler;

@vertex
fn vs_fullscreen(@builtin(vertex_index) vertexIndex: u32) -> @builtin(position) vec4<f32> {
    var positions = array<vec2<f32>, 3>(
        vec2<f32>(-1.0, -1.0),
        vec2<f32>(3.0, -1.0),
        vec2<f32>(-1.0, 3.0),
    );
    return vec4<f32>(positions[vertexIndex], 0.0, 1.0);
}

fn acesFilmic(x: vec3<f32>) -> vec3<f32> {
    let a = 2.51;
    let b = 0.03;
    let c = 2.43;
    let d = 0.59;
    let e = 0.14;
    return clamp((x * (a * x + b)) / (x * (c * x + d) + e), vec3<f32>(0.0), vec3<f32>(1.0));
}

// 117HD/RLHD output_transform.glsl, color_filters.glsl and color_blindness.glsl.
// BSD-2-Clause, see client/game/plugins/hd/textures/LICENSE-117HD.txt.
fn hdSrgbToLinear(color: vec3<f32>) -> vec3<f32> {
    return select(color / 12.92, pow((color + 0.055) / 1.055, vec3<f32>(2.4)), color >= vec3<f32>(0.04045));
}

fn hdLinearToSrgb(color: vec3<f32>) -> vec3<f32> {
    return select(color * 12.92, pow(color, vec3<f32>(1.0 / 2.4)) * 1.055 - 0.055, color >= vec3<f32>(0.0031308));
}

fn hdColorLuminance(color: vec3<f32>) -> f32 {
    return hdLinearToSrgb(vec3<f32>(dot(hdSrgbToLinear(color), vec3<f32>(0.2126, 0.7152, 0.0722)))).r;
}

fn hdSingleColorFilter(mode: i32, color: vec3<f32>) -> vec3<f32> {
    switch mode {
        case 1: { return vec3<f32>(hdColorLuminance(color)); }
        case 2: { return color * mat3x3<f32>(0.393, 0.769, 0.189, 0.349, 0.686, 0.168, 0.272, 0.534, 0.131); }
        case 3: {
            let luma = vec3<f32>(hdColorLuminance(color));
            return clamp(luma + (color - luma) * 2.2, vec3<f32>(0.0), vec3<f32>(1.0));
        }
        case 4: { return floor(color * 7.0) / 7.0; }
        case 5: { return vec3<f32>(1.0) - color; }
        case 6: { return vec3<f32>(select(0.0, 1.0, hdColorLuminance(color) > 0.4)); }
        case 7: {
            let luma = hdColorLuminance(color);
            return clamp(color + vec3<f32>(floor(luma * 8.0 + 0.5) / 8.0 - luma), vec3<f32>(0.0), vec3<f32>(1.0));
        }
        default: { return color; }
    }
}

fn hdCompensateColorBlindness(color: vec3<f32>, mode: i32, intensity: f32) -> vec3<f32> {
    // Collapse upstream's RGB-to-LMS, deficiency, LMS-to-RGB and error redistribution matrices.
    if (intensity == 0.0) { return color; }
    var correction = vec3<f32>(0.0);
    if (mode == 1) {
        correction = color * mat3x3<f32>(0.0, 0.0, 0.0, 0.508949410, -0.508946107, 0.000000688, 0.617326653, -0.617322645, 0.000000835);
    } else if (mode == 2) {
        correction = color * mat3x3<f32>(0.0, 0.0, 0.0, 0.202324755, -0.202325509, -0.000000148, 0.517410934, -0.517412862, -0.000000378);
    } else if (mode == 3) {
        correction = color * mat3x3<f32>(0.0, 0.0, 0.0, -0.138536426, 0.138538268, 0.000000206, 3.365584580, -3.365629320, -0.000004994);
    }
    return color + correction * intensity;
}

fn hdColorGrade(inputColor: vec3<f32>, pixel: vec2<f32>) -> vec3<f32> {
    let viewport = u_tonemap.u_viewport;
    if (any(pixel < viewport.xy) || any(pixel >= viewport.zw)) { return inputColor; }
    let adjustments = u_tonemap.u_adjustments;
    let filters = u_tonemap.u_filters;
    var color = inputColor;
    if (adjustments.x != 1.0 || adjustments.y != 1.0) {
        // Change HSV saturation and value while holding hue constant.
        let value = max(color.r, max(color.g, color.b));
        let adjustedValue = 0.5 + (value - 0.5) * adjustments.y;
        color = vec3<f32>(adjustedValue) + (color - vec3<f32>(value)) * (adjustments.x * adjustedValue / max(value, 0.000001));
    }
    color = clamp(hdCompensateColorBlindness(color, i32(filters.w), adjustments.w), vec3<f32>(0.0), vec3<f32>(1.0));
    let current = i32(filters.x);
    let previous = i32(filters.y);
    if (current == previous) {
        color = hdSingleColorFilter(current, color);
    } else {
        let fade = smoothstep(0.0, 1.0, filters.z);
        color = hdLinearToSrgb(mix(hdSrgbToLinear(hdSingleColorFilter(previous, color)),
            hdSrgbToLinear(hdSingleColorFilter(current, color)), fade));
    }
    return clamp(pow(color, vec3<f32>(adjustments.z)), vec3<f32>(0.0), vec3<f32>(1.0));
}

@fragment
fn fs_main(@builtin(position) pixel: vec4<f32>) -> @location(0) vec4<f32> {
    let u_hdr = u_tonemap.u_hdr;
    let u_screen = u_tonemap.u_screen;
    // WebGPU textures and the framebuffer share the top-left origin, so no y flip.
    let uv = vec2<f32>(pixel.x * u_screen.z, pixel.y * u_screen.w);

    var color = textureSampleLevel(u_scene, u_sampler, uv, 0.0).rgb;
    let ao = textureSampleLevel(u_ao, u_sampler, uv, 0.0).r;
    color *= mix(1.0, ao, u_hdr.z);
    let bloom = textureSampleLevel(u_bloom, u_sampler, uv, 0.0).rgb;
    color += bloom * u_hdr.y;
    color *= u_hdr.x;
    color = select(clamp(color, vec3<f32>(0.0), vec3<f32>(1.0)), acesFilmic(color), u_hdr.w > 0.5);
    color = pow(color, vec3<f32>(1.0 / 2.2));
    return vec4<f32>(hdColorGrade(color, pixel.xy), 1.0);
}
`;
