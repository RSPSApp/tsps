import { FIRST_PACKED_ACTOR_NORMAL } from "../../../../render/buffer/ActorNormals";
/**
 * 117 HD's WGSL for the WebGPU scene-extension slots (render/webgpu/sceneExtension.ts): the
 * WebGPU counterpart of ../HdShader.ts's GLSL injections. World varyings start at location 8,
 * actor varyings at 5.
 */
import type { WebGPUSceneShaders } from "../../../../render/webgpu/sceneExtension";
import { HD_LOC_HIDDEN, HD_LOC_HIDE_EXCEPT_WINTER } from "../HdFaceOverrides";
import { HD_WIREFRAME } from "../HdWireframe";
import { HD_BINDINGS_WGSL, HD_LIGHTING_WGSL } from "./hd-lighting.wgsl";
import {
    HD_AUTHORED_BASE_COLOR, HD_AUTHORED_CACHE_LAYER_MASK, HD_AUTHORED_CACHE_LAYER_SHIFT, HD_AUTHORED_FORCE,
    HD_AUTHORED_LOOKUP_OFFSET, HD_AUTHORED_METADATA_ONLY, HD_AUTHORED_NONE, HD_AUTHORED_STOCK_UV, HD_MATERIAL_ALPHA_CUTOUT,
} from "../HdAuthoredMaterialLayout";
import {
    HD_GROUND_BLEND_HSL_MASK, HD_GROUND_BLEND_MARKER, HD_GROUND_BLEND_RECIPE_BITS,
    HD_GROUND_BLEND_RECIPE_MASK, HD_GROUND_BLEND_RECIPE_SHIFT,
} from "../HdGroundBlend";
import { HdGroundMaterial } from "../HdGroundMaterials";
import { WEATHER_MERGED_CANOPY } from "../../realweather/WeatherCanopy";
import { HD_WIND_WGSL } from "../hdWindShader";
import { HD_LIGHT_SOURCE_FACE, HD_MODEL_COLOR_WGSL, HD_SHADING_MODES } from "../HdModelShading";
import { HD_TZHAAR_COLOR_WGSL } from "../HdTzHaarReskin";
import { HD_VOID_FACE_UV_TAG, HD_VOID_LOC_FLAG } from "../HdVoidMaterial";
import { HD_VOID_WGSL } from "../hdVoidShader";

/** HdShader.ts's terrain normals: interpolated height-map corner normals. */
const TERRAIN_WGSL = `
fn hdHideLoc(flags: u32) -> bool {
    return (flags & ${HD_LOC_HIDDEN}u) != 0u && (hd.u_hdExtraOptions.y <= 0.5 || (flags & ${HD_LOC_HIDE_EXCEPT_WINTER}u) == 0u);
}

fn hdWinterGround(position: vec3<f32>, recipe: u32) -> bool {
    return hd.u_hdExtraOptions.y > 0.5 && recipe >= ${HdGroundMaterial.GRASS}u && recipe <= ${HdGroundMaterial.SAND}u &&
        position.x >= 960.0 && position.x < 4032.0 && position.z >= 2048.0 && position.z < 4224.0;
}

fn hdWinterGroundRecipe(recipe: u32) -> u32 {
    if (recipe == ${HdGroundMaterial.GRASS}u) { return ${HdGroundMaterial.SNOW}u; }
    if (recipe == ${HdGroundMaterial.DIRT}u) { return ${HdGroundMaterial.SNOW_DRIFT}u; }
    return recipe;
}

fn hdWinterGroundPalette(palette: vec3<f32>, sand: bool) -> vec3<f32> {
    let lightness = (min(min(palette.r, palette.g), palette.b) + max(max(palette.r, palette.g), palette.b)) * 0.5;
    let snowy = vec3<f32>(min(70.0 / 127.0, lightness + 40.0 / 127.0));
    return select(snowy, snowy + vec3<f32>(0.034, 0.015, -0.034), sand);
}

fn hdHeight(p: vec2<i32>, plane: u32) -> f32 {
    let size = vec2<i32>(textureDimensions(u_mapHeightMap, 0));
    let clamped = clamp(p + vec2<i32>(mapU.u_sceneBorderSize), vec2<i32>(0), size - vec2<i32>(1));
    return f32(textureLoad(u_mapHeightMap, clamped, i32(plane), 0).r) * 8.0;
}

fn hdCornerNormal(p: vec2<i32>, plane: u32) -> vec3<f32> {
    return normalize(vec3<f32>(
        hdHeight(p - vec2<i32>(1, 0), plane) - hdHeight(p + vec2<i32>(1, 0), plane),
        -256.0,
        hdHeight(p - vec2<i32>(0, 1), plane) - hdHeight(p + vec2<i32>(0, 1), plane),
    ));
}

fn hdTerrainNormal(position: vec2<f32>, plane: u32) -> vec3<f32> {
    let p = vec2<i32>(floor(position));
    let f = fract(position);
    // Most terrain vertices sit on corners: avoid fetching the other three
    // corner normals when their interpolation weights are zero.
    if (all(f < vec2<f32>(0.00001))) {
        return hdCornerNormal(p, plane);
    }
    return normalize(mix(
        mix(hdCornerNormal(p, plane), hdCornerNormal(p + vec2<i32>(1, 0), plane), f.x),
        mix(hdCornerNormal(p + vec2<i32>(0, 1), plane), hdCornerNormal(p + vec2<i32>(1, 1), plane), f.x),
        f.y,
    ));
}
`;

/**
 * Actor normals and colours. NPC/player vertices carry, in their 4th word, the unshaded base
 * HSL (bits 0-15) and an octahedral normal (bits 16-31, ActorNormals.packActorNormal).
 */
