import { FIRST_PACKED_ACTOR_NORMAL } from "../../../render/buffer/ActorNormals";
import type { ProgramSource } from "../../../render/shaders/ShaderUtil";
import { HD_LOC_HIDDEN, HD_LOC_HIDE_EXCEPT_WINTER } from "./HdFaceOverrides";
import { HD_WIREFRAME } from "./HdWireframe";
import { HD_SKY_GLSL } from "./hdSkyShader";
import { HD_SHADOW_FILTER_GLSL } from "./hdShadowFilter";
import {
    HD_AUTHORED_BASE_COLOR, HD_AUTHORED_CACHE_LAYER_MASK, HD_AUTHORED_CACHE_LAYER_SHIFT, HD_AUTHORED_FORCE,
    HD_AUTHORED_LOOKUP_OFFSET, HD_AUTHORED_METADATA_ONLY, HD_AUTHORED_NONE, HD_AUTHORED_STOCK_UV, HD_MATERIAL_ALPHA_CUTOUT,
} from "./HdAuthoredMaterialLayout";
import {
    HD_GROUND_BLEND_HSL_MASK, HD_GROUND_BLEND_MARKER, HD_GROUND_BLEND_RECIPE_BITS,
    HD_GROUND_BLEND_RECIPE_MASK, HD_GROUND_BLEND_RECIPE_SHIFT,
} from "./HdGroundBlend";
import { HdGroundMaterial } from "./HdGroundMaterials";
import { WEATHER_MERGED_CANOPY } from "../realweather/WeatherCanopy";
import { HD_WIND_GLSL } from "./hdWindShader";
import { HD_LIGHT_SOURCE_FACE, HD_MODEL_COLOR_GLSL, HD_SHADING_MODES } from "./HdModelShading";
import { HD_TZHAAR_COLOR_GLSL } from "./HdTzHaarReskin";
import { HD_SURFACE_ENVIRONMENT_VECTORS } from "./HdSurfaceEnvironment";
import { HD_AREA_UNIFORM_VECTORS } from "./HdSceneArea";
import { HD_VOID_FACE_UV_TAG, HD_VOID_LOC_FLAG } from "./HdVoidMaterial";
import { HD_VOID_GLSL, HD_VOID_VERTEX_GLSL } from "./hdVoidShader";

const HD_AREA_GLSL = `
uniform vec4 u_hdArea[${HD_AREA_UNIFORM_VECTORS}];
bool hdAreaVisible(vec3 tile) {
    int count = int(u_hdArea[0].x);
    if (count == 0) return true;
    for (int i = 0; i < count; i++) {
        vec4 b = u_hdArea[i * 2 + 1];
        vec2 p = u_hdArea[i * 2 + 2].xy;
        if (all(greaterThanEqual(tile.xy, b.xy)) && all(lessThan(tile.xy, b.zw)) &&
            tile.z >= p.x && tile.z <= p.y) return true;
    }
    return false;
}`;

// Default winter grass/dirt/sand rules from upstream tile_overrides.json. The
// renderer's compact ground recipes are only used for mainland terrain here.
const HD_WINTER_GROUND_GLSL = `
uniform bool u_hdWinterTheme;
bool hdWinterGround(vec3 position, uint recipe) {
    return u_hdWinterTheme && recipe >= ${HdGroundMaterial.GRASS}u && recipe <= ${HdGroundMaterial.SAND}u &&
        position.x >= 960.0 && position.x < 4032.0 && position.z >= 2048.0 && position.z < 4224.0;
}
uint hdWinterGroundRecipe(uint recipe) {
    if (recipe == ${HdGroundMaterial.GRASS}u) return ${HdGroundMaterial.SNOW}u;
    if (recipe == ${HdGroundMaterial.DIRT}u) return ${HdGroundMaterial.SNOW_DRIFT}u;
    return recipe;
}
vec3 hdWinterGroundPalette(vec3 palette, bool sand) {
    float lightness = (min(min(palette.r, palette.g), palette.b) + max(max(palette.r, palette.g), palette.b)) * 0.5;
    vec3 snowy = vec3(min(70.0 / 127.0, lightness + 40.0 / 127.0));
    return sand ? snowy + vec3(0.034, 0.015, -0.034) : snowy;
}
`;

