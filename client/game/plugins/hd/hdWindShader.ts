import { HD_WIND_ACTOR_LIMIT } from "./HdWind";

// Adapted from 117HD/RLHD comp.glsl and priority_render.glsl (BSD-2-Clause,
// textures/LICENSE-117HD.txt). Positions at the shader boundary are in tiles.
export const HD_WIND_GLSL = `
uniform vec4 u_hdWind;
uniform vec4 u_hdWindActors[${HD_WIND_ACTOR_LIMIT}];

float hdWindHash(vec2 p) {
    vec3 q = fract(vec3(p.xyx) * 0.1031);
    q += dot(q, q.yzx + 33.33);
    return fract((q.x + q.y) * q.z);
}

float hdWindNoise(vec2 p) {
    vec2 cell = floor(p), f = smoothstep(0.0, 1.0, fract(p));
    return mix(mix(hdWindHash(cell), hdWindHash(cell + vec2(1.0, 0.0)), f.x),
        mix(hdWindHash(cell + vec2(0.0, 1.0)), hdWindHash(cell + 1.0), f.x), f.y);
}

vec3 hdWindDisplacement(vec3 world, vec3 vertex, vec2 origin, uvec2 profile, uint plane) {
    uint mode = profile.x & 7u;
    if (mode == 0u || mode > 5u || profile.y == 0u || (u_hdWind.y <= 0.0 && u_hdWind.w == 0.0)) return vec3(0.0);
    vec2 deltaPlayer = abs(origin - u_playerPos);
    float detail = 1.0 - smoothstep(24.0, 48.0, max(deltaPlayer.x, deltaPlayer.y));
    if (detail <= 0.0) return vec3(0.0);
    float height = float(profile.y);
    float anchor = clamp(abs(vertex.y) / height, 0.0, 1.0);
    if ((profile.x & 64u) != 0u) anchor = 1.0 - anchor;
    vec3 displacement = vec3(0.0);

    if (u_hdWind.y > 0.0) {
        const float modifiers[7] = float[7](0.25, 0.5, 0.75, 1.0, 1.25, 1.5, 2.0);
        float multiplier = modifiers[int(min((profile.x >> 3u) & 7u, 6u))];
        float gust = hdWindNoise((origin * 128.0 + u_hdWind.x) * 0.04);
        float angle = u_hdWind.z - gust * 1.57079633;
        vec2 direction = vec2(cos(angle), sin(angle));
        float strength = clamp((abs(world.y * 128.0 - vertex.y) + height) / 1280.0, 0.0, 1.0) * u_hdWind.y;
        float sway = anchor;
        if (mode >= 3u) {
            float localWind = hdWindNoise((floor(vertex.xz / 150.0 + 0.5) * 150.0 + u_hdWind.x) * 0.04) - 0.5;
            if (mode == 4u) {
                float side = clamp((abs(vertex.x) + abs(vertex.z) - 50.0) / 10.0, 0.0, 1.0);
                float canopy = clamp((anchor - 0.5) / 0.2, 0.0, 1.0);
                sway *= mix(side, 1.0, canopy) * step(0.3, anchor);
            } else if (mode == 5u) {
                // Geometry has no pre-lighting scenery vertex normal. Use a local ripple.
                displacement.xz += vec2(-direction.y, direction.x) * localWind * strength * anchor * multiplier * 0.5;
                displacement.y += localWind * strength * anchor * multiplier * 0.25;
                sway = 0.0;
            } else {
                displacement.xz += direction * localWind * strength * anchor * 0.2;
                sway = max(0.0, anchor - 0.2);
            }
        }
        displacement.xz += direction * (gust * strength * sway * multiplier);
    }

    if (mode == 1u) {
        float total = 0.0;
        for (int i = 0; i < ${HD_WIND_ACTOR_LIMIT}; i++) {
            if (float(i) >= u_hdWind.w) break;
            vec4 actor = u_hdWindActors[i];
            if (uint(actor.w) != plane) continue;
            vec2 fromActor = world.xz - actor.xy;
            float distance = length(fromActor);
            if (distance >= actor.z) continue;
            float weight = 1.0 - distance / actor.z;
            float amount = height / 128.0 * anchor * weight * weight;
            displacement.xz += fromActor / max(distance, 0.0001) * amount * (1.0 - weight) * 0.5;
            displacement.y += amount * weight;
            total += weight;
            if (total >= 2.0) break;
        }
    }
    return clamp(displacement * detail, vec3(-2.0), vec3(2.0));
}
`;