const ACTOR_WGSL = `
fn hdActorNormal(data: u32) -> vec3<f32> {
    let xy = (vec2<f32>(f32((data >> 16u) & 0xFFu), f32(data >> 24u)) - 128.0) / 127.0;
    var n = vec3<f32>(xy.x, xy.y, 1.0 - abs(xy.x) - abs(xy.y));
    if (n.z < 0.0) {
        let oldX = n.x;
        let oldY = n.y;
        n.x = (1.0 - abs(oldY)) * select(-1.0, 1.0, oldX >= 0.0);
        n.y = (1.0 - abs(oldX)) * select(-1.0, 1.0, oldY >= 0.0);
    }
    return normalize(n);
}

// HdShader.ts: mat3(u_hdInverseView * u_viewMatrix) * (skinNormal(n) * rotationY(rot)).
fn hdActorWorldNormal(modelNormal: vec3<f32>, rotation: u32) -> vec3<f32> {
    let rotated = glslRowMul(
        vec4<f32>(modelNormal, 0.0),
        rotationY(f32(rotation) * RS_TO_RADIANS),
    ).xyz;
    let m = hd.u_hdInverseView * scene.u_viewMatrix;
    return mat3x3<f32>(m[0].xyz, m[1].xyz, m[2].xyz) * rotated;
}

// HdShader.ts's v_color override: only faces carrying a normal word recompute from the
// unshaded base HSL; textured faces use 117 HD's neutral brightness.
fn hdActorColor(vertex: Vertex, hslOverride: vec4<f32>, normalWord: u32, words: vec3<u32>) -> vec3<f32> {
    let settings = i32(hd.u_hdDirectional.w);
    let mode = settings & 3;
    if (hd.u_hdEnabled <= 0.5 || (normalWord >> 16u) == 0u || mode == ${HD_SHADING_MODES.VANILLA}) {
        return vertex.color.rgb;
    }
    if (vertex.textureId != 0u) {
        return select(vertex.color.rgb, vec3<f32>(90.0 / 127.0),
            hd.u_hdQuality.y > 0.5 && mode == ${HD_SHADING_MODES.DEFAULT});
    }
    var baseHsl = i32(normalWord & 0xFFFFu);
    if (mode == ${HD_SHADING_MODES.DEFAULT}) {
        baseHsl = i32((words.y >> 15u) & 0xffffu);
        if (!hdPreserveModelShading(words)) {
            if ((normalWord >> 16u) >= ${FIRST_PACKED_ACTOR_NORMAL}u) {
                baseHsl = hdUndoActorShading(baseHsl, hdActorNormal(normalWord), settings);
            } else if (hdHasModelColor(words)) {
                baseHsl = hdModelHsl(hdModelColorData(words), baseHsl, settings);
            }
        }
    }
    baseHsl = applyHslOverride(baseHsl, hslOverride);
    baseHsl = applyHslOverride(baseHsl, scene.u_sceneHslOverride);
    return hslToRgb(baseHsl, scene.u_brightness);
}
`;

const AREA_DEPTH_VARYING = "    @location(4) v_hdAreaDepth: vec3<f32>,";
const AREA_ACTOR_CLIP = `
    if (actorU.u_isWorldEntity == 0u && !hdAreaVisible(vec3<f32>(actorU.u_mapPos * 64.0 + info.tilePos / 128.0, f32(info.plane)))) {
        out.position = vec4<f32>(0.0);
    }
`;

const AUTHORED_MATERIAL_WGSL = `
struct HdAuthoredMaterial {
    index: i32,
    metadata: vec4<f32>,
    stockLayer: u32,
    stockUv: bool,
    noTexture: bool,
    useTexture: bool,
    overrideBaseColor: bool,
};

fn hdAuthoredMaterial(slot: u32) -> HdAuthoredMaterial {
    let index = ${HD_AUTHORED_LOOKUP_OFFSET} + i32(slot);
    var metadata = vec4<f32>(0.0);
    if (hd.u_hdEnabled > 0.5 && slot != 0u) {
        metadata = textureLoad(u_hdMaterials, vec2<i32>(index, 1), 0);
    }
    let flags = i32(metadata.y);
    let enabled = hd.u_hdQuality.y > 0.5 || (flags & ${HD_AUTHORED_FORCE}) != 0;
    let stockLayer = select(0u, u32((flags >> ${HD_AUTHORED_CACHE_LAYER_SHIFT}u) & ${HD_AUTHORED_CACHE_LAYER_MASK}), enabled);
    let stockUv = (flags & ${HD_AUTHORED_STOCK_UV}) != 0;
    let noTexture = enabled && (flags & ${HD_AUTHORED_NONE | HD_AUTHORED_METADATA_ONLY}) != 0;
    let useTexture = !noTexture && enabled && (metadata.x != 0.0 || stockLayer != 0u);
    return HdAuthoredMaterial(index, metadata, stockLayer, stockUv, noTexture, useTexture,
        useTexture && (flags & ${HD_AUTHORED_BASE_COLOR}) != 0);
}

fn hdProjectAuthoredUv(material: HdAuthoredMaterial, bakedUv: vec2<f32>, position: vec3<f32>) -> vec2<f32> {
    let projection = textureLoad(u_hdMaterials, vec2<i32>(material.index, 2), 0).zw;
    let axis = i32(projection.x);
    if (axis == 0) { return bakedUv; }
    let uv = select(select(vec2<f32>(-position.z, position.y), vec2<f32>(position.x, -position.z), axis == 2),
        vec2<f32>(-position.x, position.y), axis == 1);
    return uv / max(projection.y, 0.001);
}

fn hdDecodeAuthoredUv(packed: u32) -> vec2<f32> {
    return vec2<f32>(unpackFloat11(packed & 2047u), unpackFloat11((packed >> 11u) & 2047u));
}

fn hdAuthoredAlpha(material: HdAuthoredMaterial, textureAlpha: f32, vertexAlpha: f32) -> f32 {
    if (material.overrideBaseColor) { return textureAlpha; }
    if (material.useTexture) { return min(textureAlpha, vertexAlpha); }
    return textureAlpha * vertexAlpha;
}
`;

const AUTHORED_DEPTH_VARYINGS = `
    @location(5) @interpolate(flat) v_hdAuthoredSlot: u32,
    @location(6) v_hdAuthoredUv: vec2<f32>,
    @location(7) v_hdAuthoredPosition: vec3<f32>,`;

