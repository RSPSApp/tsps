/**
 * WGSL port of ../hd-lighting.glsl (117HD non-water lighting) for the WebGPU scene extension.
 *
 * The HD resources extend the core's group(1) from SCENE_EXTENSION_FIRST_BINDING (6): HdUniforms,
 * the material lookup, the HD texture array and the depth32float shadow map. The shadow map has
 * no sampler (a depth texture cannot share group(1)'s filtering sampler), so hdShadow() takes its
 * 9 taps with textureLoad, matching the GLSL PCF and CLAMP_TO_EDGE reads.
 */
import { HD_PARALLAX_WGSL } from "./hd-parallax.wgsl";
import { HD_SHADOW_FILTER_WGSL } from "../hdShadowFilter";

import { HD_SKY_VECTORS } from "../HdSky";
import { HD_SURFACE_ENVIRONMENT_VECTORS } from "../HdSurfaceEnvironment";
import { HD_AREA_UNIFORM_VECTORS } from "../HdSceneArea";
import { HD_SKY_WGSL } from "./hd-sky.wgsl";

export const HD_BINDINGS_WGSL = `
struct HdUniforms {
    u_hdInverseView: mat4x4<f32>,
    u_hdShadowMatrix: mat4x4<f32>,
    u_hdLightDirection: vec4<f32>, // XYZ direction, underwater caustics atlas layer
    u_hdAmbient: vec4<f32>,
    u_hdDirectional: vec4<f32>, // RGB light strength, model shading mode
    u_hdFogColor: vec4<f32>,
    u_hdFog: vec4<f32>,          // start, end (tiles), atmospheric density
    u_hdGroundFog: vec4<f32>,    // start, end, opacity
    u_hdSurfaceOptions: vec4<f32>, // parallax mapping, caustics, water reflections, rim
    u_hdSpecular: f32,
    u_hdShadowStrength: f32,
    u_hdLightCount: i32,
    u_hdEnabled: f32,
    u_hdLightPositions: array<vec4<f32>, 16>,
    u_hdLightColors: array<vec4<f32>, 16>,
    u_hdMist: vec4<f32>,         // mist level (tiles, y down), strength, wind x, wind z (HdMist.ts)
    u_hdQuality: vec4<f32>,      // anisotropic filtering, model textures, ground textures, normal mapping
    u_hdSky: array<vec4<f32>, ${HD_SKY_VECTORS}>,
    u_hdExtraOptions: vec4<f32>, // color banding, winter theme, flat shading, independent water color
    u_hdShadowFeatures: vec4<f32>, // filter, transparency, terrain casters, roof casters
    u_hdFogBounds: vec4<f32>,
    u_hdLightGridInfo: vec4<f32>, // world-tile origin x/z, indices per tile
    u_hdWind: vec4<f32>, // phase, wind strength, angle, character count
    u_hdWindActors: array<vec4<f32>, 50>,
    u_hdArea: array<vec4<f32>, ${HD_AREA_UNIFORM_VECTORS}>,
    u_hdGroundOptions: vec4<f32>, // texture blending, color blending, color-matched objects, TzHaar reskin
    u_hdSurfaceEnvironment: array<vec4<f32>, ${HD_SURFACE_ENVIRONMENT_VECTORS}>, // water tint, caustics, underglow
    u_hdVoid: vec4<f32>, // area enabled, cache texture layer
    u_hdPlayerLight: vec4<f32>, // XYZ, radius in tiles
    u_hdPlayerLightParams: vec4<f32>, // strength, fade start as a fraction of radius
};

@group(1) @binding(6) var<uniform> hd: HdUniforms;
@group(1) @binding(7) var u_hdMaterials: texture_2d<f32>;
@group(1) @binding(8) var u_hdTextures: texture_2d_array<f32>;
@group(1) @binding(9) var u_hdShadowMap: texture_depth_2d;
@group(1) @binding(10) var u_hdDetailTextures: texture_2d_array<f32>;
@group(1) @binding(11) var u_hdSampler: sampler;
@group(1) @binding(12) var u_hdLightGrid: texture_2d<f32>;
`;