export const HD_WIND_WGSL = `
fn hdWindHash(p: vec2<f32>) -> f32 {
    var q = fract(p.xyx * 0.1031);
    q += vec3<f32>(dot(q, q.yzx + vec3<f32>(33.33)));
    return fract((q.x + q.y) * q.z);
}

fn hdWindNoise(p: vec2<f32>) -> f32 {
    let cell = floor(p);
    let f = smoothstep(vec2<f32>(0.0), vec2<f32>(1.0), fract(p));
    return mix(mix(hdWindHash(cell), hdWindHash(cell + vec2<f32>(1.0, 0.0)), f.x),
        mix(hdWindHash(cell + vec2<f32>(0.0, 1.0)), hdWindHash(cell + vec2<f32>(1.0)), f.x), f.y);
}

fn hdWindDisplacement(world: vec3<f32>, vertex: vec3<f32>, origin: vec2<f32>, profile: vec2<u32>, plane: u32) -> vec3<f32> {
    let wind = hd.u_hdWind;
    let mode = profile.x & 7u;
    if (mode == 0u || mode > 5u || profile.y == 0u || (wind.y <= 0.0 && wind.w == 0.0)) { return vec3<f32>(0.0); }
    let deltaPlayer = abs(origin - scene.u_playerPos);
    let detail = 1.0 - smoothstep(24.0, 48.0, max(deltaPlayer.x, deltaPlayer.y));
    if (detail <= 0.0) { return vec3<f32>(0.0); }
    let height = f32(profile.y);
    var anchor = clamp(abs(vertex.y) / height, 0.0, 1.0);
    if ((profile.x & 64u) != 0u) { anchor = 1.0 - anchor; }
    var displacement = vec3<f32>(0.0);

    if (wind.y > 0.0) {
        let modifiers = array<f32, 7>(0.25, 0.5, 0.75, 1.0, 1.25, 1.5, 2.0);
        let multiplier = modifiers[min((profile.x >> 3u) & 7u, 6u)];
        let gust = hdWindNoise((origin * 128.0 + vec2<f32>(wind.x)) * 0.04);
        let angle = wind.z - gust * 1.57079633;
        let direction = vec2<f32>(cos(angle), sin(angle));
        let strength = clamp((abs(world.y * 128.0 - vertex.y) + height) / 1280.0, 0.0, 1.0) * wind.y;
        var sway = anchor;
        if (mode >= 3u) {
            let localWind = hdWindNoise((floor(vertex.xz / 150.0 + vec2<f32>(0.5)) * 150.0 + vec2<f32>(wind.x)) * 0.04) - 0.5;
            if (mode == 4u) {
                let side = clamp((abs(vertex.x) + abs(vertex.z) - 50.0) / 10.0, 0.0, 1.0);
                let canopy = clamp((anchor - 0.5) / 0.2, 0.0, 1.0);
                sway *= mix(side, 1.0, canopy) * step(0.3, anchor);
            } else if (mode == 5u) {
                displacement += vec3<f32>(-direction.y, 0.5, direction.x) * localWind * strength * anchor * multiplier * 0.5;
                sway = 0.0;
            } else {
                displacement += vec3<f32>(direction.x, 0.0, direction.y) * localWind * strength * anchor * 0.2;
                sway = max(0.0, anchor - 0.2);
            }
        }
        displacement += vec3<f32>(direction.x, 0.0, direction.y) * (gust * strength * sway * multiplier);
    }

    if (mode == 1u) {
        var total = 0.0;
        for (var i = 0; i < ${HD_WIND_ACTOR_LIMIT}; i++) {
            if (f32(i) >= wind.w) { break; }
            let actor = hd.u_hdWindActors[i];
            if (u32(actor.w) != plane) { continue; }
            let fromActor = world.xz - actor.xy;
            let distance = length(fromActor);
            if (distance >= actor.z) { continue; }
            let weight = 1.0 - distance / actor.z;
            let amount = height / 128.0 * anchor * weight * weight;
            let horizontal = fromActor / max(distance, 0.0001) * amount * (1.0 - weight) * 0.5;
            displacement += vec3<f32>(horizontal.x, amount * weight, horizontal.y);
            total += weight;
            if (total >= 2.0) { break; }
        }
    }
    return clamp(displacement * detail, vec3<f32>(-2.0), vec3<f32>(2.0));
}
`;