const HD_GROUND_BLEND_WGSL = `
fn hdOrganicGroundUv(uv: vec2<f32>, recipe: u32) -> vec2<f32> {
    if (recipe >= ${HdGroundMaterial.GRASS}u && recipe <= ${HdGroundMaterial.ROCK}u) {
        return uv + 0.3 * sin(vec2<f32>(dot(uv, vec2<f32>(0.37, 0.61)), dot(uv, vec2<f32>(-0.53, 0.29))));
    }
    return uv;
}

fn hdOrganicGroundGradient(uv: vec2<f32>, gradient: vec2<f32>, recipe: u32) -> vec2<f32> {
    if (recipe >= ${HdGroundMaterial.GRASS}u && recipe <= ${HdGroundMaterial.ROCK}u) {
        let phase = vec2<f32>(dot(uv, vec2<f32>(0.37, 0.61)), dot(uv, vec2<f32>(-0.53, 0.29)));
        return gradient + 0.3 * cos(phase) *
            vec2<f32>(dot(gradient, vec2<f32>(0.37, 0.61)), dot(gradient, vec2<f32>(-0.53, 0.29)));
    }
    return gradient;
}

struct HdTerrainMaterial {
    color: vec3<f32>,
    specular: vec2<f32>,
    normal: vec3<f32>,
};

// The two endpoints of a shared edge contribute the same material on either side.
fn hdBlendTerrain(position: vec3<f32>, packedRecipes: u32, barycentrics: vec2<f32>, dx: vec2<f32>, dy: vec2<f32>)
    -> HdTerrainMaterial {
    let recipes = vec3<u32>(packedRecipes >> ${HD_GROUND_BLEND_RECIPE_SHIFT}u,
        packedRecipes >> ${HD_GROUND_BLEND_RECIPE_SHIFT + HD_GROUND_BLEND_RECIPE_BITS}u,
        packedRecipes >> ${HD_GROUND_BLEND_RECIPE_SHIFT + 2 * HD_GROUND_BLEND_RECIPE_BITS}u) &
        vec3<u32>(${HD_GROUND_BLEND_RECIPE_MASK}u);
    var weights = max(vec3<f32>(1.0 - barycentrics.x - barycentrics.y, barycentrics), vec3<f32>(0.0));
    weights /= weights.x + weights.y + weights.z;
    if (recipes.z == recipes.y) { weights.y += weights.z; weights.z = 0.0; }
    if (recipes.z == recipes.x) { weights.x += weights.z; weights.z = 0.0; }
    if (recipes.y == recipes.x) { weights.x += weights.y; weights.y = 0.0; }

    var ground: HdTerrainMaterial;
    let offset = abs(position.xz - scene.u_playerPos);
    let useNormal = hd.u_hdQuality.w > 0.5 && max(offset.x, offset.y) < 48.0;
    for (var corner = 0; corner < 3; corner++) {
        let weight = weights[corner];
        if (weight <= 0.0) { continue; }
        let recipe = recipes[corner];
        let resolved = select(recipe, hdWinterGroundRecipe(recipe), hdWinterGround(position, recipe));
        let index = 1024 + i32(resolved);
        let metadata = textureLoad(u_hdMaterials, vec2<i32>(index, 1), 0);
        let properties = textureLoad(u_hdMaterials, vec2<i32>(index, 0), 0);
        let scale = select(vec2<f32>(1.0), properties.zw, abs(properties.zw) > vec2<f32>(0.001));
        let samplePosition = position.xz / scale;
        let uv = hdOrganicGroundUv(samplePosition, recipe);
        let ux = hdOrganicGroundGradient(samplePosition, dx / scale, recipe);
        let uy = hdOrganicGroundGradient(samplePosition, dy / scale, recipe);
        // Missing albedo keeps the palette visible at exactly the same weight.
        var albedo = vec3<f32>(1.0);
        if (metadata.x != 0.0) {
            albedo = hdSampleTexture(metadata.x, uv, ux, uy).rgb;
            ground.specular += weight * properties.xy;
        }
        ground.color += weight * albedo * metadata.w;
        if (useNormal) {
            var sampledNormal = vec3<f32>(0.0, 0.0, 1.0);
            if (metadata.x != 0.0 && metadata.z > 0.0) {
                let texel = hdSampleTexture(metadata.z, uv, ux, uy).xyz;
                sampledNormal = vec3<f32>(texel.xy * 2.0 - 1.0, texel.z);
            }
            ground.normal += weight * sampledNormal;
        }
    }
    return ground;
}
`;