/**
 * Low-lying mist (as hdMistAmount in ../hd-lighting.glsl), reading its HdMist.ts uniform from
 * `mist`; shared by the scene and the grass so both sit in the same mist. Needs `scene`.
 * It pools below the area's mist level (y grows downwards) and thickens with how far the view
 * travels through it, so the ground nearby stays readable while a valley fills.
 */
export function hdMistWgsl(mist: string): string {
    return `
fn hdMistHash(p: vec2<f32>) -> f32 {
    return fract(sin(dot(p, vec2<f32>(127.1, 311.7))) * 43758.5453);
}

fn hdMistNoise(p: vec2<f32>) -> f32 {
    let i = floor(p);
    var f = fract(p);
    f = f * f * (3.0 - 2.0 * f);
    return mix(mix(hdMistHash(i), hdMistHash(i + vec2<f32>(1.0, 0.0)), f.x),
        mix(hdMistHash(i + vec2<f32>(0.0, 1.0)), hdMistHash(i + vec2<f32>(1.0, 1.0)), f.x), f.y);
}

fn hdMistAmount(position: vec3<f32>) -> f32 {
    if (${mist}.y <= 0.0) {
        return 0.0;
    }
    let low = smoothstep(${mist}.x - 1.0, ${mist}.x + 2.0, position.y);
    let depth = 1.0 - exp(-length(position.xz - scene.u_cameraPos) * 0.07);
    let drift = position.xz * 0.07 + ${mist}.zw * scene.u_currentTime;
    let banks = hdMistNoise(drift) * 0.65 + hdMistNoise(drift * 2.3 + 17.0) * 0.35;
    // Clear around the player: none within 4 tiles, full by 14 (mirrored in hd-lighting.glsl).
    let clear = smoothstep(4.0, 14.0, length(position.xz - scene.u_playerPos));
    return clamp(low * depth * clear * mix(0.4, 1.0, banks) * ${mist}.y, 0.0, 1.0) * sceneFogHeight(position.y);
}
`;
}

export const HD_ATMOSPHERIC_FOG_WGSL = `
fn hdAtmosphericFog(delta: vec3<f32>, drawDistance: f32, density: f32) -> f32 {
    if (density <= 0.0) { return 0.0; }
    let distance = length(delta.xz);
    let linear = clamp((distance - drawDistance * 0.85) / max(drawDistance * 0.15, 1.0), 0.0, 1.0);
    let maxDepth = min(drawDistance, 90.0);
    let fogStart = (0.3 - 0.3 * clamp(density / 1000.0, 0.0, 1.0)) * maxDepth;
    let airDistance = max(length(delta * vec3<f32>(1.0, 0.5, 1.0)) - fogStart, 0.0) / max(maxDepth - fogStart, 1.0);
    return max(linear, 1.0 - exp(-airDistance * density / 100.0));
}

fn hdSceneEdgeFog(position: vec2<f32>, minEdge: vec2<f32>, maxEdge: vec2<f32>) -> f32 {
    let edgeDistance = min(position - minEdge, maxEdge - position);
    let nearest = min(edgeDistance.x, edgeDistance.y);
    let rounding = 1.5 * max(0.0, (nearest + 0.01758) / max(0.01758, max(edgeDistance.x, edgeDistance.y) + 0.01758));
    return 1.0 - clamp((nearest - rounding) / 5.0, 0.0, 1.0);
}`;

