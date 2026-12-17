// PCF weights and filter choices adapted from 117HD/RLHD shadow_filtering.glsl at 828a758e.
// BSD 2-Clause. See public/images/water/LICENSE-117HD.txt.
export const HD_SHADOW_FILTER_GLSL = /* glsl */ `
float hdShadowDepth(vec2 texel, ivec2 size) {
    return texelFetch(u_hdShadowMap, clamp(ivec2(floor(texel)), ivec2(0), size - 1), 0).r;
}

float hdShadowCompare(vec2 texel, ivec2 size, float receiver) {
    return float(receiver > hdShadowDepth(texel, size));
}

float hdFilteredShadow(vec2 position, ivec2 size, float receiver, int mode, vec2 pixel) {
    float noise = fract(52.9829189 * fract(dot(floor(pixel), vec2(0.06711056, 0.00583715))));
    float angle = noise * 6.2831853;
    vec2 rotation = vec2(cos(angle), sin(angle));
    if (mode == 0 || mode == 3) {
        return hdShadowCompare(position + (mode == 3 ? rotation * 1.25 : vec2(0.0)), size, receiver);
    }
    if (mode == 6) {
        float blocker = 0.0;
        float count = 0.0;
        for (int i = 0; i < 8; i++) {
            float a = angle + float(i) * 2.39996323;
            float depth = hdShadowDepth(position + vec2(cos(a), sin(a)) * sqrt(float(i) + 1.0) * 1.5, size);
            if (depth < receiver) { blocker += depth; count += 1.0; }
        }
        if (count == 0.0) return hdShadowCompare(position, size, receiver);
        float radius = clamp((receiver - blocker / count) * 240.0, 1.0, 8.0);
        float shadow = 0.0;
        for (int i = 0; i < 12; i++) {
            float a = angle + float(i) * 2.39996323;
            vec2 offset = vec2(cos(a), sin(a)) * sqrt((float(i) + 0.5) / 12.0) * radius;
            shadow += hdShadowCompare(position + offset, size, receiver);
        }
        return shadow / 12.0;
    }
    if (mode != 2) {
        vec2 samplePos = position - 0.5 + (mode == 4 ? rotation * 1.25 : vec2(0.0));
        vec2 cell = floor(samplePos);
        vec2 blend = mode == 5 ? vec2(0.5) : fract(samplePos);
        float a = hdShadowCompare(cell, size, receiver);
        float b = hdShadowCompare(cell + vec2(1, 0), size, receiver);
        float c = hdShadowCompare(cell + vec2(0, 1), size, receiver);
        float d = hdShadowCompare(cell + vec2(1, 1), size, receiver);
        return mix(mix(a, b, blend.x), mix(c, d, blend.x), blend.y);
    }
    vec2 cell = floor(position) - 1.0;
    vec2 fraction = fract(position);
    vec3 weightsX = vec3(1.0 - fraction.x, 1.0, fraction.x);
    vec3 weightsY = vec3(1.0 - fraction.y, 1.0, fraction.y);
    float shadow = 0.0;
    for (int y = 0; y < 3; y++) for (int x = 0; x < 3; x++) {
        shadow += hdShadowCompare(cell + vec2(x, y), size, receiver) * weightsX[x] * weightsY[y];
    }
    return shadow * 0.25;
}
`;

export const HD_SHADOW_FILTER_WGSL = /* wgsl */ `
fn hdShadowDepth(texel: vec2<f32>, size: vec2<i32>) -> f32 {
    return textureLoad(u_hdShadowMap, clamp(vec2<i32>(floor(texel)), vec2<i32>(0), size - vec2<i32>(1)), 0);
}

fn hdShadowCompare(texel: vec2<f32>, size: vec2<i32>, receiver: f32) -> f32 {
    return select(0.0, 1.0, receiver > hdShadowDepth(texel, size));
}

fn hdFilteredShadow(position: vec2<f32>, size: vec2<i32>, receiver: f32, mode: i32, pixel: vec2<f32>) -> f32 {
    let noise = fract(52.9829189 * fract(dot(floor(pixel), vec2<f32>(0.06711056, 0.00583715))));
    let angle = noise * 6.2831853;
    let rotation = vec2<f32>(cos(angle), sin(angle));
    if (mode == 0 || mode == 3) {
        let offset = select(vec2<f32>(0.0), rotation * 1.25, mode == 3);
        return hdShadowCompare(position + offset, size, receiver);
    }
    if (mode == 6) {
        var blocker = 0.0;
        var count = 0.0;
        for (var i = 0; i < 8; i++) {
            let a = angle + f32(i) * 2.39996323;
            let depth = hdShadowDepth(position + vec2<f32>(cos(a), sin(a)) * sqrt(f32(i) + 1.0) * 1.5, size);
            if (depth < receiver) { blocker += depth; count += 1.0; }
        }
        if (count == 0.0) { return hdShadowCompare(position, size, receiver); }
        let radius = clamp((receiver - blocker / count) * 240.0, 1.0, 8.0);
        var shadow = 0.0;
        for (var i = 0; i < 12; i++) {
            let a = angle + f32(i) * 2.39996323;
            let offset = vec2<f32>(cos(a), sin(a)) * sqrt((f32(i) + 0.5) / 12.0) * radius;
            shadow += hdShadowCompare(position + offset, size, receiver);
        }
        return shadow / 12.0;
    }
    if (mode != 2) {
        let samplePos = position - 0.5 + select(vec2<f32>(0.0), rotation * 1.25, mode == 4);
        let cell = floor(samplePos);
        let blend = select(fract(samplePos), vec2<f32>(0.5), mode == 5);
        let a = hdShadowCompare(cell, size, receiver);
        let b = hdShadowCompare(cell + vec2<f32>(1.0, 0.0), size, receiver);
        let c = hdShadowCompare(cell + vec2<f32>(0.0, 1.0), size, receiver);
        let d = hdShadowCompare(cell + vec2<f32>(1.0, 1.0), size, receiver);
        return mix(mix(a, b, blend.x), mix(c, d, blend.x), blend.y);
    }
    let cell = floor(position) - 1.0;
    let fraction = fract(position);
    let weightsX = vec3<f32>(1.0 - fraction.x, 1.0, fraction.x);
    let weightsY = vec3<f32>(1.0 - fraction.y, 1.0, fraction.y);
    var shadow = 0.0;
    for (var y = 0; y < 3; y++) {
        for (var x = 0; x < 3; x++) {
            shadow += hdShadowCompare(cell + vec2<f32>(f32(x), f32(y)), size, receiver) * weightsX[x] * weightsY[y];
        }
    }
    return shadow * 0.25;
}
`;
