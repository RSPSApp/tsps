import { AMBIENT_MOTE_SHAPE } from "../WeatherAmbientMotes";
import { DUST_TRAIL_SHAPE, WIND_TRAIL_SHAPE } from "../WeatherWindTrails";

export { WEATHER_COLOR_FRAGMENT } from "./WeatherColorShader";

export const WEATHER_VERTEX = /* glsl */ `#version 300 es
layout(location=0) in vec2 a_position;

void main() {
    gl_Position = vec4(a_position, 0.0, 1.0);
}
`;

export const WEATHER_PARTICLE_VERTEX = /* glsl */ `#version 300 es
layout(location=0) in vec4 a_center; // world position, alpha
layout(location=1) in vec4 a_fall; // motion or bolt end, shape and size
layout(location=2) in vec2 a_corner;
uniform mat4 u_viewProjection;
uniform vec2 u_targetSize;
uniform vec3 u_cameraRight;
uniform float u_blowingSnow;
out vec2 v_uv;
out float v_alpha;
flat out float v_shape;

vec4 stroke(vec4 start, vec4 end, vec2 corner, float width) {
    vec2 delta = (end.xy / max(end.w, 0.01) - start.xy / max(start.w, 0.01)) * u_targetSize;
    vec2 normal = vec2(-delta.y, delta.x) / max(length(delta), 0.001);
    vec4 position = corner.y < 0.0 ? start : end;
    position.xy += normal * (corner.x * width) * position.w / u_targetSize;
    return position;
}

void main() {
    vec2 corner = a_corner;
    vec4 center = u_viewProjection * vec4(a_center.xyz, 1.0);
    vec4 position = center;
    v_uv = corner;
    v_alpha = a_center.w;
    v_shape = a_fall.w;
    if (center.w <= 0.08 && a_fall.w < 4.0) {
        gl_Position = vec4(0.0, 0.0, 2.0, 1.0);
        return;
    }
    if (a_fall.w <= ${AMBIENT_MOTE_SHAPE}.0) {
        float style = ${AMBIENT_MOTE_SHAPE}.0 - a_fall.w;
        float seed = fract(style);
        bool pollen = style < 1.0;
        bool crystal = style >= 1.0 && style < 2.0;
        float size = pollen ? clamp(29.0 / center.w, 0.95, 2.7)
            : crystal ? clamp(21.0 / center.w, 0.80, 2.2) : clamp(48.0 / center.w, 2.1, 5.8);
        position.xy += corner * size * mix(0.70, 1.22, seed) * center.w * (2.0 / u_targetSize);
        v_alpha *= smoothstep(0.48, 2.3, center.w);
    } else if (a_fall.w < ${WIND_TRAIL_SHAPE}.0) {
        vec4 end = u_viewProjection * vec4(a_fall.xyz, 1.0);
        float depth = min(center.w, end.w);
        if (depth <= 0.10) {
            gl_Position = vec4(0.0, 0.0, 2.0, 1.0);
            return;
        }
        bool dust = a_fall.w < ${DUST_TRAIL_SHAPE}.0;
        float scale = (dust ? ${DUST_TRAIL_SHAPE}.0 : ${WIND_TRAIL_SHAPE}.0) - a_fall.w;
        position = stroke(center, end, corner, 2.0 * scale * clamp(34.0 / depth, 1.3, 4.8));
        v_alpha *= smoothstep(0.9, 2.8, depth);
    } else if (a_fall.w >= 4.0) {
        vec4 end = u_viewProjection * vec4(a_fall.xyz, 1.0);
        position = stroke(center, end, corner, a_fall.w - 4.0);
    } else if (a_fall.w > 3.0) {
        float seed = (a_fall.w - 3.1) / 0.8;
        float angle = seed * 6.283185;
        vec2 axis = vec2(cos(angle), sin(angle));
        float size = clamp(39.0 / center.w, 1.25, 3.6) * mix(0.76, 1.18, fract(seed * 23.79));
        vec2 pixels = (axis * corner.x + vec2(-axis.y, axis.x) * corner.y) * size;
        position.xy += pixels * center.w * (2.0 / u_targetSize);
        v_alpha *= smoothstep(0.9, 2.8, center.w);
    } else if (a_fall.w >= 2.0) {
        float spread = mix(0.09, 0.34, a_fall.w - 2.0);
        vec3 world = a_center.xyz + u_cameraRight * (corner.x * spread)
            + vec3(0.0, -0.15 * (corner.y + 0.88), 0.0);
        position = u_viewProjection * vec4(world, 1.0);
    } else if (a_fall.w >= 1.55) {
        float seed = (a_fall.w - 1.6) / 0.35;
        float size = clamp(26.0 / center.w, 0.82, 1.9) * mix(0.75, 1.22, seed);
        position.xy += corner * size * center.w * (2.0 / u_targetSize);
    } else if (a_fall.w >= 1.0) {
        float seed = (a_fall.w - 1.0) * 2.0;
        float cluster = smoothstep(0.18, 0.40, seed) * (1.0 - smoothstep(0.44, 0.65, seed));
        float streak = u_blowingSnow * smoothstep(0.65, 0.95, seed);
        float size = clamp(41.0 / center.w, 1.2, 3.45) * (0.72 + cluster * 0.47 + fract(seed * 23.79) * 0.24);
        vec4 projectedFall = u_viewProjection * vec4(a_fall.xyz, 0.0);
        vec2 fall = (projectedFall.xy - center.xy / center.w * projectedFall.w) * u_targetSize;
        vec2 axis = length(fall) > 0.001 ? normalize(fall) : vec2(0.0, 1.0);
        vec2 perpendicular = vec2(-axis.y, axis.x);
        vec2 pixels = (perpendicular * corner.x * (1.0 - streak * 0.24) + axis * corner.y * (1.0 + streak * 1.34)) * size;
        position.xy += pixels * center.w * (2.0 / u_targetSize);
        v_alpha *= smoothstep(0.6, 2.4, center.w);
    } else if (a_fall.w < 0.0) {
        vec4 tail = u_viewProjection * vec4(a_center.xyz - a_fall.xyz * 0.065, 1.0);
        position = stroke(tail, center, corner, clamp(32.0 / center.w, 1.1, 3.6));
    } else {
        vec4 tail = u_viewProjection * vec4(a_center.xyz - a_fall.xyz * 0.038, 1.0);
        position = stroke(tail, center, corner, 1.4);
    }
    gl_Position = position;
}
`;