export const HD_LIGHTING_WGSL = `
fn hdAreaVisible(tile: vec3<f32>) -> bool {
    let count = i32(hd.u_hdArea[0].x);
    if (count == 0) { return true; }
    for (var i = 0; i < count; i++) {
        let b = hd.u_hdArea[i * 2 + 1];
        let p = hd.u_hdArea[i * 2 + 2].xy;
        if (all(tile.xy >= b.xy) && all(tile.xy < b.zw) && tile.z >= p.x && tile.z <= p.y) { return true; }
    }
    return false;
}

// Unlit HD materials (lava, fire, the infernal cape) are emissive: they bypass lighting and
// feed the HDR target above 1 so bloom catches them.
const HD_EMISSIVE_GAIN: f32 = 2.2;

fn hdSampleTexture(layer: f32, uv: vec2<f32>, dx: vec2<f32>, dy: vec2<f32>) -> vec4<f32> {
    if (layer < 0.0) {
        return textureSampleGrad(u_hdDetailTextures, u_hdSampler, uv, i32(-layer), dx, dy);
    }
    if (hd.u_hdQuality.x > 0.5) {
        return textureSampleGrad(u_hdTextures, u_hdSampler, uv, i32(layer), dx, dy);
    }
    return textureSampleLevel(u_hdTextures, u_sampler, uv, i32(layer), 0.0);
}

fn hdVanillaBanding(color: vec3<f32>) -> vec3<f32> {
    let value = max(color.r, max(color.g, color.b));
    if (value <= 0.0) { return color; }
    return color * (floor(value * 127.0) / 127.0 / value);
}

${HD_PARALLAX_WGSL}


${HD_SKY_WGSL}
${HD_ATMOSPHERIC_FOG_WGSL}

fn hdFogAmount(position: vec3<f32>) -> f32 {
    if (hd.u_hdFog.z <= 0.0 || hd.u_hdFog.y <= 0.0) { return 0.0; }
    if (scene.u_fogHeight > 0.0) {
        let offset = position.xz - scene.u_playerPos;
        let edgeFog = hdSceneEdgeFog(position.xz, hd.u_hdFogBounds.xy, hd.u_hdFogBounds.zw);
        let ringFog = hdAtmosphericFog(vec3<f32>(offset.x, 0.0, offset.y), hd.u_hdFog.y, hd.u_hdFog.z);
        return max(edgeFog, ringFog) * sceneFogHeight(position.y);
    }
    let camera = hd.u_hdInverseView[3].xyz;
    let minEdge = max(hd.u_hdFogBounds.xy, camera.xz - hd.u_hdFog.y);
    let maxEdge = min(hd.u_hdFogBounds.zw, camera.xz + hd.u_hdFog.y - 1.0);
    return max(hdSceneEdgeFog(position.xz, minEdge, maxEdge), hdAtmosphericFog(position - camera, hd.u_hdFog.y, hd.u_hdFog.z));
}

${hdMistWgsl("hd.u_hdMist")}
${HD_SHADOW_FILTER_WGSL}

fn hdCastsShadow(alpha: f32, pixel: vec2<f32>) -> bool {
    if (hd.u_hdGroundFog.w > 0.5 || hd.u_hdShadowFeatures.y < 0.5) { return alpha >= 0.5; }
    let noise = fract(52.9829189 * fract(dot(floor(pixel), vec2<f32>(0.06711056, 0.00583715))));
    return alpha > noise;
}

fn hdShadow(position: vec3<f32>, normal: vec3<f32>, pixel: vec2<f32>) -> f32 {
    if (hd.u_hdShadowStrength <= 0.0) { return 1.0; }
    let size = vec2<i32>(textureDimensions(u_hdShadowMap, 0));
    // Bias in the shadow map's own units, so it holds whatever area the map covers: a texel's
    // width in tiles (the ortho's x scale) and depth per tile (its z scale, halved to 0..1).
    let m = hd.u_hdShadowMatrix;
    let texelWorld = 2.0 / (f32(size.x) * length(vec3<f32>(m[0].x, m[1].x, m[2].x)));
    let depthPerTile = 0.5 * length(vec3<f32>(m[0].z, m[1].z, m[2].z));
    let ndl = clamp(dot(normal, hd.u_hdLightDirection.xyz), 0.0, 1.0);
    let sinAngle = sqrt(1.0 - ndl * ndl);
    // Normal offset: sample a little off the surface, more the further it tilts from the sun.
    let projected = m * vec4<f32>(position + normal * (texelWorld * 1.5 * sinAngle), 1.0);
    let p = projected.xyz / projected.w * 0.5 + 0.5;
    if (any(p < vec3<f32>(0.0)) || any(p > vec3<f32>(1.0))) {
        return 1.0;
    }
    // Slope-scaled depth bias covering the 3x3 filter's reach (two texels) plus a constant,
    // capped so steep faces still catch shadows cast from close by. A fixed bias let
    // sun-grazed ground shadow itself in stripes that crawled as the map moved.
    let slope = min(sinAngle / max(ndl, 0.001), 4.0);
    let bias = (0.03 + texelWorld * 2.0 * slope) * depthPerTile;
    // GL texture rows start at NDC y = -1, WebGPU's at y = +1: flip v or every shadow is
    // mirrored across the player-centred shadow map.
    let base = vec2<f32>(p.x, 1.0 - p.y) * vec2<f32>(size);
    let shadow = hdFilteredShadow(base, size, p.z - bias, i32(hd.u_hdShadowFeatures.x), pixel);
    let edge = min(min(p.x, 1.0 - p.x), min(p.y, 1.0 - p.y));
    return 1.0 - shadow * hd.u_hdShadowStrength * smoothstep(0.0, 0.05, edge);
}

fn hdMappedNormal(
    normal: vec3<f32>,
    detail: vec3<f32>,
    dx: vec3<f32>,
    dy: vec3<f32>,
    ux: vec2<f32>,
    uy: vec2<f32>,
) -> vec3<f32> {
    let determinant = ux.x * uy.y - ux.y * uy.x;
    if (abs(determinant) < 1e-8) {
        return normal;
    }
    var tangent = (dx * uy.y - dy * ux.y) / determinant;
    var bitangent = (dy * ux.x - dx * uy.x) / determinant;
    tangent -= normal * dot(normal, tangent);
    bitangent -= normal * dot(normal, bitangent);
    if (min(dot(tangent, tangent), dot(bitangent, bitangent)) < 1e-10) {
        return normal;
    }
    return normalize(normalize(tangent) * detail.x + normalize(bitangent) * detail.y + normal * detail.z);
}

fn hdSceneDirectionalLight(position: vec3<f32>, dx: vec2<f32>, dy: vec2<f32>, lightDotNormal: f32) -> vec3<f32> {
    let directional = hd.u_hdDirectional.xyz;
    let layer = i32(hd.u_hdLightDirection.w);
    let caustics = hd.u_hdSurfaceEnvironment[1];
    if (layer <= 0 || caustics.w <= 0.0 || lightDotNormal <= 0.0) { return directional; }
    let uv = -position.xz / 12.8;
    let drift = fract(scene.u_currentTime / 231.0) * vec2<f32>(1.0, -2.0);
    let flow1 = uv + fract(scene.u_currentTime / 19.0) * vec2<f32>(1.0, -1.0) + drift;
    let flow2 = uv * 1.25 + fract(scene.u_currentTime / 37.0) * vec2<f32>(-1.0, 1.0) + drift;
    let pattern = min(
        textureSampleGrad(u_hdTextures, u_hdSampler, flow1, layer, -dx / 12.8, -dy / 12.8).r,
        textureSampleGrad(u_hdTextures, u_hdSampler, flow2, layer, -dx * (1.25 / 12.8), -dy * (1.25 / 12.8)).r
    );
    let strength = dot(directional, vec3<f32>(0.2126, 0.7152, 0.0722));
    return directional + caustics.rgb * (2.0 * pattern * caustics.w * lightDotNormal * pow(max(strength, 0.0), 1.5));
}

fn hdShade(
    surfaceIn: vec3<f32>,
    position: vec3<f32>,
    vNormal: vec3<f32>,
    material: vec4<f32>,
    metadata: vec4<f32>,
    uv: vec2<f32>,
    frontFacing: bool,
    pixel: vec2<f32>,
    dx: vec3<f32>, dy: vec3<f32>, ux: vec2<f32>, uy: vec2<f32>,
    groundNormal: vec3<f32>,
) -> vec3<f32> {
    // Bit 2 marks the source faces of lamps/torches, separate from their lit frames.
    if ((i32(metadata.y) & 4) != 0) {
        return pow(max(surfaceIn, vec3<f32>(0.0)), vec3<f32>(2.2)) * 6.0;
    }
    // metadata.y is a bitfield (HdMaterials.ts): bit 0 unlit, bit 1 worldUv.
    if ((i32(metadata.y) & 1) != 0) {
        // Linear HDR, no lighting. The gain only lifts near-white emissive cores (lava, the
        // infernal cape) into bloom range; mid-tone unlit surfaces (foliage, wood) keep the
        // WebGL brightness instead of washing out.
        let base = pow(max(surfaceIn, vec3<f32>(0.0)), vec3<f32>(2.2));
        let peak = max(base.r, max(base.g, base.b));
        return base * mix(1.0, HD_EMISSIVE_GAIN, smoothstep(0.6, 0.95, peak));
    }
    // Architecture/effects use face normals; actors and terrain interpolate
    // their own vertex normals to avoid visible triangle seams.
    var faceNormal = cross(dx, dy);
    faceNormal *= inverseSqrt(max(dot(faceNormal, faceNormal), 1e-12));
    let camera = -(scene.u_viewMatrix[3].xyz * mat3x3<f32>(
        scene.u_viewMatrix[0].xyz,
        scene.u_viewMatrix[1].xyz,
        scene.u_viewMatrix[2].xyz,
    ));
    let viewDir = normalize(camera - position);
    if (dot(faceNormal, viewDir) < 0.0) {
        faceNormal = -faceNormal;
    }
    var normal = faceNormal;
    if (hd.u_hdExtraOptions.z < 0.5 && dot(vNormal, vNormal) > 1e-8) {
        normal = normalize(vNormal);
        // A smooth normal may point past the camera at a visible silhouette.
        // Flipping there makes lighting jump; orient using triangle facing.
        if (!frontFacing) {
            normal = -normal;
        }
    }
    let offset = abs(position.xz - scene.u_playerPos);
    let detail = 1.0 - smoothstep(24.0, 48.0, max(offset.x, offset.y));
    var shadow = 1.0;
    if (detail > 0.0) {
        shadow = mix(1.0, hdShadow(position, faceNormal, pixel), detail);
        if (hd.u_hdQuality.w > 0.5) {
            if (groundNormal.z > 0.0) {
                normal = normalize(mix(normal, hdMappedNormal(normal, groundNormal, dx, dy, dx.xz, dy.xz), detail));
            } else if (metadata.x != 0.0 && metadata.z > 0.0) {
                // 117 HD maps encode signed tangent X/Y, with an unsigned normal Z.
                let sampledNormal = hdSampleTexture(metadata.z, uv, ux, uy).xyz;
                let tangentNormal = vec3<f32>(sampledNormal.xy * 2.0 - 1.0, sampledNormal.z);
                normal = normalize(mix(normal, hdMappedNormal(normal, tangentNormal, dx, dy, ux, uy), detail));
            }
        }
    }
    let base = pow(max(surfaceIn, vec3<f32>(0.0)), vec3<f32>(2.2));
    let mode = i32(hd.u_hdDirectional.w) & 3;
    let diffuse = select(max(dot(normal, hd.u_hdLightDirection.xyz), 0.0), 0.7, mode == 1 || mode == 2);
    let directional = hdSceneDirectionalLight(position, dx.xz, dy.xz, diffuse);
    let underglow = hd.u_hdSurfaceEnvironment[2];
    let ambient = hd.u_hdAmbient.xyz + vec3<f32>(0.25 * max(-normal.y, 0.0) * hd.u_hdSky[11].w)
        + underglow.rgb * (underglow.w * max(normal.y, 0.0));
    if (detail <= 0.0) {
        return base * (ambient + directional * diffuse);
    }
    var pointLight = vec3<f32>(0.0);
    let tiled = hd.u_hdLightGridInfo.z > 0.0;
    let tile = vec2<i32>(floor(position.xz) - hd.u_hdLightGridInfo.xy);
    var lightRow = 0;
    var lightCount = hd.u_hdLightCount;
    if (tiled) {
        let gridSize = vec2<i32>(textureDimensions(u_hdLightGrid));
        lightRow = gridSize.y - 1;
        let tileVisible = all(tile >= vec2<i32>(0)) && all(tile < vec2<i32>(gridSize.x / 3, lightRow));
        lightCount = select(0, i32(hd.u_hdLightGridInfo.z), tileVisible);
    }
    var indices = vec4<f32>(0.0);
    for (var i = 0; i < 16; i++) {
        if (i >= lightCount) { break; }
        var lightPos: vec4<f32>;
        var lightColor: vec4<f32>;
        if (tiled) {
            if ((i & 3) == 0) {
                indices = textureLoad(u_hdLightGrid, vec2<i32>(tile.x * 3 + i / 4, tile.y), 0);
            }
            let index = i32(indices[i & 3]) - 1;
            if (index < 0) { break; }
            lightPos = textureLoad(u_hdLightGrid, vec2<i32>(index * 2, lightRow), 0);
            lightColor = textureLoad(u_hdLightGrid, vec2<i32>(index * 2 + 1, lightRow), 0);
        } else {
            lightPos = hd.u_hdLightPositions[i];
            lightColor = hd.u_hdLightColors[i];
        }
        let delta = lightPos.xyz - position;
        let radius = lightPos.w;
        let distanceSquared = dot(delta, delta);
        // Most fragments lie outside each local light's radius.
        if (distanceSquared >= radius * radius) {
            continue;
        }
        let distance = max(sqrt(distanceSquared), 0.001);
        let attenuation = max(1.0 - distance / radius, 0.0);
        pointLight += lightColor.rgb * lightColor.w * attenuation * attenuation * max(dot(normal, delta / distance), 0.0);
    }
    if (hd.u_hdPlayerLightParams.x > 0.0) {
        let delta = hd.u_hdPlayerLight.xyz - position;
        let distanceSquared = dot(delta, delta);
        let radius = hd.u_hdPlayerLight.w;
        if (distanceSquared < radius * radius) {
            let distance = max(sqrt(distanceSquared), 0.001);
            let fade = 1.0 - smoothstep(radius * hd.u_hdPlayerLightParams.y, radius, distance);
            let facing = 0.35 + 0.65 * max(dot(normal, delta / distance), 0.0);
            pointLight += vec3<f32>(hd.u_hdPlayerLightParams.x * fade * facing);
        }
    }
    pointLight *= 1.1 * detail;
    let baseLuma = dot(base, vec3<f32>(0.2126, 0.7152, 0.0722));
    let additiveFloor = mix(0.035, 0.085, smoothstep(0.10, 0.45, baseLuma));
    var color = base * (ambient + directional * diffuse * shadow + pointLight) + pointLight * additiveFloor;
    // Upstream gloss (material.y) is a Blinn-Phong specular exponent; map it to a
    // Cook-Torrance GGX roughness with the standard conversion
    // roughness = sqrt(2 / (exponent + 2)), clamped away from a perfect mirror.
    if (material.x > 0.0 && diffuse > 0.0) {
        let roughness = clamp(sqrt(2.0 / (max(material.y, 1.0) + 2.0)), 0.05, 1.0);
        let lightDir = hd.u_hdLightDirection.xyz;
        let half = normalize(lightDir + viewDir);
        let ndl = diffuse;
        let ndv = clamp(dot(normal, viewDir), 1e-4, 1.0);
        let ndh = clamp(dot(normal, half), 0.0, 1.0);
        // Trowbridge-Reitz (GGX) normal distribution.
        let a = roughness * roughness;
        let a2 = a * a;
        let d = a2 / (3.141592653589793 * pow(ndh * ndh * (a2 - 1.0) + 1.0, 2.0));
        // Smith-Schlick visibility term for direct lighting.
        let k = a * 0.5;
        let gv = ndv / (ndv * (1.0 - k) + k);
        let gl = ndl / (ndl * (1.0 - k) + k);
        // Schlick Fresnel with a dielectric F0.
        // Rounded unit-vector dots can exceed 1: a negative pow base produces NaN in HDR.
        let f = vec3<f32>(0.04) + vec3<f32>(0.96) * pow(1.0 - clamp(dot(viewDir, half), 0.0, 1.0), 5.0);
        let specular = d * gv * gl * f / max(4.0 * ndv * ndl, 1e-4);
        color += directional * specular * ndl * material.x * hd.u_hdSpecular * shadow * detail;
    }
    color += vec3<f32>(pow(1.0 - clamp(dot(normal, viewDir), 0.0, 1.0), 2.0) * hd.u_hdSurfaceOptions.w);
    // Linear HDR: saturation/contrast/exposure and the display encode moved to the HDR
    // tonemap pass (hd-tonemap), which replaces the old per-surface grade that clipped.
    return color;
}
`;