/** HD material lookup and texture replacement, including blended terrain with per-vertex weights. */
function materialSetup(world: boolean, shadow = false): string {
    const groundUv = world && !shadow;
    const index = groundUv
        ? `var hdMaterialIndex = i32(input.v_texId);
    let hdBaseGroundRecipe = select(0u, input.v_hdSurfaceMaterial & ${HD_GROUND_BLEND_RECIPE_MASK}u, hdIsGround);
    let hdTerrainBlend = hd.u_hdEnabled > 0.5 && hd.u_hdGroundOptions.x > 0.5 && hdIsGround &&
        (input.v_hdSurfaceMaterial & ${HD_GROUND_BLEND_MARKER}u) != 0u;
    let hdSnowyGround = hd.u_hdEnabled > 0.5 && hdWinterGround(input.v_hdPosition, hdBaseGroundRecipe);
    let hdGroundRecipe = select(hdBaseGroundRecipe, hdWinterGroundRecipe(hdBaseGroundRecipe), hdSnowyGround);
    if (input.v_texId == 0u && hdGroundRecipe > 0u) {
        hdMaterialIndex = 1024 + i32(hdGroundRecipe);
    }`
        : `var hdMaterialIndex = i32(input.v_texId);`;
    const scaledUv = "(hdSourceUv - 0.5) / hdScale + 0.5";
    const uv = groundUv
        ? `select(${scaledUv}, input.v_hdPosition.xz / hdScale, hdBaseGroundRecipe > 0u)`
        : scaledUv;
    // HdShader.ts's terrain block: worldUv materials (castle/red brick) map walls to world
    // space so masonry courses stay level and continuous across cache model faces. Without
    // this, wall textures follow the cache face UVs and come out rotated on some faces.
    const masonry = groundUv
        ? `
    let hdFaceDx = dpdx(input.v_hdPosition);
    let hdFaceDy = dpdy(input.v_hdPosition);
    if (hd.u_hdEnabled > 0.5 && !hdUseAuthoredUv && hdBaseGroundRecipe == 0u && (i32(hdMetadata.y) & 2) != 0) {
        let hdFace = abs(normalize(cross(hdFaceDx, hdFaceDy)));
        hdUv = select(
            vec2<f32>(select(input.v_hdPosition.x, input.v_hdPosition.z, hdFace.x > hdFace.z), -input.v_hdPosition.y) / hdScale,
            input.v_hdPosition.xz / hdScale,
            hdFace.y > 0.7,
        );
    }
`
        : "";
    return `
    let hdIsGround = ${groundUv ? "input.v_hdTerrain > 0.5" : "false"};
    ${index}
    var hdMaterial = vec4<f32>(0.0, 1.0, 1.0, 1.0);
    var hdMetadata = vec4<f32>(0.0, 0.0, 0.0, 1.0);
    let useHdTexture = select(hd.u_hdQuality.y, hd.u_hdQuality.z, hdIsGround) > 0.5;
    ${shadow ? "" : `let authored = hdAuthoredMaterial(${groundUv ? "select(input.v_hdSurfaceMaterial, 0u, hdIsGround)" : "input.v_hdAuthoredSlot"});`}
    if (authored.useTexture || authored.noTexture) {
        hdMaterialIndex = authored.index;
        hdMaterial = textureLoad(u_hdMaterials, vec2<i32>(hdMaterialIndex, 0), 0);
        hdMetadata = authored.metadata;
    } else if (hd.u_hdEnabled > 0.5 && hdMaterialIndex != 0 && (!hdIsGround || useHdTexture)) {
        let metadata = textureLoad(u_hdMaterials, vec2<i32>(hdMaterialIndex, 1), 0);
        if (useHdTexture || (i32(metadata.y) & 8) != 0) {
            hdMaterial = textureLoad(u_hdMaterials, vec2<i32>(hdMaterialIndex, 0), 0);
            hdMetadata = metadata;
        }
    }
    ${groundUv ? `if (!authored.useTexture && !authored.noTexture && hd.u_hdEnabled > 0.5 &&
        input.v_texId == 0u && !hdIsGround && input.v_texCoord.y == -1.0) {
        hdMetadata.y = 5.0;
    }` : ""}
    let hdUseAuthoredUv = authored.useTexture || authored.stockUv;
    var hdSourceUv = input.v_texCoord;
    if (hdUseAuthoredUv) {
        hdSourceUv = hdProjectAuthoredUv(authored, input.v_hdAuthoredUv, input.${shadow ? "v_hdAuthoredPosition" : world ? "v_worldPos" : "v_hdPosition"});
    }
    // The cache texture keeps the native U clamp unless the UVs are authored.
    let hdCacheUv = select(nativeTextureUv(input.v_texId, input.v_texCoord), hdSourceUv, hdUseAuthoredUv);
    let hdTextureId = select(select(input.v_texId, authored.stockLayer, authored.stockLayer != 0u), 0u, authored.noTexture);
    let hdLayer = hdMetadata.x;
    var hdScale = hdMaterial.zw;
    hdScale = mix(vec2<f32>(1.0), hdScale, vec2<f32>(
        select(0.0, 1.0, abs(hdScale.x) > 0.001),
        select(0.0, 1.0, abs(hdScale.y) > 0.001),
    ));
    var hdUv = ${uv};${masonry}
    ${groundUv ? `if (hd.u_hdEnabled > 0.5) { hdUv = hdOrganicGroundUv(hdUv, hdBaseGroundRecipe); }` : ""}
    let hdUvDx = ${shadow ? "vec2<f32>(0.0)" : "dpdx(hdUv)"};
    let hdUvDy = ${shadow ? "vec2<f32>(0.0)" : "dpdy(hdUv)"};
${shadow ? "" : `
    // Evaluate gradients before discard; distant fog then skips all texture and lighting work.
    let hdPositionDx = dpdx(input.v_hdPosition);
    let hdPositionDy = dpdy(input.v_hdPosition);
    ${groundUv ? `if (input.v_hdAreaPlane >= 0.0 && !hdAreaVisible(vec3<f32>(input.v_worldPos.xz, input.v_hdAreaPlane))) { discard; }` : ""}
    let hdDistanceFog = select(hdFogAmount(input.v_hdPosition), 0.0, ${groundUv ? "mapU.u_isWorldEntity" : "input.v_hdFogDisabled"} != 0u);
    if (hd.u_hdEnabled > 0.5 && hdDistanceFog >= 1.0) { discard; }
    if (hd.u_hdEnabled > 0.5 && hd.u_hdSky[0].w > 0.5 && input.v_fogAmount >= 1.0) { discard; }
`}
    var hdGroundNormal = vec3<f32>(0.0);
    ${groundUv ? `if (hdTerrainBlend && useHdTexture) {
        let ground = hdBlendTerrain(input.v_hdPosition, input.v_hdSurfaceMaterial, input.v_hdAuthoredUv,
            hdPositionDx.xz, hdPositionDy.xz);
        textureColor = vec4<f32>(ground.color, 1.0);
        hdMaterial = vec4<f32>(ground.specular, 1.0, 1.0);
        hdMetadata = vec4<f32>(0.0, 0.0, 0.0, 1.0);
        hdGroundNormal = ground.normal;
    } else` : ""} {
        ${shadow ? "" : `if (hd.u_hdSurfaceOptions.x > 0.5 && hdLayer != 0.0) {
            let displacement = textureLoad(u_hdMaterials, vec2<i32>(hdMaterialIndex, 2), 0).xy;
            hdUv = hdParallaxUv(hdUv, displacement, input.v_hdPosition, hdPositionDx, hdPositionDy, hdUvDx, hdUvDy);
        }`}
        if (hdLayer != 0.0) {
            textureColor = hdSampleTexture(hdLayer, hdUv, hdUvDx, hdUvDy);
        } else {
            textureColor = sampleModelTexture(hdTextureId, hdCacheUv);
        }
    }
    ${shadow ? "" : `
    // A filtered fringe must not write depth in front of a thicker part of the canopy.
    if (hdLayer != 0.0 && input.v_color.a >= 1.0 && (i32(hdMetadata.y) & ${HD_MATERIAL_ALPHA_CUTOUT}) != 0) {
        if (textureColor.a < 0.5) { discard; }
        textureColor.a = 1.0;
    }`}
`;
}