const HD_GROUND_BLEND_GLSL = `
uniform vec4 u_hdGroundOptions;

vec2 hdOrganicGroundUv(vec2 uv, uint recipe) {
    if (recipe >= ${HdGroundMaterial.GRASS}u && recipe <= ${HdGroundMaterial.ROCK}u) {
        // World-stable variation breaks the one-tile repeat on organic ground.
        uv += 0.3 * sin(vec2(dot(uv, vec2(0.37, 0.61)), dot(uv, vec2(-0.53, 0.29))));
    }
    return uv;
}

vec2 hdOrganicGroundGradient(vec2 uv, vec2 gradient, uint recipe) {
    if (recipe >= ${HdGroundMaterial.GRASS}u && recipe <= ${HdGroundMaterial.ROCK}u) {
        vec2 phase = vec2(dot(uv, vec2(0.37, 0.61)), dot(uv, vec2(-0.53, 0.29)));
        return gradient + 0.3 * cos(phase) *
            vec2(dot(gradient, vec2(0.37, 0.61)), dot(gradient, vec2(-0.53, 0.29)));
    }
    return gradient;
}

// Different triangles can carry different third recipes, but their shared edge
// interpolates the same two endpoints. All material channels use those weights.
void hdBlendTerrain(vec3 position, highp uint packedRecipes, vec2 barycentrics, vec2 dx, vec2 dy, float fog,
    out vec4 color, out vec4 material, out vec3 groundNormal) {
    uvec3 recipes = uvec3(packedRecipes >> ${HD_GROUND_BLEND_RECIPE_SHIFT}u,
        packedRecipes >> ${HD_GROUND_BLEND_RECIPE_SHIFT + HD_GROUND_BLEND_RECIPE_BITS}u,
        packedRecipes >> ${HD_GROUND_BLEND_RECIPE_SHIFT + 2 * HD_GROUND_BLEND_RECIPE_BITS}u) &
        uvec3(${HD_GROUND_BLEND_RECIPE_MASK}u);
    vec3 weights = max(vec3(1.0 - barycentrics.x - barycentrics.y, barycentrics), vec3(0.0));
    weights /= weights.x + weights.y + weights.z;
    if (recipes.z == recipes.y) { weights.y += weights.z; weights.z = 0.0; }
    if (recipes.z == recipes.x) { weights.x += weights.z; weights.z = 0.0; }
    if (recipes.y == recipes.x) { weights.x += weights.y; weights.y = 0.0; }

    color = vec4(0.0, 0.0, 0.0, 1.0);
    material = vec4(0.0, 0.0, 1.0, 1.0);
    groundNormal = vec3(0.0);
    vec2 offset = abs(position.xz - u_playerPos);
    bool useNormal = u_hdMaterialFeatures.z > 0.5 && max(offset.x, offset.y) < 48.0;
    float fogBias = exp2(2.0 * fog);
    for (int corner = 0; corner < 3; ++corner) {
        float weight = weights[corner];
        if (weight <= 0.0) continue;
        uint recipe = recipes[corner];
        uint resolved = hdWinterGround(position, recipe) ? hdWinterGroundRecipe(recipe) : recipe;
        int index = 1024 + int(resolved);
        vec4 metadata = texelFetch(u_hdMaterials, ivec2(index, 1), 0);
        vec4 properties = texelFetch(u_hdMaterials, ivec2(index, 0), 0);
        vec2 scale = mix(vec2(1.0), properties.zw, greaterThan(abs(properties.zw), vec2(0.001)));
        vec2 samplePosition = position.xz / scale;
        vec2 uv = hdOrganicGroundUv(samplePosition, recipe);
        vec2 ux = hdOrganicGroundGradient(samplePosition, dx / scale, recipe);
        vec2 uy = hdOrganicGroundGradient(samplePosition, dy / scale, recipe);
        // Missing albedo keeps the palette visible at exactly the same weight.
        vec3 albedo = vec3(1.0);
        if (metadata.x < 0.0) albedo = textureGrad(u_hdDetailTextures, vec3(uv, -metadata.x), ux * fogBias, uy * fogBias).rgb;
        if (metadata.x > 0.0) albedo = textureGrad(u_hdTextures, vec3(uv, metadata.x), ux * fogBias, uy * fogBias).rgb;
        color.rgb += weight * albedo * metadata.w;
        if (metadata.x != 0.0) material.xy += weight * properties.xy;
        if (useNormal) {
            vec3 sampledNormal = vec3(0.0, 0.0, 1.0);
            if (metadata.x != 0.0 && metadata.z > 0.0) {
                sampledNormal = textureGrad(u_hdTextures, vec3(uv, metadata.z), ux, uy).xyz;
                sampledNormal.xy = sampledNormal.xy * 2.0 - 1.0;
            }
            groundNormal += weight * sampledNormal;
        }
    }
}
`;

const HD_WATER_REFLECTIONS_GLSL = `
uniform vec3 u_hdWaterFeatures;

vec3 hdWaterColor(vec3 fallback, float value) {
    vec4 tint = u_hdSurfaceEnvironment[0];
    if (tint.w <= 0.0) return fallback;
    vec3 scaled = tint.rgb * value;
    if (tint.w < 1.0) {
        vec3 linearFallback = mix(fallback / 12.92, pow((fallback + 0.055) / 1.055, vec3(2.4)),
            greaterThan(fallback, vec3(0.04045)));
        scaled += linearFallback * (1.0 - tint.w);
    }
    return mix(scaled * 12.92, 1.055 * pow(scaled, vec3(1.0 / 2.4)) - 0.055, greaterThan(scaled, vec3(0.0031308)));
}

vec3 hdWaterSpecular(vec3 viewDir, vec3 normals, float gloss, float strength, vec3 fallbackColor) {
    if (u_hdWaterFeatures.y <= 0.5) return vec3(0.0);
    vec4 sun = u_hdSky[0];
    if (abs(sun.w) <= 0.5) {
        return fallbackColor * waterSpecular(viewDir, reflect(-WATER_LIGHT_DIR, normals), gloss, strength);
    }
    vec4 moon = u_hdSky[1];
    vec3 sunDirection = sun.xyz * vec3(1.0, -1.0, 1.0);
    vec3 moonDirection = moon.xyz * vec3(1.0, -1.0, 1.0);
    float sunVisibility = smoothstep(0.0, 0.05, sun.y);
    float moonVisibility = smoothstep(0.0, 0.05, moon.y) * u_hdSky[5].w * moon.w;
    vec3 encode = vec3(1.0 / 2.2);
    vec3 sunColor = pow(max(u_hdSky[4].rgb, vec3(0.0)), encode);
    vec3 moonColor = pow(max(u_hdSky[5].rgb, vec3(0.0)), encode) * 0.28;
    float sunHighlight = waterSpecular(viewDir, reflect(-sunDirection, normals), gloss, strength);
    float moonHighlight = waterSpecular(viewDir, reflect(-moonDirection, normals), gloss, strength);
    return sunColor * sunVisibility * sunHighlight + moonColor * moonVisibility * moonHighlight;
}
`;

