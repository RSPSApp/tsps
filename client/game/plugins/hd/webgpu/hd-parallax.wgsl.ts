// Adapted from 117HD/RLHD utils/displacement.glsl.
// Copyright (c) 2023, Hooder. BSD-2-Clause, see ../textures/LICENSE-117HD.txt.

export const HD_PARALLAX_WGSL = `
fn hdParallaxUv(uv: vec2<f32>, material: vec2<f32>, position: vec3<f32>,
    dx: vec3<f32>, dy: vec3<f32>, ux: vec2<f32>, uy: vec2<f32>) -> vec2<f32> {
    if (material.x <= 0.0 || material.y <= 0.0) { return uv; }
    let offset = abs(position.xz - scene.u_playerPos);
    let detail = 1.0 - smoothstep(24.0, 48.0, max(offset.x, offset.y));
    let uvDet = ux.x * uy.y - ux.y * uy.x;
    if (detail <= 0.0 || abs(uvDet) <= 1e-12) { return uv; }

    var tangent = -(dx * uy.y - dy * ux.y) / uvDet;
    var bitangent = -(dy * ux.x - dx * uy.x) / uvDet;
    let worldScale = sqrt(length(cross(tangent, bitangent)));
    if (worldScale <= 1e-6) { return uv; }
    tangent /= worldScale;
    bitangent /= worldScale;
    let plane = cross(tangent, bitangent);
    let camera = hd.u_hdInverseView[3].xyz;
    let view = normalize(camera - position);
    let rayZ = dot(plane, view);
    let visible = smoothstep(0.005, 0.02, abs(rayZ) / length(plane));
    if (visible <= 0.0) { return uv; }
    let normal = normalize(plane) * sign(rayZ);
    let normalCrossView = cross(normal, view);
    let uvPerHeight = vec2<f32>(dot(bitangent, normalCrossView), -dot(tangent, normalCrossView)) / rayZ;
    let deltaUv = uvPerHeight * material.y * visible * detail;
    let layerWeight = 1.0 - 1.0 / (1.0 + dot(uvPerHeight, uvPerHeight));
    let layers = i32(ceil(mix(1.0, 16.0, layerWeight)));
    let layerHeight = 1.0 / f32(layers);
    let mip = i32(textureNumLevels(u_hdTextures)) - 1;
    let averageHeight = textureLoad(u_hdTextures, vec2<i32>(0), i32(material.x), mip).r;
    let rayOrigin = uv + deltaUv * averageHeight;
    var layer = 1.0;
    var height = 1.0;
    var previousLayer = 1.0;
    var previousHeight = 1.0;
    for (var i = 0; i <= layers; i++) {
        previousLayer = layer;
        previousHeight = height;
        layer = max(0.0, 1.0 - f32(i) * layerHeight);
        height = hdSampleTexture(material.x, rayOrigin - deltaUv * layer, ux, uy).r;
        if (layer <= height) { break; }
    }
    let overshoot = height - layer;
    let interval = previousLayer - previousHeight + overshoot;
    if (interval > 0.0) { layer = mix(layer, previousLayer, overshoot / interval); }
    return uv + deltaUv * (averageHeight - layer);
}
`;
