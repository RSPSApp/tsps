/**
 * How the overlays drawn over the world (hitsplats, overhead text, prayers, health bars, labels)
 * sample their textures: the interface's texelAaUv (widgets/gl/renderer.ts) for straight-alpha
 * textures. Each step between two texels is blended over one screen pixel, like RuneLite's hybrid
 * UI scaling, so strokes keep one width at 1.8x. On whole-number scales, with the quad's corners on
 * whole pixels, it equals nearest. The four texels are weighted by alpha, so the transparent ones
 * add no dark fringe.
 */
export const TEXEL_AA_GLSL = `
highp vec4 texelAaFetch(sampler2D tex, ivec2 p, ivec2 size) {
    highp vec4 c = texelFetch(tex, clamp(p, ivec2(0), size - 1), 0);
    return vec4(c.rgb * c.a, c.a);
}
highp vec4 texelAa(sampler2D tex, highp vec2 uv) {
    ivec2 size = textureSize(tex, 0);
    highp vec2 pix = uv * vec2(size);
    highp vec2 seam = floor(pix + 0.5);
    pix = seam + clamp((pix - seam) / max(fwidth(pix), vec2(1e-5)), -0.5, 0.5) - 0.5;
    highp vec2 base = floor(pix);
    highp vec2 f = pix - base;
    ivec2 p = ivec2(base);
    highp vec4 c = mix(
        mix(texelAaFetch(tex, p, size), texelAaFetch(tex, p + ivec2(1, 0), size), f.x),
        mix(texelAaFetch(tex, p + ivec2(0, 1), size), texelAaFetch(tex, p + ivec2(1, 1), size), f.x),
        f.y);
    return vec4(c.rgb / max(c.a, 1e-4), c.a);
}
`;

export const TEXEL_AA_WGSL = `
fn texelAaFetch(tex: texture_2d<f32>, p: vec2<i32>, size: vec2<i32>) -> vec4<f32> {
    let c = textureLoad(tex, clamp(p, vec2<i32>(0), size - vec2<i32>(1)), 0);
    return vec4<f32>(c.rgb * c.a, c.a);
}
fn texelAa(tex: texture_2d<f32>, uv: vec2<f32>) -> vec4<f32> {
    let size = vec2<i32>(textureDimensions(tex));
    let texel = uv * vec2<f32>(size);
    let seam = floor(texel + 0.5);
    let pix = seam + clamp((texel - seam) / max(fwidth(texel), vec2<f32>(1e-5)), vec2<f32>(-0.5), vec2<f32>(0.5)) - 0.5;
    let base = floor(pix);
    let f = pix - base;
    let p = vec2<i32>(base);
    let c = mix(
        mix(texelAaFetch(tex, p, size), texelAaFetch(tex, p + vec2<i32>(1, 0), size), f.x),
        mix(texelAaFetch(tex, p + vec2<i32>(0, 1), size), texelAaFetch(tex, p + vec2<i32>(1, 1), size), f.x),
        f.y);
    return vec4<f32>(c.rgb / max(c.a, 1e-4), c.a);
}
`;
