import { FAR_MIST_SIZE, MIST_DENSITY_CUTOFF_SCALE, MIST_DENSITY_HIGH, MIST_DENSITY_LOW, MIST_DENSITY_SCALE,
    MIST_NEAR_BLEND_END, MIST_NEAR_BLEND_START, MIST_OPACITY_SCALE } from "../WeatherMistDistance";

export const WEATHER_MIST_SPAN = 48;
export const WEATHER_MIST_SIZE = 48;

/** Depth-clipped integration of the shallow fluid and its world-anchored rest profile. */
export const WEATHER_GROUND_MIST_GLSL = /* glsl */ `
uniform float u_mistCoverage;

vec3 mistGroundAt(vec2 local) {
    vec2 grid = clamp(local * ${WEATHER_MIST_SIZE}.0 - 0.5, vec2(0.0), vec2(${WEATHER_MIST_SIZE - 1}.0));
    ivec2 cell = ivec2(grid);
    ivec2 next = min(cell + 1, ivec2(${WEATHER_MIST_SIZE - 1}));
    vec2 f = fract(grid);
    vec3 g00 = texelFetch(u_mistGround, cell, 0).rgb;
    vec3 g10 = texelFetch(u_mistGround, ivec2(next.x, cell.y), 0).rgb;
    vec3 g01 = texelFetch(u_mistGround, ivec2(cell.x, next.y), 0).rgb;
    vec3 g11 = texelFetch(u_mistGround, next, 0).rgb;
    vec3 ground = mix(mix(g00, g10, f.x), mix(g01, g11, f.x), f.y);
    // Covered samples only contribute height where the terrain is valid.
    return vec3(ground.x / max(0.0001, ground.y), ground.y, ground.z);
}

float mistVertical(float altitude, float top) {
    return smoothstep(-0.12, 0.04, altitude) * (1.0 - smoothstep(top * 0.24, top, altitude));
}

float mistRestDensity(vec2 xz) {
    float broad = noise(xz * vec2(0.19, 0.26));
    float lobes = noise(xz * 0.54);
    return smoothstep(${MIST_DENSITY_LOW}, ${MIST_DENSITY_HIGH}, broad * 0.73 + lobes * 0.27) * ${MIST_DENSITY_SCALE};
}

// Density thresholds open gaps in weak banks while preserving moving curls above the cutoff.
float mistCoverageDensity(float density) {
    float cutoff = (1.0 - u_mistCoverage) * ${MIST_DENSITY_CUTOFF_SCALE};
    return max(0.0, density - cutoff) * ${MIST_DENSITY_SCALE} / (${MIST_DENSITY_SCALE} - cutoff);
}

float mistNearWeight(vec2 xz) {
    return 1.0 - smoothstep(${MIST_NEAR_BLEND_START}.0, ${MIST_NEAR_BLEND_END}.0, length(xz - u_mistCenter));
}

vec2 mistFarTexel(ivec2 p) {
    vec2 raw = texelFetch(u_mistFarGround, p, 0).rg;
    float coverage = raw.y > 0.0 ? smoothstep(0.0, 2.0, u_wind.w - (raw.y - 1.0)) : 0.0;
    return vec2(raw.x * coverage, coverage);
}

vec2 farGroundMist(vec3 hit, vec3 ray, float eyeDistance) {
    float share = 1.0 - mistNearWeight(hit.xz);
    vec2 grid = (hit.xz - u_mistFarRegion.xy) / u_mistFarRegion.z - 0.5;
    vec2 margin = min(grid, ${FAR_MIST_SIZE - 1}.0 - grid);
    float edge = smoothstep(0.0, 2.0, min(margin.x, margin.y));
    if (share <= 0.0 || edge <= 0.0) return vec2(0.0);
    ivec2 cell = ivec2(grid);
    vec2 f = fract(grid);
    vec2 ground = mix(mix(mistFarTexel(cell), mistFarTexel(cell + ivec2(1, 0)), f.x),
        mix(mistFarTexel(cell + ivec2(0, 1)), mistFarTexel(cell + ivec2(1, 1)), f.x), f.y);
    if (ground.y <= 0.001) return vec2(0.0);

    // Approximate a shallow path through the bank at the rendered surface.
    float altitude = ground.x / ground.y - hit.y;
    float tolerance = min(0.85, 0.12 + u_mistFarRegion.z * 0.08);
    if (altitude < -tolerance || altitude > u_mistRegion.z * 1.5 + tolerance) return vec2(0.0);
    float density = mistCoverageDensity(mistRestDensity(hit.xz));
    float top = u_mistRegion.z * (0.55 + density * 0.63);
    float layer = smoothstep(-tolerance, -tolerance * 0.20, altitude)
        * (1.0 - smoothstep(top * 0.22, top + tolerance * 0.35, altitude));
    float path = min(3.8, top * 0.55 / max(0.14, abs(ray.y)));
    float mass = layer * path * density * share * edge * smoothstep(0.02, 0.92, ground.y);
    float opacity = (1.0 - exp(-mass * u_mistRegion.w * 3.35))
        * mix(0.70, 0.83, smoothstep(3.0, 21.0, eyeDistance));
    return vec2(opacity, 0.90);
}

vec2 mistDensity(vec3 point, float heightSpan) {
    vec2 local = (point.xz - u_mistRegion.xy) / ${WEATHER_MIST_SPAN}.0;
    vec2 margin = min(local, 1.0 - local);
    float edge = u_mistFarRegion.w > 0.5
        ? mistNearWeight(point.xz) : smoothstep(0.0, 0.155, min(margin.x, margin.y));
    if (edge <= 0.0) return vec2(0.0);
    vec3 ground = mistGroundAt(local);
    if (ground.y <= 0.001) return vec2(0.0);
    float altitude = ground.x - point.y;
    if (altitude < -0.12 - heightSpan || altitude > u_mistRegion.z * 1.70 + heightSpan) return vec2(0.0);

    vec2 flowUv = (point.xz - u_mistFlowRegion.xy) * u_mistFlowRegion.w;
    vec2 flowMargin = min(flowUv, 1.0 - flowUv);
    float flowBlend = smoothstep(0.025, 0.17, min(flowMargin.x, flowMargin.y));
    vec3 flow = vec3(0.0);
    float spin = 0.0;
    if (flowBlend > 0.0) {
        vec4 sampleFlow = texture(u_mistFlow, flowUv);
        flow = (sampleFlow.rgb * 255.0 - 128.0) / vec3(80.0, 64.0, 64.0) * flowBlend;
        spin = sampleFlow.a * flowBlend;
    }
    float density = mistCoverageDensity(mistRestDensity(point.xz) + flow.x);
    if (density <= 0.0001) return vec2(0.0);

    vec2 carried = point.xz + flow.yz;
    float lobes = noise(carried * 0.64 + vec2(altitude * 1.5, -altitude * 1.16));
    float wisps = noise(carried * 1.43 + lobes * 0.91 + vec2(-altitude * 2.18, altitude * 1.62));
    float billow = smoothstep(0.17, 0.82, mix(lobes, wisps, 0.32));
    float top = u_mistRegion.z * (0.34 + min(density, 1.8) * 0.50 + billow * 0.40 + spin * 0.10);
    float layer = (mistVertical(altitude - heightSpan, top) + mistVertical(altitude + heightSpan, top)) * 0.5;
    float cover = smoothstep(0.05, 0.96, ground.y);
    float barrier = ground.z * (1.0 - smoothstep(top * 0.43, top, altitude));
    float mass = layer * edge * cover * (1.0 - barrier * 0.94) * density * mix(0.53, 1.31, billow);
    float brightness = 0.87 + min(0.15, altitude / max(0.1, top) * 0.17) + spin * 0.05;
    return vec2(mass, brightness);
}

vec2 nearGroundMist(vec3 eye, vec3 ray, float eyeDistance) {
    if (u_mistRange.x >= u_mistRange.y) return vec2(0.0);
    vec2 safeRay = mix(vec2(0.00001), ray.xz, greaterThan(abs(ray.xz), vec2(0.00001)));
    bool extended = u_mistFarRegion.w > 0.5;
    vec2 startXZ = extended ? u_mistCenter - ${MIST_NEAR_BLEND_END}.0 : u_mistRegion.xy;
    vec2 endXZ = extended ? u_mistCenter + ${MIST_NEAR_BLEND_END}.0 : u_mistRegion.xy + ${WEATHER_MIST_SPAN}.0;
    vec2 a = (startXZ - eye.xz) / safeRay;
    vec2 b = (endXZ - eye.xz) / safeRay;
    vec2 start = min(a, b), finish = max(a, b);
    float nearPoint = max(0.0, max(start.x, start.y));
    float farPoint = min(eyeDistance, min(finish.x, finish.y));
    if (abs(ray.y) > 0.00001) {
        float low = (u_mistRange.x - eye.y) / ray.y;
        float high = (u_mistRange.y - eye.y) / ray.y;
        nearPoint = max(nearPoint, min(low, high));
        farPoint = min(farPoint, max(low, high));
    } else if (eye.y < u_mistRange.x || eye.y > u_mistRange.y) return vec2(0.0);
    if (farPoint <= nearPoint) return vec2(0.0);

    const int maxSteps = 16;
    float stepCount = clamp(ceil((farPoint - nearPoint) * 1.65), 6.0, float(maxSteps));
    float segment = (farPoint - nearPoint) / stepCount;
    float heightSpan = abs(ray.y) * segment * 0.288675;
    float transmittance = 1.0;
    float scattering = 0.0;
    for (int i = 0; i < maxSteps; ++i) {
        if (float(i) >= stepCount) break;
        float travel = nearPoint + (float(i) + 0.5) * segment;
        vec2 sampleFog = mistDensity(eye + ray * travel, heightSpan);
        float contact = smoothstep(0.015, 0.40, eyeDistance - travel);
        float alpha = 1.0 - exp(-sampleFog.x * segment * contact * u_mistRegion.w * 3.35);
        scattering += transmittance * alpha * sampleFog.y;
        transmittance *= 1.0 - alpha;
        if (transmittance < 0.025) break;
    }
    float opacity = 1.0 - transmittance;
    float limit = mix(0.70, 0.83, smoothstep(3.0, 21.0, eyeDistance));
    return vec2(opacity * limit, scattering / max(opacity, 0.0001));
}

vec2 groundMist(vec3 eye, vec3 ray, float eyeDistance, bool sky) {
    if (u_mistRegion.w <= 0.001) return vec2(0.0);
    vec2 nearMist = nearGroundMist(eye, ray, eyeDistance);
    float opacityScale = ${MIST_OPACITY_SCALE} * u_mistCoverage;
    if (u_mistFarRegion.w <= 0.5 || sky) return vec2(nearMist.x * opacityScale, nearMist.y);
    vec2 farMist = farGroundMist(eye + ray * eyeDistance, ray, eyeDistance);
    float behind = (1.0 - nearMist.x) * farMist.x;
    float opacity = nearMist.x + behind;
    return vec2(opacity * opacityScale, (nearMist.x * nearMist.y + behind * farMist.y) / max(0.0001, opacity));
}
`;
