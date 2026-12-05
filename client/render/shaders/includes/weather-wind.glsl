vec3 weatherWindOffset(vec3 vertex, vec3 placed, vec2 modelOrigin, uvec2 profile, uint plane) {
    uint mode = profile.x & 7u;
    bool mergedCanopy = (profile.x & 128u) != 0u;
    vec2 wind = u_weatherWind.xy;
    if ((!mergedCanopy && mode == 0u) || profile.y == 0u || dot(wind, wind) <= 0.00001) return vec3(0.0);

    vec2 plant = (mergedCanopy ? placed.xz : modelOrigin) / 128.0 + u_mapPos * 64.0;
    vec2 fromPlayer = abs(plant - u_playerPos);
    float fade = 1.0 - smoothstep(24.0, 48.0, max(fromPlayer.x, fromPlayer.y));
    if (fade == 0.0) return vec3(0.0);
    float height = float(profile.y);
    if (mergedCanopy || mode == 4u || mode == 6u) {
        float exposed = mergedCanopy ? -placed.y - getHeightInterp(placed.xz, plane) : -vertex.y;
        float canopy = smoothstep(0.40, 0.96, exposed / height);
        float phase = dot(plant, vec2(0.17, 0.25)) - u_weatherWind.z * 0.38;
        float bend = 0.46 + 0.34 * sin(phase) + 0.16 * sin(phase * 1.59 + 1.4);
        float crosswind = 0.09 * sin(phase * 1.15 + 0.9);
        float scale = 0.19 * canopy * fade * mix(0.86, 1.1, u_weatherWind.w);
        vec2 offset = (wind * bend + vec2(-wind.y, wind.x) * crosswind) * scale;
        return vec3(offset.x, 0.0, offset.y);
    }
    float anchor = clamp(abs(vertex.y) / height, 0.0, 1.0);
    if ((profile.x & 64u) != 0u) anchor = 1.0 - anchor;

    // Bend the tips, leaving trunk and grass roots fixed. Nearby plants share gusts.
    float bend = anchor * anchor;
    float phase = dot(plant, vec2(0.49, 0.72)) - u_weatherWind.z * 0.72;
    float gust = 0.55 + 0.29 * sin(phase) + 0.13 * sin(phase * 1.76 + 2.1);
    float flutter = 0.12 * sin(phase * 1.32 + vertex.x * 0.008);
    float scale = (0.14 + clamp(height / 1024.0, 0.0, 0.64))
        * (0.45 + float(min((profile.x >> 3u) & 7u, 6u)) * 0.17)
        * mix(0.71, 1.26, u_weatherWind.w) * bend * fade;
    vec2 offset = (wind * gust + vec2(-wind.y, wind.x) * flutter) * scale;
    return vec3(offset.x, 0.0, offset.y);
}
