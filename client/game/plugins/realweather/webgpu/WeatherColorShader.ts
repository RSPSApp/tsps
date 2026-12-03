import { OBJECT_TOP_RESOLUTION, WEATHER_FULL_SHELTER, WEATHER_SHELTER_RESOLUTION } from "../../../../render/loader/WeatherObjectTopData";
import { AIR_FOG_WGSL } from "../WeatherFogOptics";
import { WEATHER_CLIMATE_RADIUS, WEATHER_CLIMATE_SIZE, WeatherClimateMode } from "../WeatherClimateMask";
import { WEATHER_DEPOSITION_LAYER, WEATHER_GROUND_PLANES, WEATHER_GROUND_SIZE,
    WEATHER_INVALID_GROUND_HEIGHT, WEATHER_LAND_COVERAGE, WEATHER_MAX_SNOW_DEPTH, WEATHER_OBJECT_SIZE,
    WEATHER_SHELTER_MASK_LAYER, WEATHER_WALL_MASK_LAYER } from "../WeatherGround";
import { WEATHER_SKY_WGSL } from "./WeatherSkyShader";

export const WEATHER_COLOR_SHADER = /* wgsl */ `
struct Weather {
    inverseProjection: mat4x4<f32>,
    cameraToWorld: mat4x4<f32>,
    light: vec4<f32>,
    fog: vec4<f32>,
    ground: vec4<f32>,
    output: vec4<f32>, // zero for display, 1 + filmic exposure for linear, wetness enabled, flash, lightning glow
    viewport: vec4<f32>,
    sun: vec4<f32>,
    moon: vec4<f32>,
    atmosphere: vec4<f32>, // cloud cover, night, twilight, rain
    wind: vec4<f32>, // integrated drift X/Z, gust, time
    strike: vec4<f32>, // direction, sky amount
    scenery: vec4<f32>, // settled snow, wetness, exposed atlas enabled
    projection: mat4x4<f32>,
    airRange: vec4<f32>, // terrain draw distance, storm shade
    deposits: vec4<f32>, // settled sand on scenery, freezing rain glaze, climate mode
    skyEffects: vec4<f32>, // rainbow, aurora, curtain phase, seasonal coolness
    distortion: vec4<f32>, // heat, hurricane, across-screen wind, sheet travel
}

@group(0) @binding(0) var<uniform> weather: Weather;
@group(0) @binding(1) var sceneColor: texture_2d<f32>;
@group(0) @binding(2) var sceneDepth: texture_depth_2d;
@group(0) @binding(3) var groundMap: texture_2d<f32>;
@group(0) @binding(4) var coverageMap: texture_2d<f32>;
@group(0) @binding(5) var coverageSampler: sampler;
@group(0) @binding(6) var sceneryMap: texture_2d<f32>;
@group(0) @binding(7) var trackMap: texture_2d<f32>;
@group(0) @binding(8) var climateMap: texture_2d<f32>;

@vertex
fn vs_weather(@builtin(vertex_index) index: u32) -> @builtin(position) vec4<f32> {
    let uv = vec2<f32>(f32((index << 1u) & 2u), f32(index & 2u));
    return vec4<f32>(uv * 2.0 - 1.0, 0.0, 1.0);
}

fn hash(cell: vec2<f32>) -> f32 {
    let p = fract(vec3<f32>(cell.xyx) * 0.1031);
    let scrambled = p + dot(p, p.yzx + 33.33);
    return fract((scrambled.x + scrambled.y) * scrambled.z);
}

fn noise(samplePoint: vec2<f32>) -> f32 {
    let cell = floor(samplePoint);
    let f = fract(samplePoint);
    let blend = f * f * (3.0 - 2.0 * f);
    return mix(
        mix(hash(cell), hash(cell + vec2<f32>(1.0, 0.0)), blend.x),
        mix(hash(cell + vec2<f32>(0.0, 1.0)), hash(cell + vec2<f32>(1.0)), blend.x),
        blend.y);
}

fn displayColor(color: vec3<f32>) -> vec3<f32> {
    if (weather.output.x > 0.5) {
        return pow(max(color, vec3<f32>(0.0)), vec3<f32>(2.2));
    }
    return color;
}

fn atmosphereColor(color: vec3<f32>) -> vec3<f32> {
    let output = displayColor(color);
    let exposure = weather.output.x - 1.0;
    if (exposure <= 0.0) { return output; }
    // Invert the tone curve so the sky and CPU-encoded fog share the same palette.
    let y = min(output, vec3<f32>(0.999));
    let a = 2.51 - 2.43 * y;
    let b = 0.03 - 0.59 * y;
    let c = 0.14 * y;
    return (sqrt(b * b + 4.0 * a * c) - b) / (2.0 * a * exposure);
}

${WEATHER_SKY_WGSL}

fn viewPoint(pixel: vec2<f32>, depth: f32) -> vec3<f32> {
    let uv = pixel / vec2<f32>(textureDimensions(sceneDepth));
    let clip = vec4<f32>(uv.x * 2.0 - 1.0, 1.0 - uv.y * 2.0, depth * 2.0 - 1.0, 1.0);
    let view = weather.inverseProjection * clip;
    return view.xyz / view.w;
}

fn depthPoint(pixel: vec2<f32>) -> vec3<f32> {
    let at = clamp(pixel, weather.viewport.xy + 0.5, weather.viewport.zw - 0.5);
    return viewPoint(at, textureLoad(sceneDepth, vec2<i32>(at), 0));
}

fn sceneNormal(pixel: vec2<f32>, eyePoint: vec3<f32>) -> vec3<f32> {
    // Pick the nearer-depth side independently along each axis. This avoids inheriting a
    // fountain rim's slope from a water pixel, a prop's normal from the ground behind it, or
    // a sky-facing normal from a foreground occluder.
    let left = eyePoint - depthPoint(pixel - vec2<f32>(2.0, 0.0));
    let right = depthPoint(pixel + vec2<f32>(2.0, 0.0)) - eyePoint;
    let above = eyePoint - depthPoint(pixel - vec2<f32>(0.0, 2.0));
    let below = depthPoint(pixel + vec2<f32>(0.0, 2.0)) - eyePoint;
    let first = weather.viewport.xy + 0.5;
    let last = weather.viewport.zw - 0.5;
    // A tap clamped to the current pixel would otherwise win with a zero-length tangent.
    let useRight = pixel.x == first.x || (pixel.x < last.x && abs(right.z) < abs(left.z));
    let useBelow = pixel.y == first.y || (pixel.y < last.y && abs(below.z) < abs(above.z));
    let tangentX = select(left, right, useRight);
    let tangentY = select(above, below, useBelow);
    let area = cross(tangentX, tangentY);
    let oriented = select(area, -area, dot(area, eyePoint) > 0.0);
    let normal = oriented / max(length(oriented), 0.000001);
    return (weather.cameraToWorld * vec4<f32>(normal, 0.0)).xyz;
}

fn strikeVisibility(world: vec3<f32>, eye: vec3<f32>) -> f32 {
    if (weather.scenery.w < 0.5) { return 1.0; }
    let light = weather.strike.xyz;
    let ray = vec3<f32>(dot(light, weather.cameraToWorld[0].xyz),
                        dot(light, weather.cameraToWorld[1].xyz),
                        dot(light, weather.cameraToWorld[2].xyz));
    let size = vec2<f32>(textureDimensions(sceneDepth));
    for (var i = 0u; i < 16u; i++) {
        let stepIndex = f32(i) + 2.0;
        let travel = 0.10 + stepIndex * stepIndex * 0.037;
        // The height atlas also catches static casters just outside the frame.
        if (weather.scenery.z > 0.5) {
            let probe = world + light * travel;
            let grid = probe.xz - weather.ground.xy;
            if (all(grid >= vec2<f32>(0.0)) && all(grid < vec2<f32>(${WEATHER_GROUND_SIZE}.0))) {
                let scaled = grid * ${OBJECT_TOP_RESOLUTION}.0;
                let column = textureLoad(sceneryMap, vec2<i32>(scaled), 0);
                let top = column.x + dot(fract(scaled) - 0.5, column.yz) / ${OBJECT_TOP_RESOLUTION}.0;
                if (column.w >= 0.44 && world.y - top > 0.39 && probe.y >= top + 0.10) {
                    return 0.22;
                }
            }
        }
        // Trace against the rendered depth too, so actors and visible moving scenery cast
        // shadows. A thickness bound keeps background lookups from closing unrelated gaps.
        let probe = eye + ray * travel;
        let clip = weather.projection * vec4<f32>(probe, 1.0);
        if (clip.w <= 0.01) { continue; }
        let ndc = clip.xy / clip.w;
        let pixel = vec2<f32>(ndc.x * 0.5 + 0.5, 0.5 - ndc.y * 0.5) * size;
        if (any(pixel < weather.viewport.xy) || any(pixel >= weather.viewport.zw)) { continue; }
        let sampleDepth = textureLoad(sceneDepth, vec2<i32>(pixel), 0);
        if (sampleDepth >= 0.9999994) { continue; }
        let occluder = viewPoint(floor(pixel) + 0.5, sampleDepth);
        let gap = occluder.z - probe.z;
        let thickness = 0.25 + 0.018 * min(35.0, -probe.z);
        // Near an overhead camera, a player's head is much closer to the camera than
        // the ground ray. Admit it only when they still share a narrow vertical column.
        let offset = (weather.cameraToWorld * vec4<f32>(occluder - probe, 0.0)).xyz;
        let overhead = dot(offset.xz, offset.xz) < 0.068 && offset.y < -0.09 && offset.y > -2.6;
        if (gap > 0.075 && (gap < thickness || overhead)) { return 0.28; }
    }
    return 1.0;
}

fn terrainAgreement(height: vec4<f32>, f: vec2<f32>, worldY: f32) -> f32 {
    let a = height.x; let b = height.y; let c = height.z; let d = height.w;
    let diagonal = select(a + (c - a) * f.y + (d - c) * f.x,
                          a + (b - a) * f.x + (d - b) * f.y, f.x >= f.y);
    let opposite = select(d + (c - d) * (1.0 - f.x) + (b - d) * (1.0 - f.y),
                          a + (b - a) * f.x + (c - a) * f.y, f.x + f.y <= 1.0);
    let bilinear = mix(mix(a, b, f.x), mix(c, d, f.x), f.y);
    let error = min(abs(worldY - bilinear), min(abs(worldY - diagonal), abs(worldY - opposite)));
    return 1.0 - smoothstep(0.075, 0.31, error);
}

fn surfaceColumn(cell: vec2<i32>, grid: vec2<f32>, worldY: f32) -> vec4<f32> {
    let limit = vec2<i32>(${WEATHER_OBJECT_SIZE - 1});
    let column = textureLoad(sceneryMap, clamp(cell, vec2<i32>(0), limit), 0);
    let delta = grid - (vec2<f32>(cell) + 0.5) / ${OBJECT_TOP_RESOLUTION}.0;
    let height = column.x + dot(delta, column.yz);
    let shape = 1.0 - smoothstep(0.055, 0.24, abs(worldY - height));
    let solid = max(column.w, 0.0) * shape;
    let water = -min(column.w, 0.0) * shape;
    return vec4<f32>(solid, water, column.yz * solid);
}

fn sceneryCoverage(grid: vec2<f32>, worldY: f32) -> vec4<f32> {
    if (weather.scenery.z < 0.5) { return vec4<f32>(0.0); }
    let scaled = grid * ${OBJECT_TOP_RESOLUTION}.0 - 0.5;
    let cell = vec2<i32>(floor(scaled));
    let f = fract(scaled);
    // Match each column's height before blending. The water in a basin cannot bleed its
    // mask across the raised edge, and the cap on a post cannot paint its sides.
    let a = surfaceColumn(cell, grid, worldY);
    let b = surfaceColumn(cell + vec2<i32>(1, 0), grid, worldY);
    let c = surfaceColumn(cell + vec2<i32>(0, 1), grid, worldY);
    let d = surfaceColumn(cell + vec2<i32>(1, 1), grid, worldY);
    return mix(mix(a, b, f.x), mix(c, d, f.x), f.y);
}

fn waterRipples(point: vec2<f32>, time: f32) -> f32 {
    let p = point * 1.31;
    let base = floor(p - 0.5);
    var waves = 0.0;
    // Let ripples cross cell boundaries, and move each impact when its cycle ends.
    for (var z = 0; z < 2; z++) {
        for (var x = 0; x < 2; x++) {
            let cell = base + vec2<f32>(f32(x), f32(z));
            let seed = hash(cell);
            let clock = time * mix(0.95, 1.55, seed) + seed;
            let age = fract(clock);
            let event = cell + floor(clock) * vec2<f32>(13.43, -17.19);
            let center = cell + vec2<f32>(hash(event + 5.43), hash(event - 13.7));
            let front = distance(p, center) - mix(0.025, 0.28, age);
            let crest = 1.0 - smoothstep(0.005, 0.030, abs(front));
            let trough = 1.0 - smoothstep(0.005, 0.033, abs(front + 0.034));
            let fade = smoothstep(0.025, 0.16, age) * (1.0 - smoothstep(0.33, 0.98, age));
            waves += (crest - trough * 0.42) * fade * smoothstep(0.24, 0.72, hash(event + 87.23));
        }
    }
    return clamp(waves, -0.6, 1.0);
}

fn tileGrade(at: vec2<i32>, heightLayer: i32, fallback: vec2<f32>) -> vec2<f32> {
    let limit = vec2<i32>(${WEATHER_GROUND_SIZE - 1});
    let height = textureLoad(groundMap, clamp(at, vec2<i32>(0), limit) + vec2<i32>(0, heightLayer), 0);
    if (height.x >= ${WEATHER_INVALID_GROUND_HEIGHT}.0) { return fallback; }
    return vec2<f32>(height.y + height.w - height.x - height.z, height.z + height.w - height.x - height.y) * 0.5;
}

fn terrainGrade(grid: vec2<f32>, tile: vec4<f32>, heightLayer: i32) -> vec2<f32> {
    // Interpolate the slopes at tile centers so a shared edge has one downhill direction.
    let center = grid - 0.5;
    let cell = vec2<i32>(floor(center));
    let f = fract(center);
    let fallback = vec2<f32>(tile.y + tile.w - tile.x - tile.z, tile.z + tile.w - tile.x - tile.y) * 0.5;
    let a = tileGrade(cell, heightLayer, fallback);
    let b = tileGrade(cell + vec2<i32>(1, 0), heightLayer, fallback);
    let c = tileGrade(cell + vec2<i32>(0, 1), heightLayer, fallback);
    let d = tileGrade(cell + vec2<i32>(1, 1), heightLayer, fallback);
    return mix(mix(a, b, f.x), mix(c, d, f.x), f.y);
}

fn runoffRivulets(point: vec2<f32>, grade: vec2<f32>, spacing: f32, feed: f32, time: f32) -> f32 {
    let slope = length(grade);
    if (slope <= 0.08 || feed <= 0.005) { return 0.0; }
    let downhill = grade / slope;
    let crosshill = vec2<f32>(-downhill.y, downhill.x);
    let p = point / spacing;
    // Look around the stream midpoint. The reach, bend and jitter fit within the four cells.
    let base = floor(p - downhill * 0.39 - 0.5);
    var flow = 0.0;
    for (var z = 0; z < 2; z++) {
        for (var x = 0; x < 2; x++) {
            let cell = base + vec2<f32>(f32(x), f32(z));
            let seed = hash(cell + 13.22);
            let sourceFlow = smoothstep(0.55, 0.73, seed + feed * 0.22);
            if (sourceFlow <= 0.0) { continue; }
            let source = cell + 0.41 + 0.18 * vec2<f32>(hash(cell + 34.9), hash(cell - 5.23));
            let delta = p - source;
            let lengthwise = dot(delta, downhill);
            let along = lengthwise / mix(0.44, 0.78, hash(cell + 7.19));
            if (along <= 0.0 || along >= 1.0) { continue; }
            let envelope = smoothstep(0.0, 0.29, along) * (1.0 - smoothstep(0.66, 1.0, along));
            let bend = sin(along * 4.2 + seed * 6.283) * (0.035 + 0.048 * envelope);
            let width = mix(0.015, 0.033, hash(cell - 19.4)) * (0.42 + envelope * 0.58);
            let lateral = abs(dot(delta, crosshill) - bend);
            if (lateral >= width) { continue; }
            let ribbon = 1.0 - smoothstep(width * 0.28, width, lateral);
            let speed = mix(1.5, 3.8, min(slope, 1.0));
            let current = noise(vec2<f32>(lengthwise * spacing * 3.7 - time * speed, seed * 91.0));
            flow = max(flow, sourceFlow * envelope * ribbon * (0.64 + current * 0.36));
        }
    }
    return flow * smoothstep(0.08, 0.37, slope) * feed;
}

fn rainPuddle(point: vec2<f32>, damp: f32, gloss: f32, grade: f32) -> f32 {
    let filling = smoothstep(0.14, 0.68, damp);
    let level = 1.0 - smoothstep(0.04, 0.17, grade);
    if (filling <= 0.0 || level <= 0.0) { return 0.0; }
    let p = point / 3.6;
    let cell = floor(p);
    let seed = hash(cell + 43.13);
    let threshold = mix(0.88, 0.62, gloss);
    let catchment = smoothstep(threshold - 0.035, threshold + 0.035, seed);
    if (catchment <= 0.0) { return 0.0; }
    let center = 0.32 + 0.36 * vec2<f32>(hash(cell - 9.8), hash(cell + 14.9));
    let delta = fract(p) - center;
    let axis = vec2<f32>(cos(seed * 47.0), sin(seed * 47.0));
    let ellipse = vec2<f32>(dot(delta, axis), dot(delta, vec2<f32>(-axis.y, axis.x))) * vec2<f32>(0.91, 1.36);
    let radius = mix(0.036, 0.18, filling) * mix(0.72, 1.0, hash(cell - 26.5));
    let contour = length(ellipse) + (noise(point * 5.7) - 0.5) * 0.037;
    let silhouette = 1.0 - smoothstep(radius * 0.72, radius, contour);
    return silhouette * level * filling * catchment * mix(0.52, 1.0, gloss);
}

// Smooth value noise and its gradient give the settled snow rounded relief.
fn snowDrift(point: vec2<f32>) -> vec3<f32> {
    let cell = floor(point);
    let f = fract(point);
    let blend = f * f * (3.0 - 2.0 * f);
    let a = hash(cell);
    let b = hash(cell + vec2<f32>(1.0, 0.0));
    let c = hash(cell + vec2<f32>(0.0, 1.0));
    let d = hash(cell + 1.0);
    let height = mix(mix(a, b, blend.x), mix(c, d, blend.x), blend.y);
    let gradient = vec2<f32>(mix(b - a, d - c, blend.y), mix(c - a, d - b, blend.x)) * 6.0 * f * (1.0 - f);
    return vec3<f32>(height, gradient);
}

fn climateExposure(world: vec2<f32>) -> vec2<f32> {
    if (weather.deposits.z == ${WeatherClimateMode.Unrestricted}.0) { return vec2<f32>(1.0); }
    let grid = world - weather.ground.xy + ${WEATHER_CLIMATE_RADIUS - WEATHER_GROUND_SIZE / 2 + 0.5};
    let distance = textureSampleLevel(climateMap, coverageSampler, grid / ${WEATHER_CLIMATE_SIZE}.0, 0.0).rg;
    if ((distance.x == 0.0 || distance.x == 1.0) && (distance.y == 0.0 || distance.y == 1.0)) { return distance; }
    let patches = 0.78 * noise(world * 0.135) + 0.22 * noise(world * 0.43);
    return smoothstep(vec2<f32>(mix(0.015, 0.46, patches)), vec2<f32>(mix(0.46, 0.98, patches)), distance);
}

fn distantSnow(original: vec3<f32>, world: vec3<f32>, eyePoint: vec3<f32>, pixel: vec2<f32>, blend: f32, inAtlas: bool) -> vec3<f32> {
    let settled = weather.scenery.x * weather.ground.w;
    if (settled < 0.035 || blend <= 0.0) { return original; }
    var weight = blend;
    if (!inAtlas && weather.deposits.z != ${WeatherClimateMode.Unrestricted}.0) {
        if (weather.deposits.z == ${WeatherClimateMode.Instance}.0) { return original; }
        let offsetFromCenter = abs(world.xz - weather.ground.xy - ${WEATHER_GROUND_SIZE / 2}.0);
        let edge = ${WEATHER_CLIMATE_RADIUS}.0 - max(offsetFromCenter.x, offsetFromCenter.y);
        weight *= smoothstep(0.0, 16.0, edge);
        if (weight <= 0.0) { return original; }
    }
    weight *= climateExposure(world.xz).x;
    if (weight <= 0.0) { return original; }
    let upward = -sceneNormal(pixel, eyePoint).y;
    if (upward < 0.48) { return original; }
    let waterColor = smoothstep(0.055, 0.23, original.b - max(original.r, original.g * 0.82));
    let drift = noise(world.xz * 0.052);
    let cover = smoothstep(0.04, 0.64, settled * mix(0.77, 1.15, drift));
    let rawLuma = max(dot(original, vec3<f32>(0.22, 0.70, 0.08)), 0.0);
    let textureLuma = select(rawLuma, pow(rawLuma, 0.455), weather.output.x > 0.5);
    let tint = 0.77 + 0.19 * sqrt(clamp(textureLuma, 0.0, 1.0));
    let snow = mix(vec3<f32>(0.83, 0.88, 0.94), vec3<f32>(0.70, 0.79, 0.92), weather.atmosphere.y) * tint;
    return mix(original, displayColor(snow), cover * smoothstep(0.48, 0.86, upward) * (1.0 - waterColor) * weight * 0.86);
}

// Renormalize the bilinear weights where sheltered or water tiles leave holes in the deposit atlas.
fn supportedSnow(uv: vec2<f32>) -> f32 {
    let size = vec2<i32>(textureDimensions(coverageMap));
    let pos = uv * vec2<f32>(size) - 0.5;
    let base = vec2<i32>(floor(pos));
    let f = fract(pos);
    var snow = 0.0;
    var total = 0.0;
    for (var z = 0; z < 2; z++) {
        for (var x = 0; x < 2; x++) {
            let tap = vec2<i32>(x, z);
            let sampleCover = textureLoad(coverageMap, clamp(base + tap, vec2<i32>(0), size - 1), 0);
            let w = mix(1.0 - f, f, vec2<f32>(tap));
            let weight = select(0.0, w.x * w.y, sampleCover.a > 0.0);
            snow += sampleCover.g * weight;
            total += weight;
        }
    }
    return snow / max(total, 0.0001);
}

// A positive mask is the actual sheltered part of a floor, in quarter-tile cells.
fn shelterBit(f: vec2<f32>) -> u32 {
    let size = ${WEATHER_SHELTER_RESOLUTION};
    let cell = clamp(vec2<i32>(floor(f * f32(size))), vec2<i32>(0), vec2<i32>(size - 1));
    return 1u << u32(cell.y * size + cell.x);
}

fn nearestShelter(mask: u32, f: vec2<f32>) -> vec2<f32> {
    if (mask == ${WEATHER_FULL_SHELTER}u) { return clamp(f, vec2<f32>(0.0), vec2<f32>(1.0)); }
    var nearest = vec2<f32>(8.0);
    var best = 16.0;
    let span = 1.0 / ${WEATHER_SHELTER_RESOLUTION}.0;
    for (var z = 0; z < ${WEATHER_SHELTER_RESOLUTION}; z++) {
        for (var x = 0; x < ${WEATHER_SHELTER_RESOLUTION}; x++) {
            if ((mask & (1u << u32(z * ${WEATHER_SHELTER_RESOLUTION} + x))) == 0u) { continue; }
            let cellStart = vec2<f32>(f32(x), f32(z)) * span;
            let hit = clamp(f, cellStart, cellStart + span);
            let delta = hit - f;
            let distanceSquared = dot(delta, delta);
            if (distanceSquared < best) { best = distanceSquared; nearest = hit; }
        }
    }
    return nearest;
}

// Return hard shelter and a separate clumped fade on the exterior side of a real opening.
fn roofEdgeExposure(tile: vec2<i32>, f: vec2<f32>, floorHeight: vec4<f32>, floorPlane: i32, world: vec2<f32>,
    surfaceFlags: u32, taper: bool) -> vec2<f32> {
    let side = select(vec2<i32>(-1), vec2<i32>(1), f >= vec2<f32>(0.5));
    var exposure = 1.0;
    var width = 0.0;
    for (var axis = 0; axis <= 3; axis++) {
        if (!taper && axis > 0) { break; }
        let step = side * vec2<i32>(axis & 1, (axis >> 1u) & 1);
        let other = tile + step;
        if (any(other < vec2<i32>(0)) || any(other >= vec2<i32>(${WEATHER_GROUND_SIZE}))) { continue; }
        let point = f - vec2<f32>(step);
        if (distance(clamp(point, vec2<f32>(0.0), vec2<f32>(1.0)), point) >= 0.45) { continue; }
        var flags = surfaceFlags;
        if (axis != 0) { flags = u32(textureLoad(groundMap, other + vec2<i32>(0, ${WEATHER_DEPOSITION_LAYER}), 0).z); }
        let layers = flags >> 2u;
        if (layers == 0u) { continue; }
        let roofs = textureLoad(groundMap, other + vec2<i32>(0, ${WEATHER_SHELTER_MASK_LAYER}), 0);
        for (var plane = 0; plane < ${WEATHER_GROUND_PLANES}; plane++) {
            if ((layers & (1u << u32(plane))) == 0u) { continue; }
            let mask = u32(roofs[plane]);
            if (axis == 0 && plane == floorPlane && (mask & shelterBit(f)) != 0u) { return vec2<f32>(0.0); }
            if (!taper) { continue; }
            let hit = nearestShelter(mask, point);
            let gap = distance(hit, point);
            if (gap >= 0.45) { continue; }
            let edge = clamp(hit + vec2<f32>(step), vec2<f32>(0.0), vec2<f32>(1.0));
            let edgeY = mix(mix(floorHeight.x, floorHeight.y, edge.x), mix(floorHeight.z, floorHeight.w, edge.x), edge.y);
            let height = textureLoad(groundMap, other + vec2<i32>(0, plane * ${WEATHER_GROUND_SIZE}), 0);
            let matchHeight = terrainAgreement(height, hit, edgeY);
            if (matchHeight <= 0.0) { continue; }

            // A covered room cannot shelter the ground through its exterior wall.
            let wall = u32(textureLoad(groundMap, tile + vec2<i32>(0, ${WEATHER_WALL_MASK_LAYER}), 0)[plane]);
            var otherWall = wall;
            if (axis != 0) { otherWall = u32(textureLoad(groundMap, other + vec2<i32>(0, ${WEATHER_WALL_MASK_LAYER}), 0)[plane]); }
            let middle = (hit + point) * 0.5;
            let crossesWall = ((wall & (shelterBit(f) | shelterBit(middle + vec2<f32>(step)))) != 0u)
                || ((otherWall & (shelterBit(hit) | shelterBit(middle))) != 0u);
            if (crossesWall) { continue; }
            if (width == 0.0) {
                let clump = mix(noise(world * 1.13 + 17.0), noise(world * 3.41 - 13.0), 0.38);
                width = mix(0.11, 0.45, smoothstep(0.18, 0.83, clump));
            }
            exposure = min(exposure, mix(1.0, smoothstep(0.015, width, gap), matchHeight));
        }
    }
    return vec2<f32>(1.0, exposure);
}

fn groundColor(source: vec3<f32>, world: vec3<f32>, ray: vec3<f32>, eyeDistance: f32,
               pixel: vec2<f32>, eyePoint: vec3<f32>, strikeShadow: f32) -> vec3<f32> {
    var original = source;
    let grid = world.xz - weather.ground.xy;
    let bounds = vec2<f32>(${WEATHER_GROUND_SIZE}.0);
    let edge = min(grid, bounds - grid);
    let atlasEdge = min(edge.x, edge.y);
    if (atlasEdge <= 0.0) { return distantSnow(original, world, eyePoint, pixel, 1.0, false); }
    let tileCoord = vec2<i32>(grid);
    let deposition = textureLoad(groundMap, tileCoord + vec2<i32>(0, ${WEATHER_DEPOSITION_LAYER}), 0);
    let surfaceFlags = u32(deposition.z);
    let snowAllowed = (surfaceFlags & 1u) != 0u;
    let uv = grid / bounds;
    let cover = textureSampleLevel(coverageMap, coverageSampler, uv, 0.0);
    let f = fract(grid);
    let floorFlags = u32(deposition.w);
    let exposedPlanes = floorFlags & ((1u << ${WEATHER_GROUND_PLANES}u) - 1u);
    let available = exposedPlanes | (surfaceFlags >> 2u);
    var floorPlane = 0;
    var tile = vec4<f32>(${WEATHER_INVALID_GROUND_HEIGHT}.0);
    var local = 0.0;
    for (var plane = 0; plane < ${WEATHER_GROUND_PLANES} && local < 0.99; plane++) {
        if ((available & (1u << u32(plane))) == 0u) { continue; }
        let candidate = textureLoad(groundMap, tileCoord + vec2<i32>(0, plane * ${WEATHER_GROUND_SIZE}), 0);
        let agreement = terrainAgreement(candidate, f, world.y);
        if (agreement <= local) { continue; }
        tile = candidate;
        local = agreement;
        floorPlane = plane;
    }
    if ((exposedPlanes & (1u << u32(floorPlane))) == 0u) { local = 0.0; }
    let heightLayer = floorPlane * ${WEATHER_GROUND_SIZE};
    let scenery = sceneryCoverage(grid, world.y);
    let water = smoothstep(0.18, 0.85, scenery.y);
    let rippleAmount = water * weather.atmosphere.w * (1.0 - smoothstep(7.0, 18.0, eyeDistance));
    if (rippleAmount > 0.001) {
        let reflection = displayColor(skyHorizon(weather.atmosphere.y, weather.atmosphere.z));
        let wave = waterRipples(world.xz, weather.wind.w) * rippleAmount * 0.085;
        original = max(original + reflection * wave, vec3<f32>(0.0));
    }
    let sand = select(0.0, max(0.0, (cover.a * 255.0 - ${WEATHER_LAND_COVERAGE}.0) / ${255 - WEATHER_LAND_COVERAGE}.0),
        (surfaceFlags & 2u) != 0u);
    var roofExposure = 1.0;
    if (local > 0.0001) {
        let taper = (snowAllowed && weather.ground.w > 0.0 && (cover.g > 0.0 || atlasEdge < 6.0)) || sand > 0.0;
        let shelter = roofEdgeExposure(tileCoord, f, tile, floorPlane, world.xz, surfaceFlags, taper);
        local *= shelter.x;
        roofExposure = shelter.y;
    }
    let glaze = select(0.0, weather.deposits.y, snowAllowed);
    if (local * max(max(cover.r, cover.g), max(sand, glaze)) < 0.002 && scenery.x < 0.002) { return original; }
    let surfaceNormal = sceneNormal(pixel, eyePoint);
    let facing = clamp(-surfaceNormal.y, 0.0, 1.0);
    let domain = smoothstep(0.0, 6.0, atlasEdge);
    if (local > 0.0001 && atlasEdge < 6.0 && water < 0.01 && snowAllowed) {
        original = distantSnow(original, world, eyePoint, pixel, (1.0 - domain) * roofExposure, true);
    }
    let shore = 1.0 - smoothstep(0.14, 0.72, scenery.y);
    let terrain = local * smoothstep(0.06, 0.42, facing) * domain * shore;
    let exposedTop = scenery.x * smoothstep(0.42, 0.86, facing) * domain * (1.0 - terrain) * shore;
    let low = snowDrift(world.xz * 0.51);
    let along = vec2<f32>(0.82, 0.57);
    let across = vec2<f32>(-along.y, along.x);
    let drift = snowDrift(vec2<f32>(dot(world.xz, along), dot(world.xz, across)) * 0.93 + low.x * 0.82);
    let driftGradient = low.yz * 0.37 + (along * drift.y + across * drift.z) * 0.34;
    let deposits = mix(low.x, drift.x, 0.39);
    let grit = noise(world.xz * 11.0);
    // Feather the deposit field in world space. Geometry and liquid masks keep their exact coordinates.
    let feather = vec2<f32>(0.26, 0.19) / bounds.x;
    let diagonal = vec2<f32>(-feather.y, feather.x);
    let center = uv + driftGradient * (0.07 / bounds.x);
    let surrounding = (textureSampleLevel(coverageMap, coverageSampler, center + feather, 0.0)
        + textureSampleLevel(coverageMap, coverageSampler, center - feather, 0.0)
        + textureSampleLevel(coverageMap, coverageSampler, center + diagonal, 0.0)
        + textureSampleLevel(coverageMap, coverageSampler, center - diagonal, 0.0)) * 0.25;
    let damp = mix(cover.r, min(cover.r, surrounding.r), 0.72);
    let land = min(cover.a, surrounding.a) * 255.0;
    let landEdge = smoothstep(0.50, 0.91, land / ${WEATHER_LAND_COVERAGE}.0);
    var deposit = mix(cover.g, min(cover.g, surrounding.g), 0.72);
    if (terrain > 0.0 && land < ${WEATHER_LAND_COVERAGE - 0.5}) { deposit = supportedSnow(uv); }
    let packedSnow = select(0.0, deposit * weather.ground.w * ${WEATHER_MAX_SNOW_DEPTH}.0, snowAllowed);
    let trackRelief = smoothstep(0.09, 0.34, packedSnow);
    var path = vec2<f32>(0.0);
    if (trackRelief > 0.0 && terrain > 0.01 && u32(floorPlane) == (floorFlags >> ${WEATHER_GROUND_PLANES}u)) {
        path = textureSampleLevel(trackMap, coverageSampler, uv, 0.0).rg * (${WEATHER_MAX_SNOW_DEPTH}.0 * trackRelief);
    }
    let snowDepth = max(0.0, packedSnow - path.x + path.y);
    let snowOpacity = mix(0.78, 1.0, smoothstep(0.22, 1.75, snowDepth));
    let snowWeight = smoothstep(0.030, 0.59, snowDepth * (0.76 + deposits * 0.51)) * snowOpacity * roofExposure;
    let topSnow = smoothstep(0.035, 0.68, deposition.x * (0.86 + deposits * 0.30)) * weather.ground.w;
    let slope = facing + (drift.x - 0.5) * 0.16;
    let snowOnScenery = pow(scenery.x, 0.76) * smoothstep(0.28, 0.68, slope) * domain * (1.0 - terrain) * shore;
    var climate = vec2<f32>(1.0);
    if ((snowAllowed && (weather.ground.w > 0.0 || glaze > 0.001)) || sand > 0.0 || deposition.y > 0.0) {
        climate = climateExposure(world.xz);
    }
    let snow = min(1.0, terrain * snowWeight + snowOnScenery * topSnow) * climate.x;
    var ice = 0.0;
    if (glaze > 0.001) {
        let groundIce = terrain * landEdge * (0.24 + cover.b * 0.23 + damp * 0.43);
        let topIce = exposedTop * (0.58 + weather.scenery.y * 0.39);
        ice = glaze * (groundIce + topIce) * (1.0 - snow) * climate.x;
    }
    let wetMask = weather.output.y * (1.0 - snow) * (1.0 - ice * 0.88);
    let groundWet = terrain * damp * wetMask;
    let topWet = exposedTop * weather.scenery.y * wetMask;
    let wet = groundWet + topWet;
    var color = original;
    if (wet > 0.001) {
        let topMix = topWet / wet;
        let gloss = mix(cover.b, 0.64, topMix);
        var groundGrade = vec2<f32>(0.0);
        if (groundWet > 0.001) { groundGrade = terrainGrade(grid, tile, heightLayer); }
        let topGrade = scenery.zw / max(scenery.x, 0.0001);
        // A thin wet film scatters light across the texture. Keep the sky sheen broad on slopes.
        let grade = mix(groundGrade * 0.18, topGrade * 0.42, topMix);
        let normal = normalize(vec3<f32>(grade.x, -1.0, grade.y));
        let view = -ray;
        let halfLight = normalize(view + mix(weather.sun.xyz, weather.moon.xyz, weather.atmosphere.y));
        let core = pow(max(dot(normal, halfLight), 0.0), 12.0);
        let bolt = pow(max(dot(normal, normalize(view + weather.strike.xyz)), 0.0), mix(12.0, 48.0, gloss))
            * weather.output.z * strikeShadow;
        let grazing = 0.055 + pow(1.0 - clamp(-view.y, 0.0, 1.0), 4.0) * 0.42;
        let sky = skyHorizon(weather.atmosphere.y, weather.atmosphere.z);
        let skyReflection = displayColor(sky * (0.58 + 0.42 * max(0.0, -reflect(ray, normal).y)));
        color *= 1.0 - wet * mix(0.23, 0.35, gloss);
        color += skyReflection * wet * (0.018 + gloss * (0.035 + grazing * 0.19));
        color += displayColor(vec3<f32>(0.92, 0.92, 0.91)) * wet * gloss * (core * 0.028 + bolt * 0.56);

        let nearWater = 1.0 - smoothstep(9.0, 21.0, eyeDistance);
        if (groundWet > 0.012 && nearWater > 0.0) {
            let pool = rainPuddle(world.xz, damp, cover.b, length(groundGrade))
                * terrain * wetMask * landEdge * nearWater;
            if (pool > 0.001) {
                let ripples = waterRipples(world.xz * 1.65 + 8.17, weather.wind.w) * weather.atmosphere.w;
                color = color * (1.0 - pool * 0.18)
                    + displayColor(sky) * pool * (0.14 + grazing * 0.33 + ripples * 0.08);
            }
        }

        let nearRunoff = 1.0 - smoothstep(12.0, 27.0, eyeDistance);
        if (nearRunoff > 0.0) {
            var stream = 0.0;
            if (groundWet > 0.01 && weather.airRange.z > 0.005) {
                stream += groundWet * runoffRivulets(world.xz, groundGrade, 5.2, weather.airRange.z, weather.wind.w)
                    * (0.65 + cover.b * 0.35);
            }
            if (topWet > 0.01 && weather.atmosphere.w > 0.005) {
                let feed = smoothstep(0.005, 0.14, weather.atmosphere.w) * sqrt(weather.atmosphere.w);
                stream += topWet * runoffRivulets(world.xz, topGrade, 2.35, feed, weather.wind.w);
            }
            stream *= nearRunoff;
            color = color * (1.0 - stream * 0.13) + skyReflection * stream * (0.29 + grazing * 0.32);
        }
    }
    if (ice > 0.001) {
        // Ice holds a sharper reflection than rainwater. Its highlights stay fixed to the surface.
        let view = -ray;
        let light = mix(weather.sun.xyz, weather.moon.xyz, weather.atmosphere.y);
        let halfVector = view + light;
        let alignment = max(dot(surfaceNormal, halfVector / max(length(halfVector), 0.001)), 0.0);
        let fresnel = pow(1.0 - clamp(dot(surfaceNormal, view), 0.0, 1.0), 4.0);
        let polish = mix(0.64, 1.0, deposits);
        let glints = smoothstep(0.75, 0.94, grit) * pow(alignment, 18.0)
            * (1.0 - smoothstep(14.0, 36.0, eyeDistance));
        let sheen = (0.032 + fresnel * 0.18 + pow(alignment, 36.0) * 0.27 + glints * 0.25) * polish;
        color = color * (1.0 - ice * 0.15) + displayColor(vec3<f32>(0.70, 0.87, 1.0)) * (ice * sheen);
    }
    let sandCover = max(terrain * sand * roofExposure, exposedTop * min(deposition.y, weather.deposits.x)) * climate.y;
    if (sandCover > 0.0) {
        let sandTint = vec3<f32>(0.83, 0.65, 0.41) * (0.77 + grit * 0.21);
        color = mix(color, displayColor(sandTint), sandCover * mix(0.41, 0.71, deposits));
    }
    if (snow <= 0.0) { return color; }
    let rawLuma = max(dot(original, vec3<f32>(0.22, 0.70, 0.08)), 0.0);
    let textureLuma = select(rawLuma, pow(rawLuma, 0.455), weather.output.x > 0.5);
    let skyLight = mix(weather.sun.xz, weather.moon.xz, weather.atmosphere.y);
    let driftShade = dot(-driftGradient, skyLight * 0.045 + vec2<f32>(-0.026, 0.033)) + (deposits - 0.5) * 0.048;
    var displacedShade = 0.0;
    if (max(path.x, path.y) > 0.005) {
        let step = (skyLight * 0.18 + vec2<f32>(-0.067, 0.081)) / bounds.x;
        let bright = textureSampleLevel(trackMap, coverageSampler, uv + step, 0.0).rg;
        let shade = textureSampleLevel(trackMap, coverageSampler, uv - step, 0.0).rg;
        let rise = dot(bright - shade, vec2<f32>(-0.82, 1.0)) * (${WEATHER_MAX_SNOW_DEPTH}.0 * trackRelief);
        displacedShade = path.y * 0.12 + rise * 0.43 - path.x * (0.28 + grit * 0.10);
    }
    let snowRelief = 0.74 + pow(clamp(textureLuma, 0.0, 1.0), 0.45) * 0.23 + grit * 0.024
        + driftShade * mix(1.0, 1.65, smoothstep(0.76, 1.70, snowDepth)) + displacedShade * terrain;
    let snowTint = mix(vec3<f32>(0.83, 0.88, 0.94), vec3<f32>(0.70, 0.79, 0.92), weather.atmosphere.y);
    let snowColor = displayColor(snowTint * snowRelief);
    return mix(color, snowColor, snow * 0.95);
}

${AIR_FOG_WGSL}


// Keep refraction on the same visible surface at object silhouettes and the edge of the sky.
fn refractionTap(position: vec2<f32>, depth: f32, eyeZ: f32, original: vec3<f32>) -> vec3<f32> {
    let cell = clamp(vec2<i32>(position), vec2<i32>(weather.viewport.xy), vec2<i32>(weather.viewport.zw) - 1);
    let tapDepth = textureLoad(sceneDepth, cell, 0);
    if ((depth >= 0.9999994) != (tapDepth >= 0.9999994)) { return original; }
    var weight = 1.0;
    if (depth < 0.9999994) {
        let clipZ = tapDepth * 2.0 - 1.0;
        let h = weather.inverseProjection[2] * clipZ + weather.inverseProjection[3];
        let tolerance = max(0.24, abs(eyeZ) * 0.025);
        weight = 1.0 - smoothstep(tolerance * 0.28, tolerance, abs(h.z / h.w - eyeZ));
    }
    return mix(original, textureLoad(sceneColor, cell, 0).rgb, weight);
}

fn weatherRefraction(pixel: vec2<f32>, depth: f32, eyeZ: f32, original: vec3<f32>) -> vec4<f32> {
    let heat = weather.distortion.x;
    let hurricane = weather.distortion.y;
    if (max(heat, hurricane) < 0.004) { return vec4<f32>(original, 0.0); }

    let scale = clamp((weather.viewport.w - weather.viewport.y) / 720.0, 0.48, 1.65);
    let point = (pixel - weather.viewport.xy) / scale;
    let time = weather.wind.w;
    var offset = vec2<f32>(0.0);
    if (heat > 0.004 && depth < 0.9999994) {
        let amplitude = heat * smoothstep(3.5, 24.0, -eyeZ);
        let shimmer = sin(point.y * 0.095 + point.x * 0.019 + time * 6.2)
            + 0.57 * sin(point.y * 0.163 - point.x * 0.027 + time * 8.7);
        offset += amplitude * vec2<f32>(shimmer * 2.1, sin(point.x * 0.043 + point.y * 0.057 + time * 4.8) * 0.62);
    }

    var water = 0.0;
    if (hurricane > 0.004) {
        let downwind = normalize(vec2<f32>(weather.distortion.z * 0.92, 0.64));
        let acrossWind = vec2<f32>(downwind.y, -downwind.x);
        let travel = dot(point, downwind) - time * 220.0 - weather.distortion.w;
        let across = dot(point, acrossWind);
        let sheet = noise(vec2<f32>(across * 0.031 + time * 0.27, travel * 0.0052));
        let runs = noise(vec2<f32>(across * 0.183 - time * 0.72, travel * 0.013 + sheet * 1.8));
        water = hurricane * (smoothstep(0.44, 0.82, sheet) * 0.75 + smoothstep(0.64, 0.94, runs) * 0.25);
        offset += water * (downwind * (5.6 + 3.1 * runs) + acrossWind * ((runs - 0.5) * 6.5));
    }

    // Fade at the viewport edge before taking the two directional color taps.
    let edge = min(pixel - weather.viewport.xy, weather.viewport.zw - pixel);
    let edgeFade = smoothstep(0.0, 12.0 * scale, min(edge.x, edge.y));
    offset *= scale * edgeFade;
    if (dot(offset, offset) < 0.13) { return vec4<f32>(original, water * edgeFade); }
    let nearTap = refractionTap(pixel + offset * 0.54, depth, eyeZ, original);
    let farTap = refractionTap(pixel + offset, depth, eyeZ, original);
    let warped = mix(nearTap, farTap, 0.44 + water * 0.21);
    return vec4<f32>(mix(original, warped, 0.76 + water * 0.17), water * edgeFade);
}

@fragment
fn fs_weather(@builtin(position) pixel: vec4<f32>) -> @location(0) vec4<f32> {
    let cell = vec2<i32>(pixel.xy);
    let original = textureLoad(sceneColor, cell, 0);
    if (any(pixel.xy < weather.viewport.xy) || any(pixel.xy >= weather.viewport.zw)) { return original; }
    let depth = textureLoad(sceneDepth, cell, 0);
    let eyePoint = viewPoint(pixel.xy, depth);
    let fromCamera = (weather.cameraToWorld * vec4<f32>(eyePoint, 0.0)).xyz;
    let world = weather.cameraToWorld[3].xyz + fromCamera;
    let eyeDistance = max(length(fromCamera), 0.0001);
    let direction = fromCamera / eyeDistance;
    let sky = depth >= 0.9999994;
    let backdropAmount = select(0.0, 1.0, sky);
    let refracted = weatherRefraction(pixel.xy, depth, eyePoint.z, original.rgb);
    var color = refracted.rgb * displayColor(weather.light.rgb * weather.light.w);

    if (sky && weather.strike.w > 0.0) {
        color = skyColor(direction, color, pixel.xy, true);
    } else if (!sky) {
        let flash = weather.output.z * (1.0 - weather.airRange.w);
        var visibility = 1.0;
        var incident = 0.0;
        if (flash > 0.015) {
            let normal = sceneNormal(pixel.xy, eyePoint);
            incident = max(dot(normal, weather.strike.xyz), 0.0);
            if (incident > 0.035) { visibility = strikeVisibility(world, eyePoint); }
        }
        var surfaceColor = refracted.rgb;
        if (weather.ground.z > 0.5) {
            surfaceColor = groundColor(surfaceColor, world, direction, eyeDistance, pixel.xy, eyePoint, visibility);
        }
        color = surfaceColor * displayColor(weather.light.rgb * weather.light.w);
        if (weather.atmosphere.x > 0.23) {
            let cloudShadow = noise((world.xz - weather.wind.xy * 0.105) * 0.012);
            let shadow = smoothstep(0.38, 0.72, cloudShadow) * smoothstep(0.23, 0.78, weather.atmosphere.x);
            color *= 1.0 - shadow * (1.0 - weather.atmosphere.y) * 0.18;
        }
        color += surfaceColor * flash * vec3<f32>(0.46, 0.62, 0.92) * (0.17 + incident * visibility * 1.48);
    }

    if (weather.fog.w > 0.0001) {
        let skyDistance = max(weather.airRange.x * 0.96, mix(52.0, 134.0, smoothstep(0.024, 0.072, weather.fog.w)));
        let skyLength = skyDistance * (1.0 - smoothstep(0.015, 0.43, -direction.y));
        let travel = mix(eyeDistance, skyLength, backdropAmount);
        let haze = 1.0 - airFogTransmittance(travel, weather.fog.w, weather.airRange.x);
        let scattering = vec3<f32>(0.50, 0.63, 0.83) * weather.output.z * 0.17;
        color = mix(color, weather.fog.rgb + displayColor(scattering), haze);
    }
    color = color * (1.0 - refracted.a * 0.075)
        + displayColor(vec3<f32>(0.44, 0.56, 0.67)) * refracted.a * (0.075 + 0.11 * weather.output.z);
    return vec4<f32>(color, original.a);
}
`;
