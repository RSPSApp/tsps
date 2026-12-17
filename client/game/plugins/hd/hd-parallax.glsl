// Adapted from 117HD/RLHD utils/displacement.glsl.
// Copyright (c) 2023, Hooder. BSD-2-Clause, see textures/LICENSE-117HD.txt.

vec2 hdParallaxUv(vec2 uv, vec2 material, vec3 position, vec3 dx, vec3 dy, vec2 ux, vec2 uy) {
    if (material.x <= 0.0 || material.y <= 0.0) return uv;
    vec2 offset = abs(position.xz - u_playerPos);
    float detail = 1.0 - smoothstep(24.0, 48.0, max(offset.x, offset.y));
    float uvDet = ux.x * uy.y - ux.y * uy.x;
    if (detail <= 0.0 || abs(uvDet) <= 1e-12) return uv;

    vec3 tangent = -(dx * uy.y - dy * ux.y) / uvDet;
    vec3 bitangent = -(dy * ux.x - dx * uy.x) / uvDet;
    vec3 plane = cross(tangent, bitangent);
    float worldScale = sqrt(length(plane));
    if (worldScale <= 1e-6) return uv;
    tangent /= worldScale;
    bitangent /= worldScale;
    plane = cross(tangent, bitangent);
    vec3 camera = -(u_viewMatrix[3].xyz * mat3(u_viewMatrix));
    vec3 view = normalize(camera - position);
    float rayZ = dot(plane, view);
    float visible = smoothstep(0.005, 0.02, abs(rayZ) / length(plane));
    if (visible <= 0.0) return uv;
    vec3 normal = normalize(plane) * sign(rayZ);
    vec3 normalCrossView = cross(normal, view);
    vec2 uvPerHeight = vec2(dot(bitangent, normalCrossView), -dot(tangent, normalCrossView)) / rayZ;
    vec2 deltaUv = uvPerHeight * material.y * visible * detail;
    float layerWeight = 1.0 - 1.0 / (1.0 + dot(uvPerHeight, uvPerHeight));
    int layers = int(ceil(mix(1.0, 16.0, layerWeight)));
    float layerHeight = 1.0 / float(layers);
    float averageHeight = textureLod(u_hdTextures, vec3(0.5, 0.5, material.x), 1000.0).r;
    vec2 rayOrigin = uv + deltaUv * averageHeight;
    float layer = 1.0, height = 1.0, previousLayer = 1.0, previousHeight = 1.0;
    for (int i = 0; i <= layers; ++i) {
        previousLayer = layer;
        previousHeight = height;
        layer = max(0.0, 1.0 - float(i) * layerHeight);
        height = textureGrad(u_hdTextures, vec3(rayOrigin - deltaUv * layer, material.x), ux, uy).r;
        if (layer <= height) break;
    }
    float overshoot = height - layer;
    float interval = previousLayer - previousHeight + overshoot;
    if (interval > 0.0) layer = mix(layer, previousLayer, overshoot / interval);
    return uv + deltaUv * (averageHeight - layer);
}