// Like 117 HD, replace baked directional shading on textured faces with neutral brightness.
// Otherwise brick walls are lit twice and lose detail.
const PALETTE = `
    if (hd.u_hdEnabled > 0.5 && (hdLayer != 0.0 || authored.useTexture) && input.v_texId != 0u) {
        paletteColor = vec3<f32>(90.0 / 127.0);
    }
    if (authored.overrideBaseColor) { paletteColor = vec3<f32>(1.0); }
`;

const AUTHORED_TEXTURE_SLOTS = {
    materialAttribute: true,
    textureId: "hdTextureId",
    textureUv: "hdCacheUv",
    textureAlpha: "hdAuthoredAlpha(authored, textureColor.a, input.v_color.a)",
    // The cache cutoff would erase most of the opacity in authored droplets.
    transparentAlphaTest: "select((hdTextureId == 0u && alpha < 0.01) || textureColor.a < input.v_alphaCutOff, " +
        "alpha <= 0.0, authored.useTexture && hdLayer != 0.0)",
    opaqueAlphaTest: "authored.useTexture && textureColor.a < 0.5",
    animateTexture: "hdLayer == 0.0",
};

const HD_WATER_REFLECTIONS_WGSL = `
fn hdWaterColor(fallback: vec3<f32>, value: f32) -> vec3<f32> {
    let tint = hd.u_hdSurfaceEnvironment[0];
    if (tint.w <= 0.0) { return fallback; }
    var scaled = tint.rgb * value;
    if (tint.w < 1.0) {
        let linearFallback = select(fallback / 12.92, pow((fallback + 0.055) / 1.055, vec3<f32>(2.4)),
            fallback > vec3<f32>(0.04045));
        scaled += linearFallback * (1.0 - tint.w);
    }
    return select(scaled * 12.92, 1.055 * pow(scaled, vec3<f32>(1.0 / 2.4)) - 0.055, scaled > vec3<f32>(0.0031308));
}

fn hdWaterSpecular(viewDir: vec3<f32>, normals: vec3<f32>, gloss: f32, strength: f32,
    fallbackDirection: vec3<f32>, fallbackColor: vec3<f32>) -> vec3<f32> {
    if (hd.u_hdSurfaceOptions.z <= 0.5) { return vec3<f32>(0.0); }
    let sun = hd.u_hdSky[0];
    if (abs(sun.w) <= 0.5) {
        return fallbackColor * waterSpecular(viewDir, reflect(-fallbackDirection, normals), gloss, strength);
    }
    let moon = hd.u_hdSky[1];
    let sunDirection = sun.xyz * vec3<f32>(1.0, -1.0, 1.0);
    let moonDirection = moon.xyz * vec3<f32>(1.0, -1.0, 1.0);
    let sunVisibility = smoothstep(0.0, 0.05, sun.y);
    let moonVisibility = smoothstep(0.0, 0.05, moon.y) * hd.u_hdSky[5].w * moon.w;
    let encode = vec3<f32>(1.0 / 2.2);
    let sunColor = pow(max(hd.u_hdSky[4].rgb, vec3<f32>(0.0)), encode);
    let moonColor = pow(max(hd.u_hdSky[5].rgb, vec3<f32>(0.0)), encode) * 0.28;
    let sunHighlight = waterSpecular(viewDir, reflect(-sunDirection, normals), gloss, strength);
    let moonHighlight = waterSpecular(viewDir, reflect(-moonDirection, normals), gloss, strength);
    return sunColor * sunVisibility * sunHighlight + moonColor * moonVisibility * moonHighlight;
}
`;

/**
 * hdShade plus HD fog; `skip` is a WGSL bool for surfaces that keep their own shading.
 * The extended pipeline writes the linear HDR target the tonemap pass consumes, so every
 * path leaves `surface` and `fogColor` linear (hdShade already returns linear HDR).
 */
function shade(skip: string, wireframe: boolean): string {
    return `
    ${wireframe ? "let hdEdgeWidth = max(fwidth(input.v_hdTriangleCorner) * 0.8, vec3<f32>(0.000001));" : ""}
    if (hd.u_hdEnabled > 0.5) {
        if (!(${skip})) {
            if (input.v_hdVoidDensity > 0.0) {
                let useNormal = dot(input.v_hdNormal, input.v_hdNormal) > 1e-8 && hd.u_hdExtraOptions.z <= 0.5;
                let normal = select(cross(hdPositionDx, hdPositionDy), input.v_hdNormal, useNormal);
                let viewDir = normalize(hd.u_hdInverseView[3].xyz - input.v_hdPosition);
                surface = hdVoidSurface(input.v_hdPosition, normal, viewDir, hdPositionDx, hdPositionDy, input.v_hdVoidDensity, scene.u_currentTime);
            } else {
                if (hd.u_hdExtraOptions.x > 0.5) { surface = hdVanillaBanding(surface); }
                surface = hdShade(surface * hdMetadata.w, input.v_hdPosition, input.v_hdNormal, hdMaterial, hdMetadata, hdUv, front_facing,
                    input.position.xy, hdPositionDx, hdPositionDy, hdUvDx, hdUvDy, hdGroundNormal);
            }
        } else {
            // Floor water keeps its own shading: bring it into the same linear space.
            surface = pow(max(surface, vec3<f32>(0.0)), vec3<f32>(2.2));
        }
        ${wireframe ? `let edge = smoothstep(vec3<f32>(0.0), hdEdgeWidth, input.v_hdTriangleCorner);
        surface *= min(min(edge.x, edge.y), edge.z);` : ""}
        let groundFog = smoothstep(0.0, 1.0, (input.v_hdPosition.y - hd.u_hdGroundFog.x) / min(-0.001, hd.u_hdGroundFog.y - hd.u_hdGroundFog.x)) *
            hd.u_hdGroundFog.z * sceneFogHeight(input.v_hdPosition.y);
        fog = 1.0 - (1.0 - max(fog, hdDistanceFog)) * (1.0 - clamp(groundFog, 0.0, 1.0));
        fogColor = mix(hd.u_hdFogColor.rgb, vec3<f32>(0.25), min(hd.u_hdSky[11].w, 1.0));
        if (hd.u_hdFogColor.w <= 0.5 && fog > 0.0001 && hd.u_hdSky[0].w > 0.5) {
            let ray = normalize(input.v_hdPosition - hd.u_hdInverseView[3].xyz);
            let skyVisibility = smoothstep(0.85, 1.0, fog);
            fogColor = hdSkyColor(hd.u_hdSky, ray, skyVisibility);
        }
        // Low-lying mist settles over everything in the hollow, floor water included.
        surface = mix(surface, hd.u_hdFogColor.rgb, hdMistAmount(input.v_hdPosition));
    }
`;
}