export const WEATHER_PARTICLE_FRAGMENT = /* glsl */ `#version 300 es
precision highp float;
in vec2 v_uv;
in float v_alpha;
flat in float v_shape;
uniform vec3 u_light;
out vec4 fragColor;

float droplet(vec2 point) {
    return 1.0 - smoothstep(0.16, 1.0, length(point * vec2(6.8, 4.8)));
}

void main() {
    float strength;
    vec3 color;
    if (v_shape <= ${AMBIENT_MOTE_SHAPE}.0) {
        float style = ${AMBIENT_MOTE_SHAPE}.0 - v_shape;
        float seed = fract(style);
        float r = length(v_uv);
        if (style < 1.0) {
            float core = 1.0 - smoothstep(0.11, 0.68, r);
            float halo = (1.0 - smoothstep(0.38, 1.0, r)) * 0.23;
            color = mix(vec3(0.78, 0.53, 0.10), vec3(1.0, 0.88, 0.48), core) * u_light;
            strength = max(core, halo);
        } else if (style < 2.0) {
            float angle = seed * 6.283185;
            vec2 uv = mat2(cos(angle), sin(angle), -sin(angle), cos(angle)) * v_uv;
            float facets = abs(uv.x) + abs(uv.y);
            strength = (1.0 - smoothstep(0.32, 0.97, facets)) * (1.0 - smoothstep(0.26, 0.74, r));
            vec3 prism = mix(vec3(0.56, 0.91, 1.0), vec3(0.97, 0.71, 1.0), fract(seed * 3.67));
            color = mix(prism, vec3(1.0, 0.99, 0.93), 1.0 - smoothstep(0.01, 0.47, r));
        } else {
            float core = 1.0 - smoothstep(0.035, 0.31, r);
            float halo = exp(-r * r * 4.5) * (1.0 - smoothstep(0.49, 1.0, r));
            vec3 glow = mix(vec3(0.19, 1.0, 0.53), vec3(0.21, 0.88, 1.0), seed);
            color = mix(glow, vec3(0.90, 1.0, 0.87), core);
            strength = core * 0.77 + halo * 0.23;
        }
        fragColor = vec4(color, strength * v_alpha);
        return;
    } else if (v_shape < ${WIND_TRAIL_SHAPE}.0) {
        bool dust = v_shape < ${DUST_TRAIL_SHAPE}.0;
        float edge = abs(v_uv.x);
        float haze = 1.0 - smoothstep(0.06, 1.0, edge);
        float filament = 1.0 - smoothstep(0.06, 0.42, edge);
        strength = mix(haze, filament, dust ? 0.18 : 0.50);
        color = dust ? mix(vec3(0.71, 0.44, 0.22), vec3(0.98, 0.76, 0.48), filament)
            : mix(vec3(0.54, 0.73, 0.81), vec3(0.91, 0.97, 1.0), filament);
    } else if (v_shape >= 4.0) {
        float edge = abs(v_uv.x);
        float glow = 1.0 - smoothstep(0.13, 1.0, edge);
        float core = 1.0 - smoothstep(0.12, 0.46, edge);
        fragColor = vec4(mix(vec3(0.46, 0.64, 1.0), vec3(0.98, 0.97, 1.0), core), glow * v_alpha);
        return;
    } else if (v_shape > 3.0) {
        float edge = max(max(abs(v_uv.x) * 1.04, abs(v_uv.y) * 1.12),
            abs(v_uv.x) * 0.72 + abs(v_uv.y + v_uv.x * 0.17) * 0.84);
        strength = 1.0 - smoothstep(0.65, 0.99, edge);
        float facet = smoothstep(-0.36, -0.05, v_uv.x + v_uv.y * 0.65);
        color = mix(vec3(0.96, 0.99, 1.0), vec3(0.65, 0.82, 0.97), facet);
    } else if (v_shape >= 2.0) {
        float age = v_shape - 2.0;
        float rise = 4.8 * age * (1.0 - age);
        float spread = 0.22 + age * 0.61;
        float left = droplet(v_uv - vec2(-spread, -0.88 + rise * 0.79));
        float middle = droplet(v_uv - vec2(-0.07, -0.88 + rise));
        float right = droplet(v_uv - vec2(spread * 0.88, -0.88 + rise * 0.54));
        float contact = droplet((v_uv - vec2(0.0, -0.87)) * vec2(0.69, 2.3)) * (1.0 - smoothstep(0.0, 0.31, age));
        strength = max(contact * 0.46, (left * 0.66 + middle + right * 0.55) * smoothstep(0.01, 0.12, age));
        color = vec3(0.83, 0.91, 0.98);
    } else if (v_shape >= 1.55) {
        strength = 1.0 - smoothstep(0.18, 1.0, length(v_uv));
        color = vec3(0.91, 0.94, 1.0);
    } else if (v_shape >= 1.0) {
        float seed = (v_shape - 1.0) * 2.0;
        float cluster = smoothstep(0.18, 0.40, seed) * (1.0 - smoothstep(0.44, 0.65, seed));
        float side = seed < 0.41 ? -1.0 : 1.0;
        float core = 1.0 - smoothstep(0.14, 0.92, length(v_uv + vec2(side * cluster * 0.15, 0.10 * cluster)));
        float lobe = 1.0 - smoothstep(0.1, 0.60, length(v_uv - vec2(side * 0.30, 0.30)));
        strength = max(core, lobe * cluster * 0.76);
        color = mix(vec3(0.81, 0.90, 1.0), vec3(0.98, 0.99, 1.0), fract(seed * 19.37));
    } else if (v_shape < 0.0) {
        strength = (1.0 - smoothstep(0.06, 1.0, abs(v_uv.x))) *
            smoothstep(-1.0, 0.58, v_uv.y) * (1.0 - smoothstep(0.61, 1.0, v_uv.y));
        color = vec3(0.75, 0.53, 0.29);
    } else {
        strength = (1.0 - smoothstep(0.03, 1.0, abs(v_uv.x))) * smoothstep(-1.0, 0.32, v_uv.y);
        color = vec3(0.65, 0.77, 0.91);
    }
    fragColor = vec4(color * u_light, strength * v_alpha);
}
`;
