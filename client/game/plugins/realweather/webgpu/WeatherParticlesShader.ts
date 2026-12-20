import { AMBIENT_MOTE_DRAW_VERTEX, AMBIENT_MOTE_SEED_STEPS } from "../WeatherAmbientMotes";
import {
    DISTANT_SNOW_CALM_DRIFT, DISTANT_SNOW_STORM_DRIFT, DISTANT_SNOW_WIND_DRIFT, DUST_PARTICLE_BIT, HAIL_BOUNCE_HEIGHT,
    HAIL_BOUNCE_SECONDS, HAIL_KICK_DISTANCE, HAIL_PARTICLE_BIT, HURRICANE_RAIN_BOOST, MAX_PARTICLE_WIND, SNOW_PARTICLE_BIT,
} from "../WeatherParticleField";
import { DUST_TRAIL_SHAPE, WIND_TRAIL_SHAPE } from "../WeatherWindTrails";

const RAIN_DRIFT = 1.63;
const SPLASH_RADIUS = 0.34;
const MAX_RAIN_CYCLE_RATE = 1.24;
const MAX_RAIN_EXPOSURE = 0.082;
const MAX_RAIN_HALF_WIDTH = 0.016;
const MAX_RAIN_SWEEP = RAIN_DRIFT * (0.25 + MAX_PARTICLE_WIND * 0.9);
const MAX_SNOW_DRIFT = 4.3;
const MAX_SNOW_FLUTTER = 0.6;
const MAX_HAIL_DRIFT = 1.55;
const AMBIENT_KIND = AMBIENT_MOTE_DRAW_VERTEX / 6;
export const PRECIPITATION_FOOTPRINT_RADIUS = Math.max(
    MAX_SNOW_DRIFT / 2 + MAX_SNOW_FLUTTER,
    MAX_RAIN_SWEEP + Math.max(SPLASH_RADIUS, MAX_RAIN_SWEEP * MAX_RAIN_CYCLE_RATE * MAX_RAIN_EXPOSURE / 2) + MAX_RAIN_HALF_WIDTH,
    Math.max(MAX_HAIL_DRIFT, HAIL_KICK_DISTANCE),
);