/**
 * Shadow map depth: HdShader.ts's u_hdShadowPass blocks. Opaque faces only test vertex alpha;
 * the alpha pass keeps cutouts through the (HD-replaced, animated) texture alpha.
 */
function depth(alpha: boolean): string {
    const body = `
    let detailed = hd.u_hdGroundFog.w <= 0.5;
    let authored = hdAuthoredMaterial(select(0u, input.v_hdAuthoredSlot, detailed));
    let hdPreserveShadowAlpha = authored.useTexture || (authored.stockUv && input.v_texId != 0u);
    if (!detailed || (!hdPreserveShadowAlpha${alpha ? " && input.v_texId == 0u" : ""})) {
        if (!hdCastsShadow(input.v_color.a, input.position.xy)) {
            discard;
        }
        return;
    }
    var textureColor = vec4<f32>(1.0);
${materialSetup(false, true)}
    var alpha = ${AUTHORED_TEXTURE_SLOTS.textureAlpha};
    let material = getMaterial(hdTextureId);
    let frameCount = max(material.frameCount, 1);
    if (hdTextureId != 0u && frameCount > 1 && hdLayer == 0.0) {
        let frameSpeed = f32(max(material.animSpeed, 1));
        let frameT = glslMod(scene.u_currentTime * frameSpeed, f32(frameCount));
        let frame0 = floor(frameT);
        let frame1 = glslMod(frame0 + 1.0, f32(frameCount));
        let tMix = fract(frameT);
        let tex0 = textureSampleLevel(u_textures, u_sampler, hdCacheUv, i32(f32(hdTextureId) + frame0), 0.0).bgra;
        let tex1 = textureSampleLevel(u_textures, u_sampler, hdCacheUv, i32(f32(hdTextureId) + frame1), 0.0).bgra;
        textureColor = mix(tex0, tex1, tMix);
        alpha = ${AUTHORED_TEXTURE_SLOTS.textureAlpha};
    }
    if (!hdCastsShadow(alpha, input.position.xy)) {
        discard;
    }
`;
    return `
fn sceneDepthPosition(viewPos: vec4<f32>) -> vec4<f32> {
    let clip = hd.u_hdShadowMatrix * vec4<f32>((hd.u_hdInverseView * viewPos).xyz, 1.0);
    // gl-matrix clip coords are GL-style (z in [-w, w]); WebGPU wants [0, w].
    return vec4<f32>(clip.x, clip.y, (clip.z + clip.w) * 0.5, clip.w);
}

@fragment
fn fs_depth(input: DepthVertexOutput) {
    if (input.v_hdAreaDepth.z >= 0.0 && !hdAreaVisible(vec3<f32>(input.v_hdAreaDepth.xy, round(input.v_hdAreaDepth.z)))) { discard; }
    if (input.v_terrain != 0u && hd.u_hdShadowFeatures.z < 0.5) { discard; }
    ${body}
}
`;
}