/** Adapt the shared world programs (never UI shaders); also gates the floor water shading. */
export function createHdProgram([vertex, fragment]: ProgramSource, lighting: string, wireframe = HD_WIREFRAME): ProgramSource {
    if (vertex.lastIndexOf("}") < 0 || !vertex.includes("vec4 viewPos =") || !fragment.includes("void main()") ||
        !fragment.includes("    float banding =") || !fragment.includes("    vec3 finalRgb = mix(surface, u_skyColor.rgb, fog);")) {
        throw new Error("117 HD: unsupported scene shader");
    }
    const terrain = vertex.includes("CONTOUR_GROUND_NONE");
    const actorInfo = vertex.includes("struct PlayerInfo") ? "playerInfo" : vertex.includes("struct NpcInfo") ? "npcInfo" : undefined;
    const areaActorInfo = actorInfo ?? "projInfo";
    const worldEntity = vertex.includes("bool isWorldEntityDraw =") ? "int(isWorldEntityDraw)" : "0";
    vertex = vertex.replace("layout(location = 0) in uvec3 a_vertex;", `$&
layout(location = 4) in uint a_hdMaterial;`);
    if (actorInfo) vertex = vertex.replace("in uvec3 a_vertex;", "in uvec4 a_vertex;");
    const vertexEnd = vertex.lastIndexOf("}");
    vertex = vertex.slice(0, vertexEnd) + `
    v_hdTerrain = ${terrain ? "modelInfo.contourGround == 3.0 ? 1.0 : 0.0" : "0.0"};
    v_hdVoidDensity = u_hdEnabled ? hdVoidDensity(vertex.textureId,
        ${terrain ? `(drawInfo.g & ${HD_VOID_LOC_FLAG}u) != 0u` : actorInfo ? "(a_vertex.w & 1u) != 0u" : "false"},
        ${actorInfo ? `vertex.textureId == 0u && (a_vertex.x & 0x600u) == ${HD_VOID_FACE_UV_TAG}u` : "false"}) : 0.0;
    v_hdSurfaceMaterial = ${terrain ? `v_hdTerrain > 0.5
        ? (vertex.textureId == 0u ? uint(max(round(-vertex.texCoord.x * 64.0), 0.0)) : 0u)
        : a_hdMaterial >> 22u` : "a_hdMaterial >> 22u"};
    v_hdAuthoredUv = vec2(unpackFloat11(a_hdMaterial & 2047u), unpackFloat11((a_hdMaterial >> 11u) & 2047u));
    ${terrain ? `if (u_hdEnabled && v_hdTerrain > 0.5 && vertex.textureId == 0u &&
        (a_hdMaterial & ${HD_GROUND_BLEND_MARKER}u) != 0u) {
        v_hdSurfaceMaterial |= a_hdMaterial & ~${HD_GROUND_BLEND_HSL_MASK}u;
        uint corner = uint(vertex.texCoord.y);
        v_hdAuthoredUv = vec2(float(corner == 1u), float(corner == 2u));
        if (u_hdGroundOptions.y > 0.5) {
            uint recipe = (a_hdMaterial >> (${HD_GROUND_BLEND_RECIPE_SHIFT}u +
                corner * ${HD_GROUND_BLEND_RECIPE_BITS}u)) & ${HD_GROUND_BLEND_RECIPE_MASK}u;
            int hsl = int(a_hdMaterial & ${HD_GROUND_BLEND_HSL_MASK}u);
            vec3 color = hslToRgb(applyHslOverride(hsl, u_sceneHslOverride), u_brightness);
            v_color.rgb = hdWinterGround(localPos, recipe)
                ? hdWinterGroundPalette(color, recipe == ${HdGroundMaterial.SAND}u) : color;
        }
    }` : ""}
    v_hdNormal = ${terrain ? "u_hdEnabled && !u_hdShadowPass && v_hdTerrain > 0.5 ? hdTerrainNormal(localPos.xz - u_mapPos * 64.0, modelInfo.plane) : vec3(0.0)" : actorInfo ? `u_hdEnabled && !u_hdShadowPass && (a_vertex.w >> 16u) >= ${FIRST_PACKED_ACTOR_NORMAL}u ? mat3(u_hdInverseView * u_worldEntityTransform * u_viewMatrix) * (vec4(${actorInfo === "playerInfo" ? "skinNormal(hdActorNormal(a_vertex.w))" : "hdActorNormal(a_vertex.w)"}, 0.0) * rotationY(float(${actorInfo}.rotation) * RS_TO_RADIANS)).xyz : vec3(0.0)` : "vec3(0.0)"};
    ${terrain ? `if (u_hdEnabled && !u_hdShadowPass && v_hdTerrain < 0.5) {
        uint packedColor = hdModelColorData(a_vertex);
        bool tzHaar = hdHasTzHaarColor(a_vertex, packedColor);
        if (tzHaar || hdHasModelColor(a_vertex)) {
            uint data = tzHaar ? hdTzHaarModelColor(packedColor) : packedColor;
            v_texCoord = vec2(0.0, (data & ${HD_LIGHT_SOURCE_FACE}u) != 0u ? -1.0 : 0.0);
            bool matchGround = u_hdGroundOptions.z > 0.5 && (drawInfo.g & 0x8000u) != 0u &&
                (a_vertex.x & 0x600u) == 0u && ((drawInfo.g & 0x4000u) == 0u || u_hdWinterTheme);
            bool reskin = tzHaar && u_hdGroundOptions.w > 0.5;
            bool vanillaShading = (u_hdShadingMode & 3) == ${HD_SHADING_MODES.VANILLA};
            if (matchGround || reskin || !vanillaShading) {
                int baked = int((a_vertex.y >> 15u) & 0xffffu);
                int hsl = matchGround ? int(drawInfo.a) : vanillaShading ? baked : hdModelHsl(data, baked, u_hdShadingMode);
                if (reskin) hsl = hdTzHaarHsl(packedColor, hsl);
                v_color.rgb = hslToRgb(applyHslOverride(hsl, u_sceneHslOverride), u_brightness);
            }
        }
    }` : ""}
    ${actorInfo ? `if (u_hdEnabled && !u_hdShadowPass && (a_vertex.w >> 16u) != 0u &&
            (u_hdShadingMode & 3) != ${HD_SHADING_MODES.VANILLA}) {
        int hsl = int(a_vertex.w & 0xffffu);
        if ((u_hdShadingMode & 3) == ${HD_SHADING_MODES.DEFAULT}) {
            hsl = int((a_vertex.y >> 15u) & 0xffffu);
            if (!hdPreserveModelShading(a_vertex.xyz)) {
                if ((a_vertex.w >> 16u) >= ${FIRST_PACKED_ACTOR_NORMAL}u) {
                    hsl = hdUndoActorShading(hsl, hdActorNormal(a_vertex.w), u_hdShadingMode);
                } else if (hdHasModelColor(a_vertex.xyz)) {
                    hsl = hdModelHsl(hdModelColorData(a_vertex.xyz), hsl, u_hdShadingMode);
                }
            }
        }
        hsl = applyHslOverride(hsl, ${actorInfo}.hslOverride);
        hsl = applyHslOverride(hsl, u_sceneHslOverride);
        if (vertex.textureId == 0u) v_color.rgb = hslToRgb(hsl, u_brightness);
        else if ((u_hdShadingMode & 3) == ${HD_SHADING_MODES.DEFAULT}) v_color.rgb = vec3(90.0 / 127.0);
    }` : ""}
    ${wireframe ? `int hdCorner = gl_VertexID % 3;
    v_hdTriangleCorner = vec3(float(hdCorner == 0), float(hdCorner == 1), float(hdCorner == 2));` : ""}
    v_hdPosition = u_hdEnabled ? (u_hdInverseView * viewPos).xyz : vec3(0.0);
    v_hdWorldEntity = ${worldEntity};
    if (u_hdShadowPass) gl_Position = u_hdShadowMatrix * vec4(v_hdPosition, 1.0);
    if (u_hdEnabled && v_hdTerrain < 0.5 &&
        (${terrain ? "hdHideLoc(drawInfo.g) || " : ""}hdHideModelFace(a_vertex.xyz, ${terrain ? "0u" : "a_positionFraction"}, u_hdShadingMode, u_hdShadowPass))) {
        gl_Position = vec4(0.0);
    }
    v_hdAreaPlane = -1.0;
    if (u_hdEnabled && u_hdArea[0].x > 0.0 && v_hdWorldEntity == 0) {
        ${terrain ? `if (all(equal(modelInfo.tilePos, vec2(0.0)))) {
            // Terrain and merged scenery have positions baked into their vertices.
            v_hdAreaPlane = float(modelInfo.plane);
        } else if (!hdAreaVisible(vec3(u_mapPos * 64.0 + modelInfo.tilePos / 128.0, float(modelInfo.plane)))) {
            gl_Position = vec4(0.0);
        }` : `if (!hdAreaVisible(vec3(u_mapPos * 64.0 + ${areaActorInfo}.tilePos / 128.0, float(${areaActorInfo}.plane)))) gl_Position = vec4(0.0);`}
    }
` + vertex.slice(vertexEnd);
    vertex = vertex.replace("void main()", `
${wireframe ? "out vec3 v_hdTriangleCorner;" : ""}
out vec3 v_hdPosition;
out vec3 v_hdNormal;
flat out highp uint v_hdSurfaceMaterial;
out vec2 v_hdAuthoredUv;
flat out float v_hdTerrain;
flat out float v_hdVoidDensity;
flat out int v_hdWorldEntity;
flat out float v_hdAreaPlane;
uniform bool u_hdEnabled;
uniform mat4 u_hdInverseView;
uniform bool u_hdShadowPass;
uniform mat4 u_hdShadowMatrix;
${terrain ? `${HD_WIND_GLSL}${HD_TZHAAR_COLOR_GLSL}
uniform vec4 u_hdGroundOptions;
${HD_WINTER_GROUND_GLSL}
bool hdHideLoc(uint flags) {
    return (flags & ${HD_LOC_HIDDEN}u) != 0u && (!u_hdWinterTheme || (flags & ${HD_LOC_HIDE_EXCEPT_WINTER}u) == 0u);
}` : ""}
uniform highp int u_hdShadingMode;
${HD_VOID_VERTEX_GLSL}
${HD_MODEL_COLOR_GLSL}
${HD_AREA_GLSL}
${actorInfo ? `
vec3 hdActorNormal(uint data) {
    vec2 xy = (vec2(float((data >> 16u) & 255u), float(data >> 24u)) - 128.0) / 127.0;
    vec3 n = vec3(xy, 1.0 - abs(xy.x) - abs(xy.y));
    if (n.z < 0.0) n.xy = (1.0 - abs(n.yx)) * mix(vec2(-1.0), vec2(1.0), greaterThanEqual(n.xy, vec2(0.0)));
    return normalize(n);
}` : ""}
${terrain ? `
float hdHeight(ivec2 p, uint plane) {
    ivec2 size = textureSize(u_heightMap, 0).xy;
    p = clamp(p + u_sceneBorderSize, ivec2(0), size - 1);
    return float(texelFetch(u_heightMap, ivec3(p, int(plane)), 0).r) * 8.0;
}
vec3 hdCornerNormal(ivec2 p, uint plane) {
    return normalize(vec3(hdHeight(p - ivec2(1, 0), plane) - hdHeight(p + ivec2(1, 0), plane),
        -256.0, hdHeight(p - ivec2(0, 1), plane) - hdHeight(p + ivec2(0, 1), plane)));
}
vec3 hdTerrainNormal(vec2 position, uint plane) {
    ivec2 p = ivec2(floor(position));
    vec2 f = fract(position);
    // Most terrain vertices sit on corners: avoid fetching the other three
    // corner normals when their interpolation weights are zero.
    if (all(lessThan(f, vec2(0.00001)))) return hdCornerNormal(p, plane);
    return normalize(mix(mix(hdCornerNormal(p, plane), hdCornerNormal(p + ivec2(1, 0), plane), f.x),
        mix(hdCornerNormal(p + ivec2(0, 1), plane), hdCornerNormal(p + ivec2(1, 1), plane), f.x), f.y));
}` : ""}
void main()`);

    if (terrain) {
        const applyWind = "    localPos += clamp(windOffset, vec3(-2.0), vec3(2.0));";
        vertex = vertex.replace(applyWind, `
    if (u_hdEnabled && u_worldEntityTransform == mat4(1.0)) {
        vec3 windVertex = vertex.pos;
        vec2 origin = modelInfo.tilePos / 128.0 + u_mapPos * 64.0;
        if ((drawInfo.g & ${WEATHER_MERGED_CANOPY}u) != 0u) {
            origin = localPos.xz;
            float floorHeight = getHeightInterp((origin - u_mapPos * 64.0) * 128.0, modelInfo.plane);
            windVertex = vec3(0.0, min(0.0, localPos.y * 128.0 + floorHeight), 0.0);
        }
        windOffset += hdWindDisplacement(localPos, windVertex, origin, drawInfo.gb, modelInfo.plane);
    }
${applyWind}`);
    }
    fragment = fragment.replace("precision highp float;", `precision highp float;
precision highp int;
uniform bool u_hdWeatherLighting;
uniform vec4 u_hdSurfaceEnvironment[${HD_SURFACE_ENVIRONMENT_VECTORS}];`);
    const water = fragment.includes("bool isFloorWater = false;");
    if (water) {
        fragment = fragment.replace("vec3 shadeWater(", `
${HD_SKY_GLSL}
${HD_WATER_REFLECTIONS_GLSL}
vec3 shadeWater(`);
        fragment = fragment.replace(/vec3 lightReflectDir = reflect\(-WATER_LIGHT_DIR, normals\);\s*vec3 lightSpecularOut = dirLightColor \*\s*waterSpecular\(viewDir, lightReflectDir, mat.waterSpecularGloss, mat.waterSpecularStrength\);/,
            "vec3 lightSpecularOut = hdWaterSpecular(viewDir, normals, mat.waterSpecularGloss, mat.waterSpecularStrength, dirLightColor);");
        fragment = fragment.replace("* u_skyColor.rgb * WATER_SKY_LIGHT_STRENGTH;",
            "* hdWaterColor(u_hdWaterFeatures.z > 0.5 ? vec3(185.0, 214.0, 255.0) / 255.0 : u_skyColor.rgb, 1.0) * WATER_SKY_LIGHT_STRENGTH;");
        fragment = fragment.replace("mix(WATER_COLOR_DARK, WATER_COLOR_MID,",
            "mix(hdWaterColor(WATER_COLOR_DARK, 0.05), hdWaterColor(WATER_COLOR_MID, 0.45),");
        fragment = fragment.replace("mix(WATER_COLOR_MID, WATER_COLOR_LIGHT,",
            "mix(hdWaterColor(WATER_COLOR_MID, 0.45), hdWaterColor(WATER_COLOR_LIGHT, 0.8),");
        fragment = fragment.replace("lightSpecularOut + skyLightOut + surfaceColorOut;",
            `lightSpecularOut + skyLightOut + surfaceColorOut + vec3(max(downDotNormals, 0.0) * u_hdSky[11].w)
        + u_hdSurfaceEnvironment[2].rgb * (u_hdSurfaceEnvironment[2].w * max(normals.y, 0.0));`);
        fragment = fragment.replace("vec3 caustics = sampleCaustics(causticsFlow1, causticsFlow2, 0.005);",
            "vec3 caustics = u_hdWaterFeatures.x > 0.5 && u_hdSurfaceEnvironment[1].w > 0.0 ? sampleCaustics(causticsFlow1, causticsFlow2, 0.005) : vec3(0.0);");
        fragment = fragment.replace("caustics * WATER_DIR_LIGHT_STRENGTH",
            "caustics * (u_hdSurfaceEnvironment[1].rgb * u_hdSurfaceEnvironment[1].w) * WATER_DIR_LIGHT_STRENGTH");
    }
    const sceneLighting = lighting.replace("float hdShadow(", `${HD_SHADOW_FILTER_GLSL}\nfloat hdShadow(`);
    fragment = fragment.replace("void main()", sceneLighting + HD_AREA_GLSL + HD_VOID_GLSL +
        "\nflat in float v_hdAreaPlane;\nflat in float v_hdVoidDensity;\n" +
        (wireframe ? "in vec3 v_hdTriangleCorner;\n" : "") + (water ? "" : HD_SKY_GLSL) +
        (terrain ? HD_WINTER_GROUND_GLSL + HD_GROUND_BLEND_GLSL : "") + "\nin vec2 v_hdAuthoredUv;\nvoid main()");
    const mainStart = fragment.indexOf("void main()");
    const declarations = fragment.slice(0, mainStart);
    fragment = fragment.slice(mainStart);
    fragment = fragment.replace("void main() {", `void main() {
    vec3 hdPositionDx = dFdx(v_hdPosition), hdPositionDy = dFdy(v_hdPosition);
    ${terrain ? "if (v_hdAreaPlane >= 0.0 && !hdAreaVisible(vec3(v_worldPos.xz, v_hdAreaPlane))) discard;" : ""}
    // The shared vertex path leaves moving boat decks unfogged because they
    // use their own coordinates. Honour that exemption in the HD path too.
    float hdDistanceFog = u_hdEnabled && !u_hdShadowPass && v_hdWorldEntity == 0 ? hdFogAmount(v_hdPosition) : 0.0;
    // Fully obscured fragments contribute exactly the clear colour. Skip
    // texture/alpha/material work; nearer geometry still passes its depth test.
    if (hdDistanceFog >= 1.0) discard;
    if (u_hdEnabled && !u_hdShadowPass && !u_hdWeatherLighting && u_hdSky[0].w > 0.5 && v_fogAmount >= 1.0) discard;
    uint hdAuthoredSlot = ${terrain ? "v_hdTerrain > 0.5 ? 0u : " : ""}v_hdSurfaceMaterial;
    int hdAuthoredIndex = ${HD_AUTHORED_LOOKUP_OFFSET} + int(hdAuthoredSlot);
    vec4 hdAuthoredMetadata = u_hdEnabled && hdAuthoredSlot != 0u && !(u_hdShadowPass && u_hdFastShadows)
        ? texelFetch(u_hdMaterials, ivec2(hdAuthoredIndex, 1), 0) : vec4(0.0);
    int hdAuthoredFlags = int(hdAuthoredMetadata.y);
    bool hdStockUv = (hdAuthoredFlags & ${HD_AUTHORED_STOCK_UV}) != 0;
    bool hdAuthoredEnabled = u_hdMaterialFeatures.x > 0.5 || (hdAuthoredFlags & ${HD_AUTHORED_FORCE}) != 0;
    uint hdCacheLayer = hdAuthoredEnabled ? uint((hdAuthoredFlags >> ${HD_AUTHORED_CACHE_LAYER_SHIFT}) & ${HD_AUTHORED_CACHE_LAYER_MASK}) : 0u;
    bool hdNoTexture = hdAuthoredEnabled && (hdAuthoredFlags & ${HD_AUTHORED_NONE | HD_AUTHORED_METADATA_ONLY}) != 0;
    bool hdAuthoredTexture = !hdNoTexture && hdAuthoredEnabled && (hdAuthoredMetadata.x != 0.0 || hdCacheLayer != 0u);
    bool hdPreserveShadowAlpha = hdAuthoredTexture || (hdStockUv && v_texId != 0u);
    // Opaque shadows only need depth. Cutout textures still take the alpha
    // path below, preserving holes in foliage, fences and equipment.
    if (u_hdShadowPass) {
        if (v_hdTerrain > 0.5 && u_hdShadowFeatures.z < 0.5) discard;
#ifdef DISCARD_ALPHA
        if ((v_texId == 0u && !hdPreserveShadowAlpha) || u_hdFastShadows) {
#else
        if (!hdPreserveShadowAlpha || u_hdFastShadows) {
#endif
            if (!hdCastsShadow(v_color.a)) discard;
            fragColor = vec4(1.0);
            return;
        }
    }
`);
    // The HD replacement already supplies albedo and alpha. Avoid sampling
    // the cache texture as well when a replacement image is ready.
    const originalCacheSample = water ? "sampleModelTexture(v_texId, texCoord)"
        : "texture(u_textures, vec3(texCoord, v_texId), -2.0).bgra";
    const cacheSample = water ? "sampleModelTexture(hdTextureId, hdCacheUv)"
        : "texture(u_textures, vec3(hdCacheUv, hdTextureId), -2.0).bgra";
    fragment = fragment.replace(`    vec4 textureColor = ${originalCacheSample};`, "    vec4 textureColor = vec4(1.0);");
    fragment = fragment.replace("    float alpha =", `
    int hdMaterialIndex = int(v_texId);
    bool hdIsGround = v_hdTerrain > 0.5;
    uint hdBaseGroundRecipe = hdIsGround ? v_hdSurfaceMaterial & ${HD_GROUND_BLEND_RECIPE_MASK}u : 0u;
    ${terrain ? `bool hdTerrainBlend = u_hdEnabled && u_hdGroundOptions.x > 0.5 && hdIsGround &&
        (v_hdSurfaceMaterial & ${HD_GROUND_BLEND_MARKER}u) != 0u;` : ""}
    uint hdGroundRecipe = hdBaseGroundRecipe;
    ${terrain ? `bool hdSnowyGround = u_hdEnabled && hdWinterGround(v_hdPosition, hdGroundRecipe);
    if (hdSnowyGround) hdGroundRecipe = hdWinterGroundRecipe(hdGroundRecipe);` : ""}
    if (v_texId == 0u && hdGroundRecipe > 0u) hdMaterialIndex = 1024 + int(hdGroundRecipe);
    bool hdCheckStockMaterial = u_hdEnabled && hdMaterialIndex != 0 && !hdAuthoredTexture && !hdNoTexture
        && (!hdIsGround || u_hdMaterialFeatures.y > 0.5);
    vec4 hdCandidate = hdCheckStockMaterial
        ? texelFetch(u_hdMaterials, ivec2(hdMaterialIndex, 1), 0) : vec4(0.0, 0.0, 0.0, 1.0);
    // Upstream seasonal foliage is independent of the Model textures switch.
    bool hdUseMaterial = hdCheckStockMaterial && (hdIsGround || u_hdMaterialFeatures.x > 0.5 || (int(hdCandidate.y) & 8) != 0);
    vec4 hdMetadata = hdUseMaterial ? hdCandidate : vec4(0.0, 0.0, 0.0, 1.0);
    if (hdAuthoredTexture || hdNoTexture) {
        hdMaterialIndex = hdAuthoredIndex;
        hdMetadata = hdAuthoredMetadata;
    }${terrain ? ` else if (u_hdEnabled && v_texId == 0u && !hdIsGround && v_texCoord.y == -1.0) {
        hdMetadata.y = 5.0;
    }` : ""}
    bool hdUseAuthoredUv = hdAuthoredTexture || hdStockUv;
    vec4 hdAuthoredProjection = hdUseAuthoredUv ? texelFetch(u_hdMaterials, ivec2(hdAuthoredIndex, 2), 0) : vec4(0.0);
    vec2 hdSourceUv = hdUseAuthoredUv ? v_hdAuthoredUv : v_texCoord;
    int hdAxis = int(hdAuthoredProjection.z);
    if (hdAxis != 0) {
        vec3 position = ${terrain ? "v_worldPos" : "v_hdPosition"};
        hdSourceUv = (hdAxis == 1 ? vec2(-position.x, position.y)
            : hdAxis == 2 ? vec2(position.x, -position.z) : vec2(-position.z, position.y))
            / max(hdAuthoredProjection.w, 0.001);
    }
    // The cache texture keeps the native U clamp (texCoord) unless the UVs are authored.
    vec2 hdCacheUv = hdUseAuthoredUv || hdAxis != 0 ? hdSourceUv : texCoord;
    uint hdTextureId = hdNoTexture ? 0u : hdCacheLayer != 0u ? hdCacheLayer : v_texId;
    bool hdOverrideBaseColor = hdAuthoredTexture && (hdAuthoredFlags & ${HD_AUTHORED_BASE_COLOR}) != 0;
    vec4 hdMaterial = hdUseMaterial || hdAuthoredTexture || hdNoTexture
        ? texelFetch(u_hdMaterials, ivec2(hdMaterialIndex, 0), 0) : vec4(0.0, 1.0, 1.0, 1.0);
    float hdLayer = hdMetadata.x;
    vec2 scale = hdMaterial.zw;
    scale = mix(vec2(1.0), scale, greaterThan(abs(scale), vec2(0.001)));
    vec2 hdUv = hdBaseGroundRecipe > 0u ? v_hdPosition.xz / scale : (hdSourceUv - 0.5) / scale + 0.5;
    ${terrain ? `if (u_hdEnabled && !hdUseAuthoredUv && hdBaseGroundRecipe == 0u && (int(hdMetadata.y) & 2) != 0) {
        // Masonry courses stay level and continuous across cache model faces.
        vec3 face = abs(normalize(cross(hdPositionDx, hdPositionDy)));
        hdUv = face.y > 0.7 ? v_hdPosition.xz / scale
            : vec2(face.x > face.z ? v_hdPosition.z : v_hdPosition.x, -v_hdPosition.y) / scale;
    }` : ""}
    ${terrain ? "if (u_hdEnabled) hdUv = hdOrganicGroundUv(hdUv, hdBaseGroundRecipe);" : ""}
    vec2 hdUvDx = dFdx(hdUv), hdUvDy = dFdy(hdUv);
    vec3 hdGroundNormal = vec3(0.0);
    ${terrain ? `if (hdTerrainBlend && u_hdMaterialFeatures.y > 0.5) {
        hdBlendTerrain(v_hdPosition, v_hdSurfaceMaterial, v_hdAuthoredUv, hdPositionDx.xz, hdPositionDy.xz,
            hdDistanceFog, textureColor, hdMaterial, hdGroundNormal);
        hdMetadata = vec4(0.0, 0.0, 0.0, 1.0);
    } else` : ""} {
        if (u_hdMaterialFeatures.w > 0.5 && hdLayer != 0.0 && !u_hdShadowPass) {
            vec2 displacement = texelFetch(u_hdMaterials, ivec2(hdMaterialIndex, 2), 0).xy;
            hdUv = hdParallaxUv(hdUv, displacement, v_hdPosition, hdPositionDx, hdPositionDy, hdUvDx, hdUvDy);
        }
        if (hdLayer < 0.0) textureColor = textureGrad(u_hdDetailTextures, vec3(hdUv, -hdLayer),
            hdUvDx * exp2(2.0 * hdDistanceFog), hdUvDy * exp2(2.0 * hdDistanceFog));
        else if (hdLayer > 0.0) textureColor = textureGrad(u_hdTextures, vec3(hdUv, hdLayer),
            hdUvDx * exp2(2.0 * hdDistanceFog), hdUvDy * exp2(2.0 * hdDistanceFog));
        else textureColor = ${cacheSample};
    }
    // A filtered fringe must not write depth in front of a thicker part of the canopy.
    int hdMaterialFlags = int(hdMetadata.y);
    if (!u_hdShadowPass && hdLayer != 0.0 && v_color.a >= 1.0 && (hdMaterialFlags & ${HD_MATERIAL_ALPHA_CUTOUT}) != 0) {
        if (textureColor.a < 0.5) discard;
        textureColor.a = 1.0;
    }
    float alpha =`);
    fragment = fragment.replaceAll("alpha = textureColor.a * v_color.a;", `alpha = hdOverrideBaseColor ? textureColor.a
        : hdAuthoredTexture ? min(textureColor.a, v_color.a) : textureColor.a * v_color.a;`);
    fragment = fragment.replace("    if ((v_texId == 0u && alpha < 0.01) || (textureColor.a < v_alphaCutOff)) {", `
    // Loaded authored images carry their own opacity, including faint droplets.
    bool hdLoadedAuthoredImage = hdAuthoredTexture && hdLayer != 0.0;
    if (hdLoadedAuthoredImage ? alpha <= 0.0 : ((hdTextureId == 0u && alpha < 0.01) || (textureColor.a < v_alphaCutOff))) {`);
    fragment = fragment.replace("    // Only fetch material", `#ifndef DISCARD_ALPHA
    // An HD replacement can introduce a cutout into the cache's opaque draw.
    if (!u_hdShadowPass && hdAuthoredTexture && textureColor.a < 0.5) discard;
#endif
    // Only fetch material`);
    fragment = fragment.replace("Material mat = getMaterial(v_texId);", "Material mat = getMaterial(hdTextureId);");
    fragment = fragment.replace(/if \((?:v_texId != 0u && )?frameCount > 1\)/, "if (hdTextureId != 0u && frameCount > 1 && hdLayer == 0.0)");
    fragment = fragment.replaceAll("vec3(texCoord, float(v_texId) + frame", "vec3(hdCacheUv, float(hdTextureId) + frame");
    fragment = fragment.replace("    float banding =", `
    if (u_hdShadowPass) {
        if (!hdCastsShadow(alpha)) discard;
        fragColor = vec4(1.0);
        return;
    }
    float banding =`);
    // Floor water is 117 HD's: core leaves it off, HD turns it on with the toggle.
    fragment = fragment.replace("const bool hdWater = false;", "bool hdWater = u_hdEnabled;");
    fragment = fragment.replace("if (hdWater && (mat.flags", "if (hdWater && !hdAuthoredTexture && (mat.flags");
    fragment = fragment.replace("    vec3 surface;", `
    // Like 117 HD, replace baked directional shading on textured faces with
    // neutral brightness. Otherwise brick walls are lit twice and lose detail.
    if (u_hdEnabled && (hdLayer != 0.0 || hdAuthoredTexture) && v_texId != 0u) paletteColor = vec3(90.0 / 127.0);
    if (hdOverrideBaseColor) paletteColor = vec3(1.0);
    ${terrain ? `if (hdSnowyGround && !(hdTerrainBlend && u_hdGroundOptions.y > 0.5))
        paletteColor = hdWinterGroundPalette(paletteColor, hdBaseGroundRecipe == ${HdGroundMaterial.SAND}u);` : ""}
    vec3 surface;`);
    fragment = fragment.replace("    vec3 finalRgb = mix(surface, u_skyColor.rgb, fog);", `
    float lightning = u_hdEnabled ? u_hdSky[11].w : 0.0;
    vec3 stormFog = mix(u_hdFogColor, vec3(pow(0.25, 1.0 / 2.2)), min(lightning, 1.0));
    vec3 fogColor = lightning > 0.0 ? stormFog : u_skyColor.rgb;
    if (u_hdEnabled && ${water ? "!isFloorWater" : "true"}) {
        if (v_hdVoidDensity > 0.0) {
            vec3 normal = dot(v_hdNormal, v_hdNormal) > 1e-8 && !u_hdFlatShading
                ? v_hdNormal : cross(hdPositionDx, hdPositionDy);
            vec3 viewDir = normalize(hdCameraPosition() - v_hdPosition);
            vec3 stars = hdVoidSurface(v_hdPosition, normal, viewDir, hdPositionDx, hdPositionDy, v_hdVoidDensity, u_currentTime);
            surface = pow(stars, vec3(1.0 / 2.2));
        } else {
            if (u_hdVanillaColorBanding) surface = hdVanillaBanding(surface);
            surface = hdShade(surface * hdMetadata.w, v_hdPosition, hdMaterial, hdMetadata, hdUv, lightning, hdGroundNormal);
        }
    }
    ${wireframe ? `if (u_hdEnabled) {
        // RLHD's wireframe width is measured in screen pixels.
        vec3 edge = smoothstep(vec3(0.0), max(fwidth(v_hdTriangleCorner) * 0.8, vec3(0.000001)), v_hdTriangleCorner);
        surface *= min(min(edge.x, edge.y), edge.z);
    }` : ""}
    if (u_hdEnabled && ${water ? "!isFloorWater" : "true"}) {
        float groundFog = smoothstep(0.0, 1.0, (v_hdPosition.y - u_hdGroundFog.x) / min(-0.001, u_hdGroundFog.y - u_hdGroundFog.x)) *
            u_hdGroundFog.z * sceneFogHeight(v_hdPosition.y);
        surface = mix(surface, stormFog, groundFog);
    }
    // Low-lying mist settles over everything in the hollow, floor water included.
    if (u_hdEnabled) surface = mix(surface, stormFog, hdMistAmount(v_hdPosition));
    fog = max(fog, hdDistanceFog);
    if (u_hdEnabled && !u_hdWeatherLighting && u_hdSky[0].w > 0.5 && fog > 0.0) {
        vec3 skyDir = normalize(v_hdPosition - hdCameraPosition());
        float skyVisibility = smoothstep(0.85, 1.0, fog);
        fogColor = pow(max(hdSkyColor(skyDir, skyVisibility), vec3(0.0)), vec3(1.0 / 2.2));
    }
    vec3 finalRgb = mix(surface, fogColor, fog);`);
    return [vertex, declarations + fragment];
}
