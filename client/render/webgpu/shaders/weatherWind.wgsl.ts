import { WEATHER_MERGED_CANOPY, WEATHER_TREE_MODE } from "../../../game/plugins/realweather/WeatherCanopy";

export const WEATHER_WIND_WGSL = /* wgsl */ `
fn weatherWindOffset(vertex: vec3<f32>, placed: vec3<f32>, modelOrigin: vec2<f32>, profile: vec2<u32>, plane: u32) -> vec3<f32> {
    let mode = profile.x & 7u;
    let mergedCanopy = (profile.x & ${WEATHER_MERGED_CANOPY}u) != 0u;
    let wind = scene.u_weatherWind.xy;
    if ((!mergedCanopy && mode == 0u) || profile.y == 0u || dot(wind, wind) <= 0.00001) { return vec3<f32>(0.0); }

    let plant = select(modelOrigin, placed.xz, mergedCanopy) / 128.0 + mapU.u_mapPos * 64.0;
    let fromPlayer = abs(plant - scene.u_playerPos);
    let fade = 1.0 - smoothstep(24.0, 48.0, max(fromPlayer.x, fromPlayer.y));
    if (fade == 0.0) { return vec3<f32>(0.0); }
    let height = f32(profile.y);
    if (mergedCanopy || mode == 4u || mode == ${WEATHER_TREE_MODE}u) {
        var exposed = -vertex.y;
        if (mergedCanopy) { exposed = -placed.y - getHeightInterp(placed.xz, plane); }
        let canopy = smoothstep(0.40, 0.96, exposed / height);
        let phase = dot(plant, vec2<f32>(0.17, 0.25)) - scene.u_weatherWind.z * 0.38;
        let bend = 0.46 + 0.34 * sin(phase) + 0.16 * sin(phase * 1.59 + 1.4);
        let crosswind = 0.09 * sin(phase * 1.15 + 0.9);
        let scale = 0.19 * canopy * fade * mix(0.86, 1.1, scene.u_weatherWind.w);
        let offset = (wind * bend + vec2<f32>(-wind.y, wind.x) * crosswind) * scale;
        return vec3<f32>(offset.x, 0.0, offset.y);
    }
    var anchor = clamp(abs(vertex.y) / height, 0.0, 1.0);
    if ((profile.x & 64u) != 0u) { anchor = 1.0 - anchor; }

    let bend = anchor * anchor;
    let phase = dot(plant, vec2<f32>(0.49, 0.72)) - scene.u_weatherWind.z * 0.72;
    let gust = 0.55 + 0.29 * sin(phase) + 0.13 * sin(phase * 1.76 + 2.1);
    let flutter = 0.12 * sin(phase * 1.32 + vertex.x * 0.008);
    let scale = (0.14 + clamp(height / 1024.0, 0.0, 0.64))
        * (0.45 + f32(min((profile.x >> 3u) & 7u, 6u)) * 0.17)
        * mix(0.71, 1.26, scene.u_weatherWind.w) * bend * fade;
    let offset = (wind * gust + vec2<f32>(-wind.y, wind.x) * flutter) * scale;
    return vec3<f32>(offset.x, 0.0, offset.y);
}
`;
