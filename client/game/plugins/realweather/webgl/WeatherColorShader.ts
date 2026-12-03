import { OBJECT_TOP_RESOLUTION, WEATHER_FULL_SHELTER, WEATHER_SHELTER_RESOLUTION } from "../../../../render/loader/WeatherObjectTopData";
import { AIR_FOG_GLSL } from "../WeatherFogOptics";
import { WEATHER_CLIMATE_RADIUS, WEATHER_CLIMATE_SIZE, WeatherClimateMode } from "../WeatherClimateMask";
import { WEATHER_DEPOSITION_LAYER, WEATHER_GROUND_PLANES, WEATHER_GROUND_SIZE,
    WEATHER_INVALID_GROUND_HEIGHT, WEATHER_LAND_COVERAGE, WEATHER_MAX_SNOW_DEPTH,
    WEATHER_SHELTER_MASK_LAYER, WEATHER_WALL_MASK_LAYER } from "../WeatherGround";
import { WEATHER_GROUND_MIST_GLSL } from "./WeatherGroundMistShader";
import { WEATHER_SKY_GLSL } from "./WeatherSkyShader";

export const WEATHER_COLOR_FRAGMENT = /* glsl */ `#version 300 es
precision highp float;
precision highp int;
uniform sampler2D u_color;
uniform highp sampler2D u_depth;
uniform highp sampler2D u_groundMap;
uniform sampler2D u_coverage;
uniform highp sampler2D u_climateMap;
uniform int u_climateMode;
uniform sampler2D u_trackMap;
uniform highp sampler2D u_objectMap;
uniform highp sampler2D u_mistGround;
uniform highp sampler2D u_mistFarGround;
uniform highp sampler2D u_mistFlow;
uniform mat4 u_inverseProjection;
uniform mat4 u_projection;
uniform mat4 u_cameraToWorld;
uniform vec4 u_light;
uniform vec4 u_fog;
uniform vec4 u_airRange; // terrain draw distance, storm shade
uniform vec4 u_ground;
uniform vec4 u_effects; // wet surfaces, lightning flash, lightning glow, storm runoff
uniform vec4 u_objectSettings;
uniform float u_objectSand;
uniform float u_iceGlaze;
uniform vec4 u_sun;
uniform vec4 u_moon;
uniform vec4 u_atmosphere;
uniform vec4 u_distortion; // heat, hurricane, across-screen wind, sheet travel
uniform vec4 u_skyEffects; // rainbow, aurora, curtain phase, seasonal coolness
uniform vec4 u_wind;
uniform vec4 u_strike;
uniform vec4 u_viewport; // inclusive scene start, exclusive scene end
uniform vec4 u_mistRegion;
uniform vec2 u_mistRange;
uniform vec4 u_mistFlowRegion;
uniform vec4 u_mistFarRegion;
uniform vec2 u_mistCenter;
out vec4 fragColor;

float hash(vec2 cell) {
    vec3 p = fract(vec3(cell.xyx) * 0.1031);
    p += dot(p, p.yzx + 33.33);
    return fract((p.x + p.y) * p.z);
}

float noise(vec2 samplePosition) {
    vec2 cell = floor(samplePosition);
    vec2 f = fract(samplePosition);
    vec2 blend = f * f * (3.0 - 2.0 * f);
    return mix(mix(hash(cell), hash(cell + vec2(1.0, 0.0)), blend.x),
        mix(hash(cell + vec2(0.0, 1.0)), hash(cell + 1.0), blend.x), blend.y);
}

${WEATHER_SKY_GLSL}

float terrainAgreement(vec4 height, vec2 f, float worldY) {
    float a = height.x, b = height.y, c = height.z, d = height.w;
    float diagonal = f.x < f.y ? a + (c - a) * f.y + (d - c) * f.x : a + (b - a) * f.x + (d - b) * f.y;
    float opposite = f.x + f.y > 1.0 ? d + (c - d) * (1.0 - f.x) + (b - d) * (1.0 - f.y)
                                    : a + (b - a) * f.x + (c - a) * f.y;
    float bilinear = mix(mix(a, b, f.x), mix(c, d, f.x), f.y);
    float error = min(abs(worldY - bilinear), min(abs(worldY - diagonal), abs(worldY - opposite)));
    return 1.0 - smoothstep(0.075, 0.31, error);
}

float waterRipples(vec2 point, float time) {
    vec2 p = point * 1.31;
    vec2 base = floor(p - 0.5);
    float waves = 0.0;
    // Let ripples cross cell boundaries, and move each impact when its cycle ends.
    for (int z = 0; z < 2; ++z) {
        for (int x = 0; x < 2; ++x) {
            vec2 cell = base + vec2(x, z);
            float seed = hash(cell);
            float clock = time * mix(0.95, 1.55, seed) + seed;
            float age = fract(clock);
            vec2 event = cell + floor(clock) * vec2(13.43, -17.19);
            vec2 center = cell + vec2(hash(event + 5.43), hash(event - 13.7));
            float front = distance(p, center) - mix(0.025, 0.28, age);
            float crest = 1.0 - smoothstep(0.005, 0.030, abs(front));
            float trough = 1.0 - smoothstep(0.005, 0.033, abs(front + 0.034));
            float fade = smoothstep(0.025, 0.16, age) * (1.0 - smoothstep(0.33, 0.98, age));
            waves += (crest - trough * 0.42) * fade * smoothstep(0.24, 0.72, hash(event + 87.23));
        }
    }
    return clamp(waves, -0.6, 1.0);
}

vec2 tileGrade(ivec2 at, int heightLayer, vec2 fallback) {
    ivec2 limit = ivec2(${WEATHER_GROUND_SIZE - 1});
    vec4 height = texelFetch(u_groundMap, clamp(at, ivec2(0), limit) + ivec2(0, heightLayer), 0);
    if (height.x >= ${WEATHER_INVALID_GROUND_HEIGHT}.0) return fallback;
    return vec2(height.y + height.w - height.x - height.z, height.z + height.w - height.x - height.y) * 0.5;
}

vec2 terrainGrade(vec2 grid, vec4 tile, int heightLayer) {
    // Interpolate the slopes at tile centers so a shared edge has one downhill direction.
    vec2 center = grid - 0.5;
    ivec2 cell = ivec2(floor(center));
    vec2 f = fract(center);
    vec2 fallback = vec2(tile.y + tile.w - tile.x - tile.z, tile.z + tile.w - tile.x - tile.y) * 0.5;
    vec2 a = tileGrade(cell, heightLayer, fallback);
    vec2 b = tileGrade(cell + ivec2(1, 0), heightLayer, fallback);
    vec2 c = tileGrade(cell + ivec2(0, 1), heightLayer, fallback);
    vec2 d = tileGrade(cell + ivec2(1, 1), heightLayer, fallback);
    return mix(mix(a, b, f.x), mix(c, d, f.x), f.y);
}

float runoffRivulets(vec2 point, vec2 grade, float spacing, float feed, float time) {
    float slope = length(grade);
    if (slope <= 0.08 || feed <= 0.005) return 0.0;
    vec2 downhill = grade / slope;
    vec2 crosshill = vec2(-downhill.y, downhill.x);
    vec2 p = point / spacing;
    // Look around the stream midpoint. The reach, bend and jitter fit within the four cells.
    vec2 base = floor(p - downhill * 0.39 - 0.5);
    float flow = 0.0;
    for (int z = 0; z < 2; ++z) {
        for (int x = 0; x < 2; ++x) {
            vec2 cell = base + vec2(x, z);
            float seed = hash(cell + 13.22);
            float sourceFlow = smoothstep(0.55, 0.73, seed + feed * 0.22);
            if (sourceFlow <= 0.0) continue;
            vec2 source = cell + 0.41 + 0.18 * vec2(hash(cell + 34.9), hash(cell - 5.23));
            vec2 delta = p - source;
            float lengthwise = dot(delta, downhill);
            float along = lengthwise / mix(0.44, 0.78, hash(cell + 7.19));
            if (along <= 0.0 || along >= 1.0) continue;
            float envelope = smoothstep(0.0, 0.29, along) * (1.0 - smoothstep(0.66, 1.0, along));
            float bend = sin(along * 4.2 + seed * 6.283) * (0.035 + 0.048 * envelope);
            float width = mix(0.015, 0.033, hash(cell - 19.4)) * (0.42 + envelope * 0.58);
            float lateral = abs(dot(delta, crosshill) - bend);
            if (lateral >= width) continue;
            float ribbon = 1.0 - smoothstep(width * 0.28, width, lateral);
            float speed = mix(1.5, 3.8, min(slope, 1.0));
            float current = noise(vec2(lengthwise * spacing * 3.7 - time * speed, seed * 91.0));
            flow = max(flow, sourceFlow * envelope * ribbon * (0.64 + current * 0.36));
        }
    }
    return flow * smoothstep(0.08, 0.37, slope) * feed;
}

float rainPuddle(vec2 point, float damp, float gloss, float grade) {
    float filling = smoothstep(0.14, 0.68, damp);
    float level = 1.0 - smoothstep(0.04, 0.17, grade);
    if (filling <= 0.0 || level <= 0.0) return 0.0;
    vec2 p = point / 3.6;
    vec2 cell = floor(p);
    float seed = hash(cell + 43.13);
    float threshold = mix(0.88, 0.62, gloss);
    float catchment = smoothstep(threshold - 0.035, threshold + 0.035, seed);
    if (catchment <= 0.0) return 0.0;
    vec2 center = 0.32 + 0.36 * vec2(hash(cell - 9.8), hash(cell + 14.9));
    vec2 delta = fract(p) - center;
    vec2 axis = vec2(cos(seed * 47.0), sin(seed * 47.0));
    vec2 ellipse = vec2(dot(delta, axis), dot(delta, vec2(-axis.y, axis.x))) * vec2(0.91, 1.36);
    float radius = mix(0.036, 0.18, filling) * mix(0.72, 1.0, hash(cell - 26.5));
    float contour = length(ellipse) + (noise(point * 5.7) - 0.5) * 0.037;
    float silhouette = 1.0 - smoothstep(radius * 0.72, radius, contour);
    return silhouette * level * filling * catchment * mix(0.52, 1.0, gloss);
}

vec3 reconstructedOffset(ivec2 pixel, ivec2 bounds) {
    pixel = clamp(pixel, ivec2(u_viewport.xy), ivec2(u_viewport.zw) - ivec2(1));
    vec2 uv = (vec2(pixel) + 0.5) / vec2(bounds);
    float depth = texelFetch(u_depth, pixel, 0).r;
    vec4 h = u_inverseProjection * vec4(uv * 2.0 - 1.0, depth * 2.0 - 1.0, 1.0);
    return mat3(u_cameraToWorld) * (h.xyz / h.w);
}

vec3 renderedNormal(ivec2 pixel, vec3 here) {
    ivec2 bounds = textureSize(u_depth, 0);
    vec3 right = reconstructedOffset(pixel + ivec2(1, 0), bounds) - here;
    vec3 left = here - reconstructedOffset(pixel - ivec2(1, 0), bounds);
    vec3 upper = reconstructedOffset(pixel + ivec2(0, 1), bounds) - here;
    vec3 lower = here - reconstructedOffset(pixel - ivec2(0, 1), bounds);
    ivec2 first = ivec2(u_viewport.xy);
    ivec2 last = ivec2(u_viewport.zw) - ivec2(1);
    // A tap clamped to the current pixel would otherwise win with a zero-length tangent.
    bool useRight = pixel.x == first.x || (pixel.x < last.x && dot(right, right) < dot(left, left));
    bool useUpper = pixel.y == first.y || (pixel.y < last.y && dot(upper, upper) < dot(lower, lower));
    vec3 dx = useRight ? right : left;
    vec3 dz = useUpper ? upper : lower;
    vec3 normal = cross(dx, dz);
    return normal * (dot(normal, here) > 0.0 ? -1.0 : 1.0) / max(length(normal), 0.0000001);
}

float strikeVisibility(vec3 world, vec3 eyePosition) {
    if (u_objectSettings.w < 0.5) return 1.0;
    vec3 light = u_strike.xyz;
    vec3 ray = transpose(mat3(u_cameraToWorld)) * light;
    vec2 size = vec2(textureSize(u_depth, 0));
    for (int i = 0; i < 16; i++) {
        float stepIndex = float(i) + 2.0;
        float travel = 0.10 + stepIndex * stepIndex * 0.037;
        if (u_objectSettings.z > 0.5) {
            vec3 testPoint = world + light * travel;
            vec2 grid = testPoint.xz - u_ground.xy;
            if (all(greaterThanEqual(grid, vec2(0.0))) && all(lessThan(grid, vec2(${WEATHER_GROUND_SIZE}.0)))) {
                vec2 scaled = grid * ${OBJECT_TOP_RESOLUTION}.0;
                vec4 column = texelFetch(u_objectMap, ivec2(scaled), 0);
                float top = column.x + dot(fract(scaled) - 0.5, column.yz) / ${OBJECT_TOP_RESOLUTION}.0;
                if (column.w >= 0.44 && world.y - top > 0.39 && testPoint.y >= top + 0.10) return 0.22;
            }
        }
        vec3 probe = eyePosition + ray * travel;
        vec4 clip = u_projection * vec4(probe, 1.0);
        if (clip.w <= 0.01) continue;
        vec2 pixel = (clip.xy / clip.w * 0.5 + 0.5) * size;
        if (any(lessThan(pixel, u_viewport.xy)) || any(greaterThanEqual(pixel, u_viewport.zw))) continue;
        float depth = texelFetch(u_depth, ivec2(pixel), 0).r;
        if (depth >= 0.9999994) continue;
        vec2 uv = (floor(pixel) + 0.5) / size;
        vec4 hit = u_inverseProjection * vec4(uv * 2.0 - 1.0, depth * 2.0 - 1.0, 1.0);
        vec3 occluder = hit.xyz / hit.w;
        float gap = occluder.z - probe.z;
        vec3 offset = mat3(u_cameraToWorld) * (occluder - probe);
        bool overhead = dot(offset.xz, offset.xz) < 0.068 && offset.y < -0.09 && offset.y > -2.6;
        if (gap > 0.075 && (gap < 0.25 + 0.018 * min(35.0, -probe.z) || overhead)) return 0.28;
    }
    return 1.0;
}

vec4 objectAgreement(vec2 grid, float y) {
    if (u_objectSettings.z < 0.5) return vec4(0.0);
    vec2 position = grid * ${OBJECT_TOP_RESOLUTION}.0 - 0.5;
    ivec2 start = ivec2(floor(position));
    vec2 fractional = fract(position);
    ivec2 bounds = textureSize(u_objectMap, 0);
    vec4 surface = vec4(0.0);
    for (int z = 0; z < 2; ++z) {
        for (int x = 0; x < 2; ++x) {
            ivec2 offset = ivec2(x, z);
            ivec2 coordinate = clamp(start + offset, ivec2(0), bounds - ivec2(1));
            vec4 sampleTop = texelFetch(u_objectMap, coordinate, 0);
            vec2 fromCenter = (position - vec2(coordinate)) / ${OBJECT_TOP_RESOLUTION}.0;
            float objectY = sampleTop.x + dot(fromCenter, sampleTop.yz);
            float agreement = 1.0 - smoothstep(0.08, 0.29, abs(y - objectY));
            vec2 weight = mix(1.0 - fractional, fractional, vec2(offset));
            float solid = max(0.0, sampleTop.w);
            surface += vec4(solid, max(0.0, -sampleTop.w), solid * sampleTop.yz) * agreement * weight.x * weight.y;
        }
    }
    return surface;
}

// Smooth value noise and its gradient give the settled snow rounded relief.
vec3 snowDrift(vec2 point) {
    vec2 cell = floor(point);
    vec2 f = fract(point);
    vec2 blend = f * f * (3.0 - 2.0 * f);
    float a = hash(cell);
    float b = hash(cell + vec2(1.0, 0.0));
    float c = hash(cell + vec2(0.0, 1.0));
    float d = hash(cell + 1.0);
    float height = mix(mix(a, b, blend.x), mix(c, d, blend.x), blend.y);
    vec2 gradient = vec2(mix(b - a, d - c, blend.y), mix(c - a, d - b, blend.x)) * 6.0 * f * (1.0 - f);
    return vec3(height, gradient);
}

vec2 climateExposure(vec2 world) {
    if (u_climateMode == ${WeatherClimateMode.Unrestricted}) return vec2(1.0);
    vec2 grid = world - u_ground.xy + ${WEATHER_CLIMATE_RADIUS - WEATHER_GROUND_SIZE / 2 + 0.5};
    vec2 distance = textureLod(u_climateMap, grid / ${WEATHER_CLIMATE_SIZE}.0, 0.0).rg;
    if ((distance.x == 0.0 || distance.x == 1.0) && (distance.y == 0.0 || distance.y == 1.0)) return distance;
    float patches = 0.78 * noise(world * 0.135) + 0.22 * noise(world * 0.43);
    return smoothstep(mix(0.015, 0.46, patches), mix(0.46, 0.98, patches), distance);
}

vec3 distantSnow(vec3 original, vec3 world, vec3 offset, ivec2 pixel, float blend, bool inAtlas) {
    float settled = u_objectSettings.x * u_ground.w;
    if (settled < 0.035 || blend <= 0.0) return original;
    if (!inAtlas && u_climateMode != ${WeatherClimateMode.Unrestricted}) {
        if (u_climateMode == ${WeatherClimateMode.Instance}) return original;
        vec2 offsetFromCenter = abs(world.xz - u_ground.xy - ${WEATHER_GROUND_SIZE / 2}.0);
        float edge = ${WEATHER_CLIMATE_RADIUS}.0 - max(offsetFromCenter.x, offsetFromCenter.y);
        blend *= smoothstep(0.0, 16.0, edge);
        if (blend <= 0.0) return original;
    }
    blend *= climateExposure(world.xz).x;
    if (blend <= 0.0) return original;
    float upward = -renderedNormal(pixel, offset).y;
    if (upward < 0.48) return original;
    float waterColor = smoothstep(0.055, 0.23, original.b - max(original.r, original.g * 0.82));
    float drift = noise(world.xz * 0.052);
    float cover = smoothstep(0.04, 0.64, settled * mix(0.77, 1.15, drift));
    float tint = 0.77 + 0.19 * sqrt(clamp(dot(original, vec3(0.22, 0.70, 0.08)), 0.0, 1.0));
    vec3 snow = mix(vec3(0.83, 0.88, 0.94), vec3(0.70, 0.79, 0.92), u_atmosphere.y) * tint;
    return mix(original, snow, cover * smoothstep(0.48, 0.86, upward) * (1.0 - waterColor) * blend * 0.86);
}

// Renormalize the bilinear weights where sheltered or water tiles leave holes in the deposit atlas.
float supportedSnow(vec2 uv) {
    ivec2 size = textureSize(u_coverage, 0);
    vec2 pos = uv * vec2(size) - 0.5;
    ivec2 base = ivec2(floor(pos));
    vec2 f = fract(pos);
    float snow = 0.0, total = 0.0;
    for (int z = 0; z < 2; ++z) {
        for (int x = 0; x < 2; ++x) {
            ivec2 tap = ivec2(x, z);
            vec4 sampleCover = texelFetch(u_coverage, clamp(base + tap, ivec2(0), size - 1), 0);
            vec2 w = mix(1.0 - f, f, vec2(tap));
            float weight = sampleCover.a > 0.0 ? w.x * w.y : 0.0;
            snow += sampleCover.g * weight;
            total += weight;
        }
    }
    return snow / max(total, 0.0001);
}

// A positive mask is the actual sheltered part of a floor, in quarter-tile cells.
int shelterBit(vec2 f) {
    int size = ${WEATHER_SHELTER_RESOLUTION};
    ivec2 cell = clamp(ivec2(floor(f * float(size))), ivec2(0), ivec2(size - 1));
    return 1 << (cell.y * size + cell.x);
}

vec2 nearestShelter(int mask, vec2 f) {
    if (mask == ${WEATHER_FULL_SHELTER}) return clamp(f, 0.0, 1.0);
    vec2 nearest = vec2(8.0);
    float best = 16.0;
    float span = 1.0 / ${WEATHER_SHELTER_RESOLUTION}.0;
    for (int z = 0; z < ${WEATHER_SHELTER_RESOLUTION}; ++z) {
        for (int x = 0; x < ${WEATHER_SHELTER_RESOLUTION}; ++x) {
            if ((mask & (1 << (z * ${WEATHER_SHELTER_RESOLUTION} + x))) == 0) continue;
            vec2 from = vec2(x, z) * span;
            vec2 hit = clamp(f, from, from + span);
            vec2 delta = hit - f;
            float distanceSquared = dot(delta, delta);
            if (distanceSquared < best) { best = distanceSquared; nearest = hit; }
        }
    }
    return nearest;
}

// Return hard shelter and a separate clumped fade on the exterior side of a real opening.
vec2 roofEdgeExposure(ivec2 tile, vec2 f, vec4 floorHeight, int floorPlane, vec2 world, int surfaceFlags, bool taper) {
    ivec2 side = ivec2(mix(vec2(-1.0), vec2(1.0), greaterThanEqual(f, vec2(0.5))));
    float exposure = 1.0;
    float width = 0.0;
    for (int axis = 0; axis <= 3; ++axis) {
        if (!taper && axis > 0) break;
        ivec2 step = side * ivec2(axis & 1, (axis >> 1) & 1);
        ivec2 other = tile + step;
        if (any(lessThan(other, ivec2(0))) || any(greaterThanEqual(other, ivec2(${WEATHER_GROUND_SIZE})))) continue;
        vec2 point = f - vec2(step);
        if (distance(clamp(point, 0.0, 1.0), point) >= 0.45) continue;
        int flags = axis == 0 ? surfaceFlags : int(texelFetch(u_groundMap, other + ivec2(0, ${WEATHER_DEPOSITION_LAYER}), 0).z);
        int layers = flags >> 2;
        if (layers == 0) continue;
        vec4 roofs = texelFetch(u_groundMap, other + ivec2(0, ${WEATHER_SHELTER_MASK_LAYER}), 0);
        for (int plane = 0; plane < ${WEATHER_GROUND_PLANES}; ++plane) {
            if ((layers & (1 << plane)) == 0) continue;
            int mask = int(roofs[plane]);
            if (axis == 0 && plane == floorPlane && (mask & shelterBit(f)) != 0) return vec2(0.0);
            if (!taper) continue;
            vec2 hit = nearestShelter(mask, point);
            float gap = distance(hit, point);
            if (gap >= 0.45) continue;
            vec2 edge = clamp(hit + vec2(step), 0.0, 1.0);
            float edgeY = mix(mix(floorHeight.x, floorHeight.y, edge.x), mix(floorHeight.z, floorHeight.w, edge.x), edge.y);
            vec4 height = texelFetch(u_groundMap, other + ivec2(0, plane * ${WEATHER_GROUND_SIZE}), 0);
            float matchHeight = terrainAgreement(height, hit, edgeY);
            if (matchHeight <= 0.0) continue;

            // A covered room cannot shelter the ground through its exterior wall.
            int wall = int(texelFetch(u_groundMap, tile + ivec2(0, ${WEATHER_WALL_MASK_LAYER}), 0)[plane]);
            int otherWall = axis == 0 ? wall : int(texelFetch(u_groundMap, other + ivec2(0, ${WEATHER_WALL_MASK_LAYER}), 0)[plane]);
            vec2 middle = (hit + point) * 0.5;
            bool crossesWall = ((wall & (shelterBit(f) | shelterBit(middle + vec2(step)))) != 0)
                || ((otherWall & (shelterBit(hit) | shelterBit(middle))) != 0);
            if (crossesWall) continue;
            if (width == 0.0) {
                float clump = mix(noise(world * 1.13 + 17.0), noise(world * 3.41 - 13.0), 0.38);
                width = mix(0.11, 0.45, smoothstep(0.18, 0.83, clump));
            }
            exposure = min(exposure, mix(1.0, smoothstep(0.015, width, gap), matchHeight));
        }
    }
    return vec2(1.0, exposure);
}

vec3 groundColor(vec3 original, vec3 world, vec3 offset, float eyeDistance, ivec2 pixel, float strikeShadow) {
    vec2 grid = world.xz - u_ground.xy;
    vec2 bounds = vec2(${WEATHER_GROUND_SIZE}.0);
    vec2 edge = min(grid, bounds - grid);
    float atlasEdge = min(edge.x, edge.y);
    if (atlasEdge <= 0.0) return distantSnow(original, world, offset, pixel, 1.0, false);
    ivec2 tileCoord = ivec2(grid);
    vec4 deposition = texelFetch(u_groundMap, tileCoord + ivec2(0, ${WEATHER_DEPOSITION_LAYER}), 0);
    int surfaceFlags = int(deposition.z);
    bool snowAllowed = (surfaceFlags & 1) != 0;
    vec2 uv = grid / bounds;
    vec4 cover = texture(u_coverage, uv);
    vec2 f = fract(grid);
    int floorFlags = int(deposition.w);
    int exposedPlanes = floorFlags & ((1 << ${WEATHER_GROUND_PLANES}) - 1);
    int available = exposedPlanes | (surfaceFlags >> 2);
    int floorPlane = 0;
    vec4 tile = vec4(${WEATHER_INVALID_GROUND_HEIGHT}.0);
    float local = 0.0;
    for (int plane = 0; plane < ${WEATHER_GROUND_PLANES} && local < 0.99; ++plane) {
        if ((available & (1 << plane)) == 0) continue;
        vec4 candidate = texelFetch(u_groundMap, tileCoord + ivec2(0, plane * ${WEATHER_GROUND_SIZE}), 0);
        float agreement = terrainAgreement(candidate, f, world.y);
        if (agreement <= local) continue;
        tile = candidate;
        local = agreement;
        floorPlane = plane;
    }
    if ((exposedPlanes & (1 << floorPlane)) == 0) local = 0.0;
    int heightLayer = floorPlane * ${WEATHER_GROUND_SIZE};
    float roofExposure = 1.0;
    if (local > 0.0001) {
        bool taper = (snowAllowed && u_ground.w > 0.0 && (cover.g > 0.0 || atlasEdge < 6.0))
            || ((surfaceFlags & 2) != 0 && cover.a * 255.0 > ${WEATHER_LAND_COVERAGE}.0);
        vec2 shelter = roofEdgeExposure(tileCoord, f, tile, floorPlane, world.xz, surfaceFlags, taper);
        local *= shelter.x;
        roofExposure = shelter.y;
    }
    vec4 objects = objectAgreement(grid, world.y);
    float water = smoothstep(0.18, 0.85, objects.y);
    float rippleAmount = water * u_atmosphere.w * (1.0 - smoothstep(7.0, 18.0, eyeDistance));
    if (rippleAmount > 0.001) {
        vec3 reflection = skyHorizon(u_atmosphere.y, u_atmosphere.z);
        float wave = waterRipples(world.xz, u_wind.w) * rippleAmount * 0.085;
        original = max(original + reflection * wave, vec3(0.0));
    }
    float terrain = local * (1.0 - min(1.0, objects.y * 1.4));
    if (terrain < 0.0001 && objects.x < 0.0001) return original;
    vec3 sceneNormal = renderedNormal(pixel, offset);
    float exposed = objects.x * smoothstep(0.43, 0.78, -sceneNormal.y);
    terrain *= smoothstep(0.16, 0.39, -sceneNormal.y);
    float domain = smoothstep(0.0, 6.0, atlasEdge);
    if (terrain > 0.0001 && atlasEdge < 6.0 && water < 0.01 && snowAllowed) {
        original = distantSnow(original, world, offset, pixel, (1.0 - domain) * roofExposure, true);
    }
    vec3 ray = offset / eyeDistance;
    vec3 low = snowDrift(world.xz * 0.51);
    vec2 along = vec2(0.82, 0.57);
    vec2 across = vec2(-along.y, along.x);
    vec3 drift = snowDrift(vec2(dot(world.xz, along), dot(world.xz, across)) * 0.93 + low.x * 0.82);
    vec2 driftGradient = low.yz * 0.37 + (along * drift.y + across * drift.z) * 0.34;
    float deposits = mix(low.x, drift.x, 0.39);
    float grit = noise(world.xz * 11.0);
    // Feather the deposit field in world space. Geometry and liquid masks keep their exact coordinates.
    vec2 feather = vec2(0.26, 0.19) / bounds.x;
    vec2 diagonal = vec2(-feather.y, feather.x);
    vec2 center = uv + driftGradient * (0.07 / bounds.x);
    vec4 surrounding = (texture(u_coverage, center + feather) + texture(u_coverage, center - feather)
        + texture(u_coverage, center + diagonal) + texture(u_coverage, center - diagonal)) * 0.25;
    cover.r = mix(cover.r, min(cover.r, surrounding.r), 0.72);
    float land = min(cover.a, surrounding.a) * 255.0;
    float landEdge = smoothstep(0.50, 0.91, land / ${WEATHER_LAND_COVERAGE}.0);
    float sand = (surfaceFlags & 2) != 0
        ? max(0.0, (cover.a * 255.0 - ${WEATHER_LAND_COVERAGE}.0) / ${255 - WEATHER_LAND_COVERAGE}.0) : 0.0;
    float deposit = mix(cover.g, min(cover.g, surrounding.g), 0.72);
    if (terrain > 0.0 && land < ${WEATHER_LAND_COVERAGE - 0.5}) deposit = supportedSnow(uv);
    float packedSnow = snowAllowed ? deposit * u_ground.w * ${WEATHER_MAX_SNOW_DEPTH}.0 : 0.0;
    float trackRelief = smoothstep(0.09, 0.34, packedSnow);
    vec2 path = trackRelief > 0.0 && terrain > 0.01 && floorPlane == (floorFlags >> ${WEATHER_GROUND_PLANES})
        ? textureLod(u_trackMap, uv, 0.0).rg * (${WEATHER_MAX_SNOW_DEPTH}.0 * trackRelief) : vec2(0.0);
    float snowDepth = max(0.0, packedSnow - path.x + path.y);
    float snowOpacity = mix(0.78, 1.0, smoothstep(0.22, 1.75, snowDepth));
    float snowWeight = smoothstep(0.030, 0.59, snowDepth * (0.76 + deposits * 0.51)) * snowOpacity * roofExposure;
    float topSnow = smoothstep(0.035, 0.68, deposition.x * (0.86 + deposits * 0.30)) * u_ground.w;
    float shore = 1.0 - smoothstep(0.14, 0.72, objects.y);
    float slope = -sceneNormal.y + (drift.x - 0.5) * 0.16;
    float snowOnScenery = pow(objects.x, 0.76) * smoothstep(0.28, 0.68, slope) * (1.0 - terrain) * shore;
    vec2 climate = vec2(1.0);
    if ((snowAllowed && (u_ground.w > 0.0 || u_iceGlaze > 0.001)) || sand > 0.0 || deposition.y > 0.0) {
        climate = climateExposure(world.xz);
    }
    float snow = min(1.0, (terrain * snowWeight + snowOnScenery * topSnow) * domain) * climate.x;
    float ice = 0.0;
    if (u_iceGlaze > 0.001 && snowAllowed) {
        float groundIce = terrain * landEdge * (0.24 + cover.b * 0.23 + cover.r * 0.43);
        float topIce = exposed * (1.0 - terrain) * (0.58 + u_objectSettings.y * 0.39);
        ice = u_iceGlaze * (groundIce + topIce) * (1.0 - snow) * domain * shore * climate.x;
    }
    float wetMask = u_effects.x * (1.0 - snow) * domain * shore * (1.0 - ice * 0.88);
    float groundWet = terrain * cover.r * wetMask;
    float topWet = exposed * (1.0 - terrain) * u_objectSettings.y * wetMask;
    float wet = groundWet + topWet;
    vec3 color = original;
    if (wet > 0.001) {
        float topMix = topWet / wet;
        float gloss = mix(cover.b, 0.64, topMix);
        vec2 groundGrade = groundWet > 0.001 ? terrainGrade(grid, tile, heightLayer) : vec2(0.0);
        vec2 topGrade = objects.zw / max(objects.x, 0.0001);
        // A thin wet film scatters light across the texture. Keep the sky sheen broad on slopes.
        vec2 grade = mix(groundGrade * 0.18, topGrade * 0.42, topMix);
        vec3 normal = normalize(vec3(grade.x, -1.0, grade.y));
        vec3 view = -ray;
        float core = pow(max(dot(normal, normalize(view + mix(u_sun.xyz, u_moon.xyz, u_atmosphere.y))), 0.0), 12.0);
        float bolt = pow(max(dot(normal, normalize(view + u_strike.xyz)), 0.0), mix(12.0, 48.0, gloss))
            * u_effects.y * strikeShadow;
        float grazing = 0.055 + pow(1.0 - clamp(-view.y, 0.0, 1.0), 4.0) * 0.42;
        vec3 sky = skyHorizon(u_atmosphere.y, u_atmosphere.z);
        vec3 skyReflection = sky * (0.58 + 0.42 * max(0.0, -reflect(ray, normal).y));
        color *= 1.0 - wet * mix(0.23, 0.35, gloss);
        color += skyReflection * wet * (0.018 + gloss * (0.035 + grazing * 0.19));
        color += vec3(0.92, 0.92, 0.91) * wet * gloss * (core * 0.028 + bolt * 0.56);

        float nearWater = 1.0 - smoothstep(9.0, 21.0, eyeDistance);
        if (groundWet > 0.012 && nearWater > 0.0) {
            float pool = rainPuddle(world.xz, cover.r, cover.b, length(groundGrade))
                * terrain * wetMask * landEdge * nearWater;
            if (pool > 0.001) {
                float ripples = waterRipples(world.xz * 1.65 + 8.17, u_wind.w) * u_atmosphere.w;
                color = color * (1.0 - pool * 0.18) + sky * pool * (0.14 + grazing * 0.33 + ripples * 0.08);
            }
        }

        float nearRunoff = 1.0 - smoothstep(12.0, 27.0, eyeDistance);
        if (nearRunoff > 0.0) {
            float stream = 0.0;
            if (groundWet > 0.01 && u_effects.w > 0.005) {
                stream += groundWet * runoffRivulets(world.xz, groundGrade, 5.2, u_effects.w, u_wind.w)
                    * (0.65 + cover.b * 0.35);
            }
            if (topWet > 0.01 && u_atmosphere.w > 0.005) {
                float feed = smoothstep(0.005, 0.14, u_atmosphere.w) * sqrt(u_atmosphere.w);
                stream += topWet * runoffRivulets(world.xz, topGrade, 2.35, feed, u_wind.w);
            }
            stream *= nearRunoff;
            color = color * (1.0 - stream * 0.13) + skyReflection * stream * (0.29 + grazing * 0.32);
        }
    }
    if (ice > 0.001) {
        // Ice holds a sharper reflection than rainwater. Its highlights stay fixed to the surface.
        vec3 view = -ray;
        vec3 light = mix(u_sun.xyz, u_moon.xyz, u_atmosphere.y);
        vec3 halfVector = view + light;
        float alignment = max(dot(sceneNormal, halfVector / max(length(halfVector), 0.001)), 0.0);
        float fresnel = pow(1.0 - clamp(dot(sceneNormal, view), 0.0, 1.0), 4.0);
        float polish = mix(0.64, 1.0, deposits);
        float glints = smoothstep(0.75, 0.94, grit) * pow(alignment, 18.0)
            * (1.0 - smoothstep(14.0, 36.0, eyeDistance));
        float sheen = (0.032 + fresnel * 0.18 + pow(alignment, 36.0) * 0.27 + glints * 0.25) * polish;
        color = color * (1.0 - ice * 0.15) + vec3(0.70, 0.87, 1.0) * (ice * sheen);
    }
    float sandOnTop = min(deposition.y, u_objectSand) * exposed * (1.0 - terrain) * shore;
    float sandCover = max(terrain * sand * roofExposure, sandOnTop) * domain * climate.y;
    if (sandCover > 0.0) {
        vec3 sandTint = vec3(0.83, 0.65, 0.41) * (0.77 + grit * 0.21);
        color = mix(color, sandTint, sandCover * mix(0.41, 0.71, deposits));
    }
    if (snow <= 0.0) { return color; }
    float textureLuma = dot(original, vec3(0.22, 0.70, 0.08));
    vec2 skyLight = mix(u_sun.xz, u_moon.xz, u_atmosphere.y);
    float driftShade = dot(-driftGradient, skyLight * 0.045 + vec2(-0.026, 0.033)) + (deposits - 0.5) * 0.048;
    float displacedShade = 0.0;
    if (max(path.x, path.y) > 0.005) {
        vec2 offset = (skyLight * 0.18 + vec2(-0.067, 0.081)) / bounds.x;
        vec2 bright = textureLod(u_trackMap, uv + offset, 0.0).rg;
        vec2 shade = textureLod(u_trackMap, uv - offset, 0.0).rg;
        float rise = dot(bright - shade, vec2(-0.82, 1.0)) * (${WEATHER_MAX_SNOW_DEPTH}.0 * trackRelief);
        displacedShade = path.y * 0.12 + rise * 0.43 - path.x * (0.28 + grit * 0.10);
    }
    float snowRelief = 0.74 + pow(clamp(textureLuma, 0.0, 1.0), 0.45) * 0.23 + grit * 0.024
        + driftShade * mix(1.0, 1.65, smoothstep(0.76, 1.70, snowDepth)) + displacedShade * terrain;
    vec3 snowTint = mix(vec3(0.83, 0.88, 0.94), vec3(0.70, 0.79, 0.92), u_atmosphere.y);
    return mix(color, snowTint * snowRelief, snow * 0.95);
}

${WEATHER_GROUND_MIST_GLSL}

${AIR_FOG_GLSL}


// Keep refraction on the same visible surface at object silhouettes and the edge of the sky.
vec3 refractionTap(vec2 position, float depth, float eyeZ, vec3 original) {
    ivec2 cell = clamp(ivec2(position), ivec2(u_viewport.xy), ivec2(u_viewport.zw) - 1);
    float tapDepth = texelFetch(u_depth, cell, 0).r;
    if ((depth >= 0.9999994) != (tapDepth >= 0.9999994)) return original;
    float weight = 1.0;
    if (depth < 0.9999994) {
        float clipZ = tapDepth * 2.0 - 1.0;
        vec4 h = u_inverseProjection[2] * clipZ + u_inverseProjection[3];
        float tolerance = max(0.24, abs(eyeZ) * 0.025);
        weight = 1.0 - smoothstep(tolerance * 0.28, tolerance, abs(h.z / h.w - eyeZ));
    }
    return mix(original, texelFetch(u_color, cell, 0).rgb, weight);
}

vec4 weatherRefraction(vec2 pixel, float depth, float eyeZ, vec3 original) {
    float heat = u_distortion.x;
    float hurricane = u_distortion.y;
    if (max(heat, hurricane) < 0.004) return vec4(original, 0.0);

    float scale = clamp((u_viewport.w - u_viewport.y) / 720.0, 0.48, 1.65);
    // Use top-down screen coordinates for both renderers.
    vec2 point = vec2(pixel.x - u_viewport.x, u_viewport.w - pixel.y) / scale;
    float time = u_wind.w;
    vec2 offset = vec2(0.0);
    if (heat > 0.004 && depth < 0.9999994) {
        float amplitude = heat * smoothstep(3.5, 24.0, -eyeZ);
        float shimmer = sin(point.y * 0.095 + point.x * 0.019 + time * 6.2)
            + 0.57 * sin(point.y * 0.163 - point.x * 0.027 + time * 8.7);
        offset += amplitude * vec2(shimmer * 2.1, sin(point.x * 0.043 + point.y * 0.057 + time * 4.8) * 0.62);
    }

    float water = 0.0;
    if (hurricane > 0.004) {
        vec2 downwind = normalize(vec2(u_distortion.z * 0.92, 0.64));
        vec2 acrossWind = vec2(downwind.y, -downwind.x);
        float travel = dot(point, downwind) - time * 220.0 - u_distortion.w;
        float across = dot(point, acrossWind);
        float sheet = noise(vec2(across * 0.031 + time * 0.27, travel * 0.0052));
        float runs = noise(vec2(across * 0.183 - time * 0.72, travel * 0.013 + sheet * 1.8));
        water = hurricane * (smoothstep(0.44, 0.82, sheet) * 0.75 + smoothstep(0.64, 0.94, runs) * 0.25);
        offset += water * (downwind * (5.6 + 3.1 * runs) + acrossWind * ((runs - 0.5) * 6.5));
    }

    // Fade at the viewport edge before taking the two directional color taps.
    vec2 edge = min(pixel - u_viewport.xy, u_viewport.zw - pixel);
    float edgeFade = smoothstep(0.0, 12.0 * scale, min(edge.x, edge.y));
    offset *= vec2(scale, -scale) * edgeFade;
    if (dot(offset, offset) < 0.13) return vec4(original, water * edgeFade);
    vec3 nearTap = refractionTap(pixel + offset * 0.54, depth, eyeZ, original);
    vec3 farTap = refractionTap(pixel + offset, depth, eyeZ, original);
    vec3 warped = mix(nearTap, farTap, 0.44 + water * 0.21);
    return vec4(mix(original, warped, 0.76 + water * 0.17), water * edgeFade);
}

void main() {
    ivec2 pixel = ivec2(gl_FragCoord.xy);
    vec4 original = texelFetch(u_color, pixel, 0);
    if (any(lessThan(gl_FragCoord.xy, u_viewport.xy)) || any(greaterThanEqual(gl_FragCoord.xy, u_viewport.zw))) {
        fragColor = original;
        return;
    }
    float depth = texelFetch(u_depth, pixel, 0).r;
    vec2 uv = gl_FragCoord.xy / vec2(textureSize(u_depth, 0));
    vec4 h = u_inverseProjection * vec4(uv * 2.0 - 1.0, depth * 2.0 - 1.0, 1.0);
    vec3 eyePoint = h.xyz / h.w;
    vec3 fromCamera = mat3(u_cameraToWorld) * eyePoint;
    vec3 eye = u_cameraToWorld[3].xyz;
    vec3 world = eye + fromCamera;
    float eyeDistance = max(length(fromCamera), 0.0001);
    vec3 direction = fromCamera / eyeDistance;
    bool sky = depth >= 0.9999994;
    vec4 refracted = weatherRefraction(gl_FragCoord.xy, depth, eyePoint.z, original.rgb);
    vec3 color = refracted.rgb * (u_light.rgb * u_light.w);

    if (sky && u_strike.w > 0.0) {
        color = skyColor(direction, color);
    } else if (!sky) {
        float visibility = 1.0;
        float incident = 0.0;
        float sceneFlash = u_effects.y * (1.0 - u_airRange.w);
        if (sceneFlash > 0.015) {
            incident = max(0.0, dot(renderedNormal(pixel, fromCamera), u_strike.xyz));
            if (incident > 0.035) visibility = strikeVisibility(world, eyePoint);
        }
        vec3 surface = u_ground.z > 0.5
            ? groundColor(refracted.rgb, world, fromCamera, eyeDistance, pixel, visibility) : refracted.rgb;
        float shadow = u_atmosphere.x > 0.23
            ? smoothstep(0.38, 0.72, noise((world.xz - u_wind.xy * 0.105) * 0.012)) * smoothstep(0.23, 0.78, u_atmosphere.x) : 0.0;
        color = surface * u_light.rgb * u_light.w * (1.0 - shadow * (1.0 - u_atmosphere.y) * 0.18);
        color += surface * sceneFlash * vec3(0.46, 0.62, 0.92) * (0.17 + incident * visibility * 1.48);
    }

    vec3 scattering = vec3(0.50, 0.63, 0.83) * u_effects.y * 0.17;
    if (u_fog.w > 0.0001) {
        float skyTravel = max(u_airRange.x * 0.96, mix(52.0, 134.0, smoothstep(0.024, 0.072, u_fog.w)))
            * (1.0 - smoothstep(0.015, 0.43, -direction.y));
        float haze = 1.0 - airFogTransmittance(sky ? skyTravel : eyeDistance, u_fog.w, u_airRange.x);
        color = mix(color, u_fog.rgb + scattering, haze);
    }
    vec2 localMist = groundMist(eye, direction, eyeDistance, sky);
    color = mix(color, u_fog.rgb * localMist.y + scattering, localMist.x);
    color = color * (1.0 - refracted.a * 0.075)
        + vec3(0.44, 0.56, 0.67) * refracted.a * (0.075 + 0.11 * u_effects.y);
    fragColor = vec4(color, original.a);
}
`;