export function createHdSceneShaders(wireframe = HD_WIREFRAME): WebGPUSceneShaders {
    const corners = `let hdCorner = vertex_index % 3u;
    out.v_hdTriangleCorner = vec3<f32>(select(0.0, 1.0, hdCorner == 0u), select(0.0, 1.0, hdCorner == 1u), select(0.0, 1.0, hdCorner == 2u));`;
    return {
    shadowRoofLimit: "select(mapU.u_roofPlaneLimit, 3.0, hd.u_hdShadowFeatures.w > 0.5)",
    world: {
        declarations: HD_BINDINGS_WGSL + TERRAIN_WGSL + HD_LIGHTING_WGSL + HD_GROUND_BLEND_WGSL + HD_WATER_REFLECTIONS_WGSL +
            HD_MODEL_COLOR_WGSL + HD_TZHAAR_COLOR_WGSL + HD_WIND_WGSL + HD_VOID_WGSL + AUTHORED_MATERIAL_WGSL,
        ...AUTHORED_TEXTURE_SLOTS,
        deformPosition: `
    if (hd.u_hdEnabled > 0.5 && mapU.u_isWorldEntity == 0u) {
        var windVertex = vertex.pos;
        var origin = modelInfo.tilePos / 128.0 + mapU.u_mapPos * 64.0;
        if ((drawInfo.g & ${WEATHER_MERGED_CANOPY}u) != 0u) {
            origin = localPos.xz;
            let floorHeight = getHeightInterp((origin - mapU.u_mapPos * 64.0) * 128.0, modelInfo.plane);
            windVertex = vec3<f32>(0.0, min(0.0, localPos.y * 128.0 + floorHeight), 0.0);
        }
        windOffset += hdWindDisplacement(localPos, windVertex, origin, drawInfo.gb, modelInfo.plane);
    }
`,
        varyings: `
    @location(2) v_hdAuthoredUv: vec2<f32>,
    @location(8) v_hdPosition: vec3<f32>,
    @location(9) v_hdNormal: vec3<f32>,
    @location(10) @interpolate(flat) v_hdSurfaceMaterial: u32,
    @location(11) @interpolate(flat) v_hdTerrain: f32,
    ${wireframe ? "@location(12) v_hdTriangleCorner: vec3<f32>," : ""}
    @location(13) @interpolate(flat) v_hdAreaPlane: f32,
    @location(14) @interpolate(flat) v_hdVoidDensity: f32,`,
        vertexIndex: wireframe,
        vertex: `
    ${wireframe ? corners : ""}
    out.v_hdTerrain = select(0.0, 1.0, modelInfo.contourGround == 3.0);
    out.v_hdVoidDensity = hdVoidDensity(vertex.textureId, (drawInfo.g & ${HD_VOID_LOC_FLAG}u) != 0u, false);
    out.v_hdAreaPlane = -1.0;
    if (mapU.u_isWorldEntity == 0u && hd.u_hdArea[0].x > 0.0) {
        if (all(modelInfo.tilePos == vec2<f32>(0.0))) {
            out.v_hdAreaPlane = f32(modelInfo.plane);
        } else if (!hdAreaVisible(vec3<f32>(mapU.u_mapPos * 64.0 + modelInfo.tilePos / 128.0, f32(modelInfo.plane)))) {
            out.position = vec4<f32>(0.0);
        }
    }
    var groundRecipe = 0u;
    if (out.v_hdTerrain > 0.5 && vertex.textureId == 0u) {
        groundRecipe = u32(max(round(-vertex.texCoord.x * 64.0), 0.0));
    }
    out.v_hdSurfaceMaterial = select(a_hdMaterial >> 22u, groundRecipe, out.v_hdTerrain > 0.5);
    out.v_hdAuthoredUv = hdDecodeAuthoredUv(a_hdMaterial);
    if (hd.u_hdEnabled > 0.5 && out.v_hdTerrain > 0.5 && vertex.textureId == 0u &&
        (a_hdMaterial & ${HD_GROUND_BLEND_MARKER}u) != 0u) {
        out.v_hdSurfaceMaterial |= a_hdMaterial & ~${HD_GROUND_BLEND_HSL_MASK}u;
        let corner = u32(vertex.texCoord.y);
        out.v_hdAuthoredUv = vec2<f32>(select(0.0, 1.0, corner == 1u), select(0.0, 1.0, corner == 2u));
        if (hd.u_hdGroundOptions.y > 0.5) {
            let recipe = (a_hdMaterial >> (${HD_GROUND_BLEND_RECIPE_SHIFT}u +
                corner * ${HD_GROUND_BLEND_RECIPE_BITS}u)) & ${HD_GROUND_BLEND_RECIPE_MASK}u;
            let hsl = i32(a_hdMaterial & ${HD_GROUND_BLEND_HSL_MASK}u);
            var color = hslToRgb(applyHslOverride(hsl, scene.u_sceneHslOverride), scene.u_brightness);
            if (hdWinterGround(localPos, recipe)) {
                color = hdWinterGroundPalette(color, recipe == ${HdGroundMaterial.SAND}u);
            }
            out.v_color = vec4<f32>(color, vertex.color.a);
        }
    }
    out.v_hdNormal = vec3<f32>(0.0);
    if (hd.u_hdEnabled > 0.5 && out.v_hdTerrain < 0.5) {
        let packedColor = hdModelColorData(a_vertex);
        let tzHaar = hdHasTzHaarColor(a_vertex, packedColor);
        if (tzHaar || hdHasModelColor(a_vertex)) {
            let data = select(packedColor, hdTzHaarModelColor(packedColor), tzHaar);
            out.v_texCoord = vec2<f32>(0.0, select(0.0, -1.0, (data & ${HD_LIGHT_SOURCE_FACE}u) != 0u));
            let settings = i32(hd.u_hdDirectional.w);
            let vanillaShading = (settings & 3) == ${HD_SHADING_MODES.VANILLA};
            let matchGround = hd.u_hdGroundOptions.z > 0.5 && (drawInfo.g & 0x8000u) != 0u &&
                (a_vertex.x & 0x600u) == 0u && ((drawInfo.g & 0x4000u) == 0u || hd.u_hdExtraOptions.y > 0.5);
            let reskin = tzHaar && hd.u_hdGroundOptions.w > 0.5;
            if (matchGround || reskin || !vanillaShading) {
                let baked = i32((a_vertex.y >> 15u) & 0xffffu);
                var hsl = select(select(hdModelHsl(data, baked, settings), baked, vanillaShading), i32(drawInfo.a), matchGround);
                if (reskin) { hsl = hdTzHaarHsl(packedColor, hsl); }
                let color = hslToRgb(applyHslOverride(hsl, scene.u_sceneHslOverride), scene.u_brightness);
                out.v_color = vec4<f32>(color, vertex.color.a);
            }
        }
    }
    if (hd.u_hdEnabled > 0.5 && out.v_hdTerrain > 0.5) {
        out.v_hdNormal = hdTerrainNormal(localPos.xz - mapU.u_mapPos * 64.0, modelInfo.plane);
    }
    out.v_hdPosition = select(vec3<f32>(0.0), (hd.u_hdInverseView * viewPos).xyz, hd.u_hdEnabled > 0.5);
    if (hd.u_hdEnabled > 0.5 && out.v_hdTerrain < 0.5 &&
        (hdHideLoc(drawInfo.g) || hdHideModelFace(a_vertex, 0u, i32(hd.u_hdDirectional.w), false))) {
        out.position = vec4<f32>(0.0);
    }
`,
        depthVaryings: AREA_DEPTH_VARYING + AUTHORED_DEPTH_VARYINGS,
        depthVertex: `
    out.v_hdAuthoredSlot = select(a_hdMaterial >> 22u, 0u, out.v_terrain != 0u);
    out.v_hdAuthoredUv = hdDecodeAuthoredUv(a_hdMaterial);
    out.v_hdAuthoredPosition = localPos;
    out.v_hdAreaDepth = vec3<f32>(0.0, 0.0, -1.0);
    if (hd.u_hdEnabled > 0.5 && out.v_terrain == 0u &&
        (hdHideLoc(drawInfo.g) || hdHideModelFace(a_vertex, 0u, i32(hd.u_hdDirectional.w), true))) {
        out.position = vec4<f32>(0.0);
    }
    if (mapU.u_isWorldEntity == 0u && hd.u_hdArea[0].x > 0.0) {
        if (all(modelInfo.tilePos == vec2<f32>(0.0))) {
            out.v_hdAreaDepth = vec3<f32>(localPos.xz, f32(modelInfo.plane));
        } else if (!hdAreaVisible(vec3<f32>(mapU.u_mapPos * 64.0 + modelInfo.tilePos / 128.0, f32(modelInfo.plane)))) {
            out.position = vec4<f32>(0.0);
        }
    }
`,
        textureSample: materialSetup(true),
        palette: PALETTE + `
    if (hdSnowyGround && !(hdTerrainBlend && hd.u_hdGroundOptions.y > 0.5)) {
        paletteColor = hdWinterGroundPalette(paletteColor, hdBaseGroundRecipe == ${HdGroundMaterial.SAND}u);
    }`,
        // Floor water is 117 HD's: core leaves it off, HD turns it on with the toggle.
        floorWater: "hd.u_hdEnabled > 0.5 && !authored.useTexture",
        waterCaustics: "hd.u_hdSurfaceOptions.y > 0.5 && hd.u_hdSurfaceEnvironment[1].w > 0.0",
        waterSkyColor: "hdWaterColor(select(scene.u_skyColor.rgb, vec3<f32>(185.0, 214.0, 255.0) / 255.0, hd.u_hdExtraOptions.w > 0.5), 1.0)",
        waterReflectionColor: "hdWaterColor",
        waterCausticsGain: "hd.u_hdSurfaceEnvironment[1].rgb * hd.u_hdSurfaceEnvironment[1].w",
        waterUnderglow: "hd.u_hdSurfaceEnvironment[2].rgb * (hd.u_hdSurfaceEnvironment[2].w * max(normals.y, 0.0))",
        waterLightning: "vec3<f32>(max(downDotNormals, 0.0) * hd.u_hdSky[11].w)",
        waterSpecular: "hdWaterSpecular(viewDir, normals, material.waterSpecularGloss, material.waterSpecularStrength, WATER_LIGHT_DIR, dirLightColor)",
        shade: shade("isFloorWater", wireframe),
    },
    actor: {
        declarations: HD_BINDINGS_WGSL + HD_LIGHTING_WGSL + HD_MODEL_COLOR_WGSL + ACTOR_WGSL + HD_VOID_WGSL + AUTHORED_MATERIAL_WGSL,
        ...AUTHORED_TEXTURE_SLOTS,
        varyings: `
    @location(5) v_hdPosition: vec3<f32>,
    @location(6) v_hdNormal: vec3<f32>,
    @location(7) @interpolate(flat) v_hdFogDisabled: u32,
    @location(8) @interpolate(flat) v_hdVoidDensity: f32,
    ${wireframe ? "@location(9) v_hdTriangleCorner: vec3<f32>," : ""}
    @location(10) @interpolate(flat) v_hdAuthoredSlot: u32,
    @location(11) v_hdAuthoredUv: vec2<f32>,`,
        vertexIndex: wireframe,
        vertex: `
    ${wireframe ? corners : ""}
    ${AREA_ACTOR_CLIP}
    out.v_hdAuthoredSlot = a_hdMaterial >> 22u;
    out.v_hdAuthoredUv = hdDecodeAuthoredUv(a_hdMaterial);
    out.v_hdVoidDensity = hdVoidDensity(vertex.textureId, (extraWord & 1u) != 0u,
        vertex.textureId == 0u && (a_vertex.x & 0x600u) == ${HD_VOID_FACE_UV_TAG}u);
    out.v_color = vec4<f32>(hdActorColor(vertex, actorHslOverride, extraWord, a_vertex.xyz), vertex.color.a);
    if (hd.u_hdEnabled > 0.5 && hdHideModelFace(a_vertex.xyz, a_positionFraction, i32(hd.u_hdDirectional.w), false)) {
        out.position = vec4<f32>(0.0);
    }
    out.v_hdPosition = select(vec3<f32>(0.0), (hd.u_hdInverseView * viewPos).xyz, hd.u_hdEnabled > 0.5);
    out.v_hdFogDisabled = actorU.u_isWorldEntity;
    out.v_hdNormal = vec3<f32>(0.0);
    if (hd.u_hdEnabled > 0.5 && (extraWord >> 16u) >= ${FIRST_PACKED_ACTOR_NORMAL}u) {
        out.v_hdNormal = hdActorWorldNormal(poseLinear * hdActorNormal(extraWord), actorRotation);
    }
`,
        depthVaryings: AREA_DEPTH_VARYING + AUTHORED_DEPTH_VARYINGS,
        depthVertex: `
    out.v_hdAuthoredSlot = a_hdMaterial >> 22u;
    out.v_hdAuthoredUv = hdDecodeAuthoredUv(a_hdMaterial);
    out.v_hdAuthoredPosition = (hd.u_hdInverseView * viewPos).xyz;
    out.v_hdAreaDepth = vec3<f32>(0.0, 0.0, -1.0);
    if (hdHideModelFace(a_vertex.xyz, a_positionFraction, i32(hd.u_hdDirectional.w), true)) {
        out.position = vec4<f32>(0.0);
    }
    ${AREA_ACTOR_CLIP}
`,
        textureSample: materialSetup(false),
        palette: PALETTE,
        shade: shade("false", wireframe),
    },
    depth,
    };
}

export const HD_SCENE_SHADERS = createHdSceneShaders();