export const WEATHER_PARTICLES_WGSL = /* wgsl */ `
struct WeatherUniform {
    viewProjection: mat4x4<f32>,
    right: vec4<f32>, // camera right XYZ
    state: vec4<f32>, // time, rain, snow, flash
    light: vec4<f32>, // scene lighting RGB, linear target flag
    wind: vec4<f32>, // travel direction X/Z, normalized strength, shared gust
    viewport: vec4<f32>, // half width and height in pixels, focal length in pixels, resolution scale
    eye: vec4<f32>,
    precipitation: vec4<f32>, // blizzard weight, dust weight, player X and Z
    field: vec4<f32>, // active render distance, rain emitter density, snow time, weighted blizzard time
    hail: f32,
    hurricane: f32,
    region: vec4<f32>, // tile origin X and Z, square grid span, precipitation bits that need clipping
};
@group(0) @binding(0) var<uniform> weather: WeatherUniform;
@group(0) @binding(1) var<storage, read> regionalTiles: array<u32>;
struct Out {
    @builtin(position) pos: vec4<f32>,
    @location(0) @interpolate(linear) uv: vec2<f32>,
    @location(1) @interpolate(flat) kind: u32,
    @location(2) @interpolate(flat) alpha: f32,
    @location(3) @interpolate(flat) glint: f32,
    @location(4) @interpolate(flat) rainHalfWidth: f32,
    @location(5) @interpolate(flat) splashAge: f32,
    @location(6) @interpolate(flat) seed: f32,
};

fn weatherClip(clip: vec4<f32>) -> vec4<f32> {
    return vec4<f32>(clip.xy, (clip.z + clip.w) * 0.5, clip.w);
}

fn snowCluster(seed: f32) -> f32 {
    return smoothstep(0.18, 0.40, seed) * (1.0 - smoothstep(0.44, 0.65, seed));
}

fn regionAllowsParticle(position: vec2<f32>, kind: u32) -> bool {
    if ((u32(weather.region.w) & kind) == 0u) { return true; }
    let tile = vec2<i32>(floor(position) - weather.region.xy);
    let span = i32(weather.region.z);
    if (any(tile < vec2<i32>(0)) || any(tile >= vec2<i32>(span))) { return false; }
    return (regionalTiles[u32(tile.y * span + tile.x)] & kind) != 0u;
}

@vertex fn vs_weather(
    @location(0) emitter: vec4<f32>,
    @builtin(vertex_index) vertex: u32,
) -> Out {
    let corners = array<vec2<f32>, 6>(
        vec2<f32>(-1.0, -1.0), vec2<f32>(1.0, -1.0), vec2<f32>(1.0, 1.0),
        vec2<f32>(-1.0, -1.0), vec2<f32>(1.0, 1.0), vec2<f32>(-1.0, 1.0),
    );
    let corner = corners[vertex % 6u];
    if (vertex >= ${AMBIENT_MOTE_DRAW_VERTEX}u) {
        let kind = vertex / 6u;
        let seed = floor(emitter.w) / ${AMBIENT_MOTE_SEED_STEPS}.0;
        let clip = weather.viewProjection * vec4<f32>(emitter.xyz, 1.0);
        if (clip.w <= 0.1) {
            return Out(vec4<f32>(0.0, 0.0, 2.0, 1.0), corner, kind, 0.0, 0.0, 0.0, 0.0, seed);
        }
        var size = clamp(48.0 / clip.w, 2.1, 5.8);
        if (kind == ${AMBIENT_KIND}u) { size = clamp(29.0 / clip.w, 0.95, 2.7); }
        if (kind == ${AMBIENT_KIND + 1}u) { size = clamp(21.0 / clip.w, 0.80, 2.2); }
        let offset = corner * size * mix(0.70, 1.22, seed) * weather.viewport.w * clip.w / weather.viewport.xy;
        let alpha = fract(emitter.w) * smoothstep(0.48, 2.3, clip.w);
        return Out(weatherClip(clip + vec4<f32>(offset, 0.0, 0.0)), corner, kind, alpha, 0.0, 0.0, 0.0, seed);
    }
    let kind = (vertex / 6u) % 6u; // rain, splash, snow, dust, distant snow, hail
    let hurricaneLayer = vertex >= 36u;
    let root = vec4<f32>(emitter.xyz, select(emitter.w, fract(emitter.w * 2.4142 + 0.38197), hurricaneLayer));
    let strength = clamp(weather.wind.z, 0.0, ${MAX_PARTICLE_WIND});
    let storm = weather.precipitation.x;
    let glint = smoothstep(0.35, 0.97, fract(root.w * 61.29));
    var out = Out(vec4<f32>(0.0, 0.0, 2.0, 1.0), corner, kind, 0.0, glint, 0.0, 0.0, root.w);

    if (kind == 5u) {
        let hail = weather.hail;
        let population = smoothstep(-0.025, 0.035, hail * 0.38 - fract(root.w * 127.19));
        if (population <= 0.0 || !regionAllowsParticle(root.xz, ${HAIL_PARTICLE_BIT}u)) { return out; }
        let rate = mix(1.65, 2.22, fract(root.w * 37.13));
        let elapsed = fract(weather.state.x * rate + root.w) / rate;
        let fallSeconds = 1.0 / rate - ${HAIL_BOUNCE_SECONDS};
        let fall = min(1.0, elapsed / fallSeconds);
        let bounce = clamp((elapsed - fallSeconds) / ${HAIL_BOUNCE_SECONDS}, 0.0, 1.0);
        let height = mix(7.2, 10.0, fract(root.w * 73.39));
        let angle = root.w * 6.283185;
        let kick = vec2<f32>(cos(angle), sin(angle));
        let drift = weather.wind.xy * mix(0.34, ${MAX_HAIL_DRIFT}, strength / ${MAX_PARTICLE_WIND});
        let travel = drift * (fall - 1.0) + kick * (${HAIL_KICK_DISTANCE} * bounce);
        let rise = 4.0 * ${HAIL_BOUNCE_HEIGHT} * (0.75 + root.w * 0.5) * bounce * (1.0 - bounce);
        let center = root.xyz + vec3<f32>(travel.x, -height * (1.0 - fall) - rise, travel.y);
        if (!regionAllowsParticle(center.xz, ${HAIL_PARTICLE_BIT}u)) { return out; }
        let clip = weather.viewProjection * vec4<f32>(center, 1.0);
        if (clip.w <= 0.1) { return out; }
        let size = clamp(39.0 / clip.w, 1.25, 3.6) * mix(0.76, 1.18, fract(root.w * 23.79)) * weather.viewport.w;
        let offset = (kick * corner.x + vec2<f32>(-kick.y, kick.x) * corner.y) * size;
        let localFade = 1.0 - smoothstep(12.0, 19.0, length(center.xz - weather.precipitation.zw));
        out.pos = weatherClip(clip + vec4<f32>(offset * clip.w / weather.viewport.xy, 0.0, 0.0));
        out.alpha = population * smoothstep(0.0, 0.14, hail) * (0.68 + root.w * 0.22) * localFade *
            smoothstep(0.0, 0.08, fall) * pow(1.0 - bounce, 0.65) * smoothstep(0.9, 2.8, clip.w);
        return out;
    }

    if (kind == 4u) {
        let distance = length(root.xz - weather.precipitation.zw);
        let edge = min(smoothstep(13.0, 22.0, distance), 1.0 - smoothstep(weather.field.x - 8.0, weather.field.x, distance));
        let t = fract(weather.field.z * (0.22 + root.w * 0.08) + weather.field.w * 0.19 + root.w);
        let drift = weather.wind.xy * (t - 0.5) *
            (${DISTANT_SNOW_CALM_DRIFT} + strength * (${DISTANT_SNOW_WIND_DRIFT} + storm * ${DISTANT_SNOW_STORM_DRIFT}));
        let center = root.xyz + vec3<f32>(drift.x, -(1.0 - t) * min(44.0, 7.0 + distance * 0.08), drift.y);
        let clip = weather.viewProjection * vec4<f32>(center, 1.0);
        if (edge <= 0.0 || clip.w <= 0.1) { return out; }
        let size = clamp(26.0 / clip.w, 0.82, 1.9) * mix(0.75, 1.22, root.w) * weather.viewport.w;
        out.pos = weatherClip(clip + vec4<f32>(corner * size * clip.w / weather.viewport.xy, 0.0, 0.0));
        out.alpha = weather.state.z * (0.40 + storm * 0.40) * edge *
            smoothstep(0.0, 0.12, t) * (1.0 - smoothstep(0.88, 1.0, t));
        return out;
    }
    if (kind == 3u) {
        let dust = weather.precipitation.y;
        let population = smoothstep(-0.06, 0.12, dust * 0.73 - fract(root.w * 37.47));
        if (population <= 0.0 || !regionAllowsParticle(root.xz, ${DUST_PARTICLE_BIT}u)) { return out; }
        let t = fract(weather.state.x * mix(1.1, 2.2, fract(root.w * 16.31)) + root.w);
        let blow = weather.wind.xy * (1.6 + strength * 0.62);
        let travel = blow * (t - 0.5);
        let height = mix(0.45, 4.1, pow(fract(root.w * 83.67), 1.85));
        let center = root.xyz + vec3<f32>(travel.x, -height - 0.18 * sin(t * 6.28 + root.w * 16.3), travel.y);
        if (!regionAllowsParticle(center.xz, ${DUST_PARTICLE_BIT}u)) { return out; }
        let clip = weather.viewProjection * vec4<f32>(center, 1.0);
        if (clip.w <= 0.1) { return out; }
        let projected = weather.viewProjection * vec4<f32>(blow.x, 0.0, blow.y, 0.0);
        let pixels = (projected.xy - clip.xy / clip.w * projected.w) * weather.viewport.xy;
        let axis = pixels / max(0.001, length(pixels));
        let size = clamp(27.0 / clip.w, 0.85, 3.1) * weather.viewport.w;
        let offset = (vec2<f32>(-axis.y, axis.x) * corner.x + axis * corner.y * (2.9 + glint)) * size;
        out.pos = weatherClip(clip + vec4<f32>(offset * clip.w / weather.viewport.xy, 0.0, 0.0));
        out.alpha = population * dust * (0.30 + glint * 0.42) *
            smoothstep(0.0, 0.16, t) * (1.0 - smoothstep(0.77, 1.0, t)) *
            smoothstep(1.6, 4.0, clip.w) * (1.0 - smoothstep(19.0, 32.0, clip.w));
        return out;
    }
    if (kind == 2u) {
        let population = smoothstep(-0.06, 0.12, weather.state.z * mix(0.55, 1.0, storm) - fract(root.w * 113.97));
        if (population <= 0.0 || !regionAllowsParticle(root.xz, ${SNOW_PARTICLE_BIT}u)) { return out; }
        let progress = weather.field.z * 0.14 + weather.field.w * 0.15;
        let t = fract(progress * mix(0.59, 1.42, fract(root.w * 41.71)) + root.w);
        let side = vec2<f32>(weather.wind.y, -weather.wind.x);
        let phase = t * (11.0 + root.w * 18.0) + root.w * 55.0;
        let flutter = side * sin(phase) * mix(0.30, ${MAX_SNOW_FLUTTER}, storm);
        let drift = weather.wind.xy * mix(0.60, ${MAX_SNOW_DRIFT}, storm)
            * mix(0.60, 1.0, strength / ${MAX_PARTICLE_WIND}) * mix(0.70, 1.0, root.w);
        // Center the travel around the emitter so gusts do not shift the full field downwind.
        let travel = drift * (t - 0.5) + flutter;
        let height = mix(5.8, 11.4, fract(root.w * 13.71));
        let center = root.xyz + vec3<f32>(travel.x, -height * (1.0 - t), travel.y);
        if (!regionAllowsParticle(center.xz, ${SNOW_PARTICLE_BIT}u)) { return out; }
        let clip = weather.viewProjection * vec4<f32>(center, 1.0);
        if (clip.w <= 0.10) { return out; }
        let fall = drift + side * cos(phase) * mix(1.7, 2.6, storm);
        let projected = weather.viewProjection * vec4<f32>(fall.x, height, fall.y, 0.0);
        let pixels = (projected.xy - clip.xy / clip.w * projected.w) * weather.viewport.xy;
        let pixelLength = length(pixels);
        let axis = select(vec2<f32>(0.0, 1.0), pixels / max(pixelLength, 0.001), pixelLength > 0.001);
        let cluster = snowCluster(root.w);
        let streak = storm * smoothstep(0.65, 0.95, root.w);
        let size = clamp(41.0 / clip.w, 1.2, 3.45) * weather.viewport.w * (0.72 + cluster * 0.47 + fract(root.w * 23.79) * 0.24);
        let offset = (vec2<f32>(-axis.y, axis.x) * corner.x * (1.0 - streak * 0.24) + axis * corner.y * (1.0 + streak * 1.34)) * size;
        let distance = length(center - weather.eye.xyz);
        let localFade = 1.0 - smoothstep(14.0, 20.0, length(center.xz - weather.precipitation.zw));
        out.pos = weatherClip(clip + vec4<f32>(offset * clip.w / weather.viewport.xy, 0.0, 0.0));
        out.alpha = population * weather.state.z * (0.54 + fract(root.w * 17.93) * 0.40) * localFade *
            smoothstep(0.0, 0.09, t) * (1.0 - smoothstep(0.92, 1.0, t)) *
            smoothstep(0.7, 2.7, distance) * mix(0.53, 1.0, 1.0 - smoothstep(14.0, 29.0, distance));
        return out;
    }

    let dropGust = 0.72 + 0.22 * clamp(weather.wind.w, 0.0, 1.0) + 0.06 * fract(root.w * 70.87);
    let rainDrift = weather.wind.xy * (${RAIN_DRIFT} * (0.25 + strength * 0.9) * dropGust);
    let speed = mix(0.72, ${MAX_RAIN_CYCLE_RATE}, fract(root.w * 29.17));
    let t = fract(weather.state.x * speed + root.w);
    let rain = clamp(weather.state.y, 0.0, 1.0) *
        select(1.0, smoothstep(0.0, 0.08, weather.hurricane), hurricaneLayer);
    let density = weather.field.y * select(1.0, ${HURRICANE_RAIN_BOOST} * weather.hurricane, hurricaneLayer);
    let rainPopulation = smoothstep(-0.07, 0.06, density * 0.64 - fract(root.w * 91.87));
    if (rainPopulation <= 0.0 || rain <= 0.0) { return out; }

    if (kind == 1u) {
        let age = t / (speed * 0.23);
        if (age >= 1.0) { return out; }
        let spread = mix(0.09, ${SPLASH_RADIUS}, age);
        let world = root.xyz + weather.right.xyz * (corner.x * spread)
            + vec3<f32>(0.0, -0.15 * (corner.y + 0.88), 0.0);
        let groundDistance = length(root.xyz - weather.eye.xyz);
        let splashFade = smoothstep(1.0, 3.0, groundDistance) * (1.0 - smoothstep(14.0, 24.0, groundDistance));
        out.pos = weatherClip(weather.viewProjection * vec4<f32>(world, 1.0));
        out.alpha = rainPopulation * sqrt(rain) * pow(1.0 - age, 0.65) * 0.76 * splashFade;
        out.splashAge = age;
        return out;
    }
    let height = mix(7.0, 10.0, fract(root.w * 73.39));
    let travel = rainDrift * (t - 1.0);
    let center = root.xyz + vec3<f32>(travel.x, -height * (1.0 - t), travel.y);
    let distance = length(center - weather.eye.xyz);
    let farFade = 1.0 - smoothstep(10.0, 25.0, distance);
    let nearFade = smoothstep(1.0, 3.9, distance);
    let fallFade = smoothstep(0.0, 0.06, t) * (1.0 - smoothstep(0.93, 1.0, t));
    let centerClip = weather.viewProjection * vec4<f32>(center, 1.0);
    if (centerClip.w <= 0.10 || nearFade <= 0.0) { return out; }

    // The streak spans a short exposure of the drop's fall, projected at its own depth.
    let exposureSeed = fract(root.w * 103.63);
    let exposure = mix(0.031, ${MAX_RAIN_EXPOSURE}, exposureSeed);
    let halfTravel = vec3<f32>(rainDrift.x, height, rainDrift.y) * (speed * exposure * 0.5);
    let delta = weather.viewProjection * vec4<f32>(halfTravel, 0.0);
    let pixelScale = weather.viewport.xy;
    let centerNdc = centerClip.xy / centerClip.w;
    let halfStreak = (delta.xy - centerNdc * delta.w) * (pixelScale / centerClip.w);
    let halfLength = length(halfStreak);
    let lengthLimit = mix(18.0, 52.0, exposureSeed) * weather.viewport.w;
    let safeScale = centerClip.w / max(4.0 * abs(delta.w), 0.001);
    let streakScale = min(1.0, min(safeScale, lengthLimit / max(halfLength, 0.001)));
    let clip = centerClip + delta * (streakScale * corner.y);

    // Expand across the projected fall axis. Retain the subpixel optical width for coverage.
    let perpendicular = vec2<f32>(-halfStreak.y, halfStreak.x) / max(halfLength, 0.001);
    let size = pow(fract(root.w * 47.23), 1.6);
    let worldHalfWidth = mix(0.003, ${MAX_RAIN_HALF_WIDTH}, size);
    let rainHalfWidth = min(worldHalfWidth * weather.viewport.z / centerClip.w, 0.80 * sqrt(weather.viewport.w));
    let pixelOffset = perpendicular * (corner.x * (rainHalfWidth + 0.65));
    out.pos = weatherClip(clip + vec4<f32>(pixelOffset * (clip.w / pixelScale), 0.0, 0.0));
    out.rainHalfWidth = rainHalfWidth;
    out.alpha = rainPopulation * smoothstep(0.0, 0.045, rain) * mix(0.44, 1.0, sqrt(rain))
        * smoothstep(0.25, 1.8, halfLength) * fallFade * nearFade * mix(0.54, 1.0, farFade)
        * mix(0.24, 0.50, glint);
    return out;
}

fn droplet(point: vec2<f32>) -> f32 {
    return 1.0 - smoothstep(0.16, 1.0, length(point * vec2<f32>(6.8, 4.8)));
}

@fragment fn fs_weather(in: Out) -> @location(0) vec4<f32> {
    if (in.kind >= ${AMBIENT_KIND}u) {
        let r = length(in.uv);
        var color: vec3<f32>;
        var alpha: f32;
        if (in.kind == ${AMBIENT_KIND}u) {
            let core = 1.0 - smoothstep(0.11, 0.68, r);
            let halo = (1.0 - smoothstep(0.38, 1.0, r)) * 0.23;
            let light = clamp(weather.light.rgb + 0.32, vec3<f32>(0.38), vec3<f32>(1.15));
            color = mix(vec3<f32>(0.78, 0.53, 0.10), vec3<f32>(1.0, 0.88, 0.48), core) * light;
            alpha = max(core, halo);
        } else if (in.kind == ${AMBIENT_KIND + 1}u) {
            let angle = in.seed * 6.283185;
            let uv = mat2x2<f32>(cos(angle), sin(angle), -sin(angle), cos(angle)) * in.uv;
            let facets = abs(uv.x) + abs(uv.y);
            alpha = (1.0 - smoothstep(0.32, 0.97, facets)) * (1.0 - smoothstep(0.26, 0.74, r));
            let prism = mix(vec3<f32>(0.56, 0.91, 1.0), vec3<f32>(0.97, 0.71, 1.0), fract(in.seed * 3.67));
            color = mix(prism, vec3<f32>(1.0, 0.99, 0.93), 1.0 - smoothstep(0.01, 0.47, r));
        } else {
            let core = 1.0 - smoothstep(0.035, 0.31, r);
            let halo = exp(-r * r * 4.5) * (1.0 - smoothstep(0.49, 1.0, r));
            let glow = mix(vec3<f32>(0.19, 1.0, 0.53), vec3<f32>(0.21, 0.88, 1.0), in.seed);
            color = mix(glow, vec3<f32>(0.90, 1.0, 0.87), core);
            alpha = core * 0.77 + halo * 0.23;
        }
        if (weather.light.w > 0.5) { color *= color; }
        return vec4<f32>(color, alpha * in.alpha);
    }
    var shape: f32;
    if (in.kind == 0u) {
        let width = in.rainHalfWidth;
        let across = abs(in.uv.x) * (width + 0.65);
        let coverage = clamp(min(across + 0.5, width) - max(across - 0.5, -width), 0.0, 1.0);
        // The lower end of the streak is the drop's leading edge.
        shape = coverage * smoothstep(-1.0, -0.12, in.uv.y) * (1.0 - smoothstep(0.66, 1.0, in.uv.y));
    } else if (in.kind == 1u) {
        let age = in.splashAge;
        let rise = 4.8 * age * (1.0 - age);
        let spread = 0.22 + age * 0.61;
        let left = droplet(in.uv - vec2<f32>(-spread, -0.88 + rise * 0.79));
        let middle = droplet(in.uv - vec2<f32>(-0.07, -0.88 + rise));
        let right = droplet(in.uv - vec2<f32>(spread * 0.88, -0.88 + rise * 0.54));
        let contact = droplet((in.uv - vec2<f32>(0.0, -0.87)) * vec2<f32>(0.69, 2.3)) * (1.0 - smoothstep(0.0, 0.31, age));
        shape = max(contact * 0.46, (left * 0.66 + middle + right * 0.55) * smoothstep(0.01, 0.12, age));
    } else if (in.kind == 3u) {
        shape = (1.0 - smoothstep(0.06, 1.0, abs(in.uv.x))) *
            smoothstep(-1.0, 0.58, in.uv.y) * (1.0 - smoothstep(0.61, 1.0, in.uv.y));
    } else if (in.kind == 2u) {
        let cluster = snowCluster(in.seed);
        let side = select(1.0, -1.0, in.seed < 0.41);
        let core = 1.0 - smoothstep(0.14, 0.92, length(in.uv + vec2<f32>(side * cluster * 0.15, 0.10 * cluster)));
        let lobe = 1.0 - smoothstep(0.1, 0.60, length(in.uv - vec2<f32>(side * 0.30, 0.30)));
        shape = max(core, lobe * cluster * 0.76);
    } else if (in.kind == 5u) {
        let edge = max(max(abs(in.uv.x) * 1.04, abs(in.uv.y) * 1.12),
            abs(in.uv.x) * 0.72 + abs(in.uv.y + in.uv.x * 0.17) * 0.84);
        shape = 1.0 - smoothstep(0.65, 0.99, edge);
    } else {
        shape = 1.0 - smoothstep(0.18, 1.0, length(in.uv));
    }
    let flash = weather.state.w * (0.12 + in.glint * 0.40);
    var tint = vec3<f32>(0.72, 0.83, 1.0);
    if (in.kind == 1u) { tint = vec3<f32>(0.83, 0.91, 0.98); }
    if (in.kind == 2u) { tint = mix(vec3<f32>(0.81, 0.90, 1.0), vec3<f32>(0.98, 0.99, 1.0), fract(in.seed * 19.37)); }
    if (in.kind == 4u) { tint = vec3<f32>(0.91, 0.94, 1.0); }
    if (in.kind == 3u) { tint = vec3<f32>(0.75, 0.53, 0.29); }
    if (in.kind == 5u) {
        let facet = smoothstep(-0.36, -0.05, in.uv.x + in.uv.y * 0.65);
        tint = mix(vec3<f32>(0.96, 0.99, 1.0), vec3<f32>(0.65, 0.82, 0.97), facet);
    }
    let linear = tint * weather.light.rgb * (1.0 + in.glint * 0.32) + vec3<f32>(0.59, 0.75, 1.0) * flash;
    let color = select(pow(max(linear, vec3<f32>(0.0)), vec3<f32>(1.0 / 2.2)), linear, weather.light.w > 0.5);
    return vec4<f32>(color, shape * in.alpha);
}

struct BoltOut {
    @builtin(position) pos: vec4<f32>,
    @location(0) @interpolate(linear) edge: f32,
    @location(1) @interpolate(flat) intensity: f32,
    @location(2) @interpolate(flat) style: u32,
};

// Screen-width ribbons retain a fine core and a softer halo even when the strike is distant.
@vertex fn vs_bolt(
    @location(0) start: vec4<f32>,
    @location(1) end: vec4<f32>,
    @builtin(vertex_index) vertex: u32,
) -> BoltOut {
    let corners = array<vec2<f32>, 6>(
        vec2<f32>(-1.0, -1.0), vec2<f32>(1.0, -1.0), vec2<f32>(1.0, 1.0),
        vec2<f32>(-1.0, -1.0), vec2<f32>(1.0, 1.0), vec2<f32>(-1.0, 1.0),
    );
    let c = corners[vertex];
    let a = weather.viewProjection * vec4<f32>(start.xyz, 1.0);
    let b = weather.viewProjection * vec4<f32>(end.xyz, 1.0);
    let depth = min(a.w, b.w);
    if (depth < 0.1) { return BoltOut(vec4<f32>(0.0, 0.0, 2.0, 1.0), 0.0, 0.0, 0u); }
    var endpoint = select(a, b, c.y > 0.0);
    let axisPixels = (b.xy / b.w - a.xy / a.w) * weather.viewport.xy;
    let axis = axisPixels / max(length(axisPixels), 0.01);
    let trail = end.w < ${WIND_TRAIL_SHAPE}.0;
    let dusty = end.w < ${DUST_TRAIL_SHAPE}.0;
    let style = select(0u, select(1u, 2u, dusty), trail);
    let scale = select(${WIND_TRAIL_SHAPE}.0, ${DUST_TRAIL_SHAPE}.0, dusty) - end.w;
    let width = select(end.w, scale * clamp(34.0 / depth, 1.3, 4.8), trail) * weather.viewport.w;
    let normal = vec2<f32>(-axis.y, axis.x);
    let offset = (normal * c.x * width + axis * c.y * width * 0.12) / weather.viewport.xy;
    endpoint += vec4<f32>(offset * endpoint.w, 0.0, 0.0);
    return BoltOut(weatherClip(endpoint), c.x,
        start.w * select(1.0, smoothstep(0.9, 2.8, depth), trail), style);
}

@fragment fn fs_bolt(in: BoltOut) -> @location(0) vec4<f32> {
    let edge = abs(in.edge);
    if (in.style != 0u) {
        let dust = in.style == 2u;
        let haze = 1.0 - smoothstep(0.06, 1.0, edge);
        let filament = 1.0 - smoothstep(0.06, 0.42, edge);
        let opacity = in.intensity * mix(haze, filament, select(0.50, 0.18, dust));
        let windColor = mix(vec3<f32>(0.54, 0.73, 0.81), vec3<f32>(0.91, 0.97, 1.0), filament);
        let dustColor = mix(vec3<f32>(0.71, 0.44, 0.22), vec3<f32>(0.98, 0.76, 0.48), filament);
        var color = select(windColor, dustColor, dust);
        if (weather.light.w > 0.5) { color *= color; }
        return vec4<f32>(color * clamp(weather.light.xyz + 0.32, vec3<f32>(0.35), vec3<f32>(1.15)), opacity);
    }
    let core = 1.0 - smoothstep(0.07, 0.32, edge);
    let halo = exp(-edge * edge * 6.5) * (1.0 - smoothstep(0.67, 1.0, edge));
    let color = mix(vec3<f32>(0.52, 0.64, 1.0), vec3<f32>(0.91, 0.95, 1.0), core);
    let energy = select(1.0, 0.55 + core * 2.3, weather.light.w > 0.5);
    let opacity = clamp(weather.eye.w * in.intensity * (core * 0.94 + halo * 0.24), 0.0, 1.0);
    return vec4<f32>(color * energy, opacity);
}`;
