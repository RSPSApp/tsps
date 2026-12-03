import { ACTOR_NATIVE_LAYOUT } from "../../../../render/buffer/ActorNormals";
import type { ProgramSource } from "../../../../render/shaders/ShaderUtil";
import type { WebGPUSceneShaders } from "../../../../render/webgpu/sceneExtension";
import { HDPS_ACTOR_NORMAL_GLSL, HDPS_TERRAIN_NORMAL_GLSL, HDPS_NORMALS_WGSL, HDPS_TERRAIN_NORMAL_WGSL,
    HDPS_STATIC_NORMAL_GLSL, HDPS_STATIC_NORMAL_WGSL } from "./HdpsNormals";
import { HDPS_SPECULAR_GLSL, HDPS_SPECULAR_WGSL } from "./HdpsSpecular";
import { HDPS_WATER_GLSL, HDPS_WATER_WGSL } from "./HdpsWaterShader";
import { HDPS_DEPTH_GLSL, HDPS_DEPTH_WGSL } from "./HdpsDepth";
import { HDPS_POINT_LIGHT_GLSL, HDPS_POINT_LIGHT_WGSL } from "./HdpsPointLightShader";
import { HDPS_UNDERWATER_GLSL, HDPS_UNDERWATER_WGSL, HDPS_WATER_COLUMN_GLSL, HDPS_WATER_COLUMN_WGSL } from "./HdpsUnderwaterShader";
import { HDPS_TEXTURE_BINDING, HDPS_TEXTURE_SAMPLER_BINDING } from "./HdpsTextureAtlas";
import { HDPS_FILTERED_ALPHA_CUTOUT, HDPS_MATERIAL_TRANSFER } from "./HdpsMaterials";
import { HDOS_PALETTE_GAMMA } from "./HdpsEnvironmentDefaults";

// Above material, wrap and underwater flags in the per-face shader varying.
const VISUAL_FLOOR_TINT = 65536;

/** Browser implementation of the supplied build's ambient / positive / negative diffuse model.
 * Desktop material IDs, textures and noise volumes are separate assets, not assumed OSRS IDs.
 */
export const HDPS_LIGHTING_GLSL = `
in vec3 v_hdPosition;
in vec4 v_hdNormal;
in vec3 v_hdpsWaterColor;
in vec2 v_hdpsWaterDepth;
flat in float v_hdpsEffect;
flat in int v_hdpsTextureLayer;
uniform highp sampler2DArray u_hdpsFilteredTextures;
uniform highp sampler2D u_hdpsMaterialColors;
uniform bool u_hdEnabled;
uniform bool u_hdpsWaterEnabled;
uniform bool u_hdpsTerrainShadowEnabled;
uniform highp sampler2D u_hdpsTerrainShadow;
uniform vec3 u_hdpsCamera;
uniform vec3 u_hdpsSun;
uniform vec3 u_hdpsAmbient;
uniform vec3 u_hdpsDiffuse;
uniform vec3 u_hdpsNegative;
uniform vec3 u_hdFogColor;
uniform vec4 u_hdpsControls; // negative diffuse, haze density, haze exponent, fog enabled
uniform vec2 u_hdpsFogRange;

vec2 hdpsTextureUv(vec2 uv) {
    int flags = int(v_hdpsEffect + 0.5);
    vec2 maximum = vec2(1.0) - 0.5 / vec2(textureSize(u_textures, 0).xy);
    return vec2((flags & 4096) != 0 ? clamp(uv.x, 0.0, maximum.x) : uv.x,
        (flags & 8192) != 0 ? clamp(uv.y, 0.0, maximum.y) : uv.y);
}

float hdFogAmount(vec2 position) {
    if (u_hdpsFogRange.y < 0.0) return 0.0;
    float distance = length(position - u_hdpsCamera.xz);
    float boundary = smoothstep(u_hdpsFogRange.x, u_hdpsFogRange.y, distance);
    if (u_hdpsControls.w <= 0.0 || u_hdpsControls.y <= 0.0 || boundary >= 1.0) return boundary;
    float haze = 1.0 - exp(-pow(max(distance * u_hdpsControls.y, 0.0), u_hdpsControls.z));
    return clamp(boundary + haze * u_hdpsControls.w, 0.0, 1.0);
}
${HDPS_SPECULAR_GLSL}
${HDPS_WATER_GLSL}
${HDPS_UNDERWATER_GLSL}
${HDPS_POINT_LIGHT_GLSL}

vec4 hdpsShade(vec3 surface, vec3 position, vec4 texel, vec3 tint, float reflectionMask, float coverage) {
    vec3 face = cross(dFdx(position), dFdy(position));
    face *= inversesqrt(max(dot(face, face), 1e-12));
    vec3 normal = v_hdNormal.w > 0.5 ? v_hdNormal.xyz : face * (gl_FrontFacing ? 0.66666667 : -0.66666667);
    float positive = clamp(dot(normal, u_hdpsSun), 0.0, 1.0);
    float negative = clamp(dot(normal, -u_hdpsSun), 0.0, 1.0);
    // Reverse sunlight can cancel some of the local light before the display clamp.
    vec3 brightness = u_hdpsAmbient + u_hdpsDiffuse * positive - u_hdpsNegative * negative;
    int packedEffect = int(v_hdpsEffect + 0.5);
    int effect = packedEffect & 15;
    int argument = (packedEffect >> 4) & 255;
    if (!u_hdpsWaterEnabled && (effect == 2 || effect == 4 || effect == 5)) effect = 0;
    if (effect == 6) brightness = vec3(1.0);
    brightness += hdpsPointLight(position, normal, int(v_plane), v_hdNormal.w > 1.5);
    vec3 color = max(surface * brightness, vec3(0.0));
    float alpha = coverage;
    if (effect == 1) color += texel.rgb * hdpsSpecular(normal, argument) * reflectionMask;
    if (effect == 2) {
        vec4 wave = hdpsFluidWaveAddition(position, argument);
        color = surface * ((argument & 64) == 0 ? u_hdpsAmbient : vec3(1.0)) + wave.rgb;
        alpha += wave.a;
    } else if (effect == 4) {
        color = 2.0 * (texel.rgb + vec3(0.1, 0.1, 0.15));
        alpha = texel.a + 0.1;
    } else if (effect == 5) {
        color = max(texel.rgb * tint * brightness, vec3(0.0));
    }
    vec3 environmentLight = u_hdpsAmbient / 0.8 + u_hdpsDiffuse;
    if ((packedEffect & 32768) != 0) {
        color = hdpsUnderwaterBackground(v_hdpsWaterColor, environmentLight);
        alpha = 1.0;
    } else if ((packedEffect & 16384) != 0) {
        float farFog = u_hdpsControls.w * step(u_hdpsFogRange.y, length(position - u_hdpsCamera));
        color = hdpsUnderwaterShade(color, position, v_hdpsWaterColor, v_hdpsWaterDepth.x, v_hdpsWaterDepth.y,
            environmentLight, u_hdFogColor, farFog);
    }
    // The desktop non-bloom path preserves chroma when lighting exceeds display range.
    float magnitude = length(color) / sqrt(3.0);
    return vec4(color / max(1.0, magnitude), alpha);
}
`;

export function createHdpsProgram(source: ProgramSource): ProgramSource {
    let [vertex, fragment] = source;
    if (!vertex.includes("vec4 viewPos =") || !fragment.includes("    vec3 finalRgb = mix(surface, u_skyColor.rgb, fog);")) {
        throw new Error("HDPS: unsupported scene shader");
    }
    const terrain = vertex.includes("CONTOUR_GROUND_NONE");
    const actor = vertex.includes("struct PlayerInfo") ? "playerInfo" : vertex.includes("struct NpcInfo") ? "npcInfo" : undefined;
    const actorDepth = vertex.includes("a_positionFraction");
    const sceneTint = fragment.includes("uniform float u_visualHueShift;")
        ? "shiftVisualHue(textureColor.rgb * paletteColor, u_visualHueShift)" : "textureColor.rgb * paletteColor";
    if (actorDepth) {
        const depthPosition = actor === "playerInfo" ? "depthLayerPos" : "viewPos";
        vertex = vertex.replace(`applyPriorityDepthBias(${depthPosition}, vertex.priority);`,
            `vec4 hdpsUnlayeredViewPos = viewPos;\n    vec4 hdpsUnlayeredDepthPos = ${depthPosition};\n    applyPriorityDepthBias(${depthPosition}, vertex.priority);`);
    }
    if (terrain) {
        vertex = vertex.replace("uint fp = vertex.priority & 0x7u;",
            "vec4 hdpsTerrainViewPos = viewPos;\n    uint fp = vertex.priority & 0x7u;");
    }
    vertex = vertex.replace("in uvec3 a_vertex;", "in uvec4 a_vertex;");
    vertex = vertex.replace("void main()", `
out vec3 v_hdPosition;
out vec4 v_hdNormal;
out vec3 v_hdpsWaterColor;
out vec2 v_hdpsWaterDepth;
flat out float v_hdpsEffect;
flat out int v_hdpsTextureLayer;
${terrain ? "uniform bool u_hdpsNativeGeometry;" : ""}
uniform bool u_hdEnabled;
uniform mat4 u_hdInverseView;
uniform highp sampler2D u_hdpsMaterialColors;
${actor ? HDPS_ACTOR_NORMAL_GLSL : ""}
${terrain ? HDPS_TERRAIN_NORMAL_GLSL : ""}
${terrain || actor ? HDPS_STATIC_NORMAL_GLSL : ""}
${terrain ? HDPS_WATER_COLUMN_GLSL : ""}
${actorDepth || terrain ? HDPS_DEPTH_GLSL : ""}
// FTW.A builds a byte palette and Hd.o truncates the grey mix and gain
// before uploading the vertex tint. Lighting receives normalized bytes.
vec3 hdpsPaletteBytes(int hsl, float gamma) {
    vec3 rgb = floor(hslToRgb(hsl, gamma) * 256.0);
    if (all(equal(rgb, vec3(0.0)))) rgb.b = 1.0;
    return rgb;
}
vec3 hdpsTint(vec4 material, int hsl, float light, vec3 fallback, float gamma) {
    if (material.r < 0.5) return fallback;
    vec3 tint = floor(mix(hdpsPaletteBytes(hsl, gamma), vec3(light), material.g));
    return min(floor(tint * material.b), vec3(255.0)) / 255.0;
}
void main()`);
    const packedHsl = terrain ? "int(hdpsVertexData & 0xffffu)" : "int(a_vertex.w & 0xffffu)";
    const hsl = `applyHslOverride(${actor ? `applyHslOverride(${packedHsl}, ${actor}.hslOverride)` : packedHsl}, u_sceneHslOverride)`;
    const end = vertex.lastIndexOf("}");
    vertex = vertex.slice(0, end) + `
    ${terrain ? `uint hdpsVertexData = u_hdpsNativeGeometry ? a_vertex.w : (a_vertex.y >> 15u) & 0xffffu;
    if (u_hdEnabled && u_hdpsNativeGeometry && modelInfo.contourGround == 3.0 && modelInfo.priority == 0u && vertex.priority == 1u) {
        viewPos = hdpsTerrainViewPos;
        gl_Position = u_projectionMatrix * viewPos;
        gl_Position.z = hdpsTerrainBlendDepth(gl_Position.z, viewPos.z, gl_Position.w, u_projectionMatrix[3].z);
    } else if (u_hdEnabled && modelInfo.contourGround != 3.0 &&
        vertex.textureId == 0u && vertex.color.a == 1.0 && (hdpsVertexData & 0x0b000000u) == 0u) {
        gl_Position.z += hdpsFallbackSceneryOffset(gl_Position.w, u_projectionMatrix);
    }` : ""}
    v_hdPosition = ${terrain ? "isWorldEntityDraw ? (u_hdInverseView * viewPos).xyz : localPos" : "(u_hdInverseView * viewPos).xyz"};
    v_hdNormal = vec4(0.0);
    v_hdpsWaterColor = vec3(0.0);
    v_hdpsWaterDepth = vec2(0.0);
    vec4 hdpsMaterial = texelFetch(u_hdpsMaterialColors, ivec2(int(vertex.textureId), 0), 0);
    v_hdpsEffect = hdpsMaterial.a;
    v_hdpsTextureLayer = int(hdpsMaterial.r) - 2;
    if (u_hdEnabled && (int(hdpsMaterial.a) & ${HDPS_FILTERED_ALPHA_CUTOUT}) != 0) v_alphaCutOff = 0.000001;
    ${terrain ? `uint visualPass = (hdpsVertexData >> 24u) & 3u;
    v_hdpsEffect += float(visualPass * 16384u);
    if (visualPass != 0u) {
        vec4 column = hdpsWaterColumn(v_hdPosition);
        int packedWater = int(column.a);
        v_hdpsWaterColor = visualPass == 2u && packedWater == 0 ? vec3(0.073, 0.169, 0.24) : column.rgb;
        v_hdpsWaterDepth = vec2(float((packedWater >> 16) & 65535), float(packedWater & 65535) * 8.0);
    }` : ""}
    int hdpsHsl = ${hsl};
    float hdpsBaseLight = floor(vertex.color.r * 255.0);
    float hdpsGamma = u_brightness;
    ${terrain ? `if (modelInfo.contourGround == 3.0) v_hdNormal = vec4(hdpsTerrainNormal(localPos.xz - u_mapPos * 64.0, modelInfo.plane), 2.0);
    if ((hdpsVertexData & 0x04000000u) != 0u) {
        v_hdpsEffect += ${VISUAL_FLOOR_TINT}.0;
        hdpsGamma = ${HDOS_PALETTE_GAMMA};
        hdpsBaseLight = min(float((hdpsVertexData >> 16u) & 255u) * 2.0, 255.0);
    }
    if (u_hdpsNativeGeometry && a_nativeNormal != 0u) {
        v_hdNormal = vec4(mat3(u_hdInverseView * u_worldEntityTransform * u_viewMatrix) * hdpsNativeNormal(a_nativeNormal),
            modelInfo.contourGround == 3.0 ? 2.0 : 1.0);
        int ambient = int((hdpsVertexData >> 16u) & 255u);
        hdpsHsl = hdpsAmbientHsl(hdpsHsl, ambient, true);
        hdpsBaseLight = min(float(ambient) * 2.0, 255.0);
        hdpsGamma = ${HDOS_PALETTE_GAMMA};
        if (u_hdEnabled && vertex.textureId == 0u) v_color.rgb = hdpsPaletteBytes(hdpsHsl, hdpsGamma) / 255.0;
    }` : ""}
    ${actor ? `if ((a_vertex.w >> 16u) != 0u) {
        vec3 n = skinNormal(hdpsActorNormal(a_vertex.w));
        v_hdNormal = vec4(mat3(u_hdInverseView * u_worldEntityTransform * u_viewMatrix) * (vec4(n, 0.0) * rotationY(float(${actor}.rotation) * RS_TO_RADIANS)).xyz, 1.0);
        if (u_hdEnabled && vertex.textureId == 0u) v_color.rgb = hslToRgb(${hsl}, u_brightness);
    }
    if ((a_nativeAmbientFlags & 256u) != 0u) {
        mat3 linear = mat3(u_hdInverseView * u_worldEntityTransform * u_viewMatrix) * transpose(mat3(rotationY(float(${actor}.rotation) * RS_TO_RADIANS))) * g_skinLinear;
        v_hdNormal = vec4(hdpsTransformNativeNormal(hdpsNativeNormal(a_nativeNormal), linear), 1.0);
        int ambient = int(a_nativeAmbientFlags & 255u);
        hdpsHsl = hdpsAmbientHsl(hdpsHsl, ambient, false);
        hdpsBaseLight = min(float(ambient) * 2.0, 255.0);
        hdpsGamma = ${HDOS_PALETTE_GAMMA};
        if (u_hdEnabled && vertex.textureId == 0u) v_color.rgb = hdpsPaletteBytes(hdpsHsl, hdpsGamma) / 255.0;
    }` : ""}
    if (u_hdEnabled) v_color.rgb = hdpsTint(hdpsMaterial, hdpsHsl, hdpsBaseLight, v_color.rgb, hdpsGamma);
    ${actorDepth ? `if ((a_nativeAmbientFlags & ${ACTOR_NATIVE_LAYOUT}u) != 0u && (a_positionFraction & 0x80000000u) != 0u) {
        uint nativePriority = vertex.priority | ((a_positionFraction >> 27u) & 8u);
        vec4 depthPosition = ${actor === "npcInfo" ? "actorFloorViewPos(hdpsUnlayeredDepthPos, groundedPos, npcInfo.plane, floorOffset, u_worldEntityTransform * u_viewMatrix, u_projectionMatrix)" : "hdpsUnlayeredDepthPos"};
        vec4 nativeClip = hdpsPriorityProjection(depthPosition, u_projectionMatrix, nativePriority);
        v_hdPosition = (u_hdInverseView * hdpsUnlayeredViewPos).xyz;
        gl_Position = u_projectionMatrix * hdpsUnlayeredViewPos;
        gl_Position.z = nativeClip.z * gl_Position.w / nativeClip.w;
    }` : ""}
` + vertex.slice(end);
    fragment = fragment.replace("void main()", HDPS_LIGHTING_GLSL + "\nvoid main()");
    fragment = fragment.replace("vec4 textureColor = sampleModelTexture(v_texId, v_texCoord);",
        "vec4 textureColor = sampleModelTexture(v_texId, hdpsTextureUv(v_texCoord));");
    fragment = fragment.replace("vec4 textureColor = texture(u_textures, vec3(v_texCoord, v_texId), -2.0).bgra;",
        "vec4 textureColor = texture(u_textures, vec3(hdpsTextureUv(v_texCoord), v_texId), -2.0).bgra;");
    fragment = fragment.replace("    float alpha = textureColor.a * v_color.a;", `
    int hdpsFlags = int(v_hdpsEffect + 0.5);
    int hdpsEffect = hdpsFlags & 15;
    int hdpsArgument = (hdpsFlags >> 4) & 255;
    vec2 nativeUv = vec2((hdpsFlags & 4096) != 0 ? clamp(v_texCoord.x, 0.0, 1.0) : v_texCoord.x,
        (hdpsFlags & 8192) != 0 ? clamp(v_texCoord.y, 0.0, 1.0) : v_texCoord.y);
    vec2 nativeDx = dFdx(nativeUv);
    vec2 nativeDy = dFdy(nativeUv);
    if (u_hdEnabled && v_hdpsTextureLayer >= 0) {
        textureColor = textureGrad(u_hdpsFilteredTextures, vec3(nativeUv, float(v_hdpsTextureLayer)), nativeDx, nativeDy).bgra;
    }
    if (u_hdEnabled && u_hdpsWaterEnabled) {
        if (hdpsEffect == 2) textureColor = texture(u_textures, vec3(hdpsFluidUv(v_hdPosition, hdpsArgument), float(v_texId)), -2.0).bgra;
        else if (hdpsEffect == 4) textureColor = hdpsWaveTexel(v_hdPosition, hdpsArgument);
        else if (hdpsEffect == 5) textureColor = hdpsWaterfallTexel(v_hdPosition, hdpsArgument);
    }
    if (u_hdEnabled && (hdpsFlags & ${HDPS_MATERIAL_TRANSFER}) != 0 && (!u_hdpsWaterEnabled || (hdpsEffect != 4 && hdpsEffect != 5))) {
        float emission = texelFetch(u_hdpsMaterialColors, ivec2(int(v_texId), 1), 0).x;
        textureColor.rgb = pow(textureColor.rgb, vec3(1.0 / ${HDOS_PALETTE_GAMMA})) * emission;
    }
    float hdpsReflectionMask = textureColor.a;
    if (u_hdEnabled && (int(v_hdpsEffect + 0.5) & 15) == 1) textureColor.a = 1.0;
    float alpha = textureColor.a * v_color.a;`);
    fragment = fragment.replace("    vec3 finalRgb = mix(surface, u_skyColor.rgb, fog);", `
    vec3 fogColor = u_skyColor.rgb;
    if (u_hdEnabled) {
        if (v_hdpsTextureLayer >= -1 || (int(v_hdpsEffect + 0.5) & ${VISUAL_FLOOR_TINT}) != 0) {
            paletteColor = v_color.rgb;
            surface = ${sceneTint};
        }
        vec4 shaded = hdpsShade(surface, v_hdPosition, textureColor, paletteColor, hdpsReflectionMask, alpha);
        surface = shaded.rgb;
        alpha = shaded.a;
        fog = max(fog, hdFogAmount(v_hdPosition.xz));
        fogColor = u_hdFogColor;
        ${terrain ? `if (u_hdpsTerrainShadowEnabled && v_hdNormal.w > 1.5 && v_plane < 0.5 &&
            (int(v_hdpsEffect + 0.5) & 49152) == 0) {
            vec2 shadowUv = ((v_hdPosition.xz - u_mapPos * 64.0) * 16.0 + 2.0) / vec2(textureSize(u_hdpsTerrainShadow, 0));
            surface *= 1.0 - textureLod(u_hdpsTerrainShadow, shadowUv, 0.0).r * (1.0 - fog);
        }` : ""}
        if (u_hdpsWaterEnabled && hdpsEffect == 4) alpha = min(1.0, alpha + fog);
    }
    vec3 finalRgb = mix(surface, fogColor, fog);`);
    return [vertex, fragment];
}

export const HDPS_BINDINGS_WGSL = `
struct HdpsUniforms {
    u_hdInverseView: mat4x4<f32>,
    camera: vec4<f32>, sun: vec4<f32>, ambient: vec4<f32>, diffuse: vec4<f32>,
    negative: vec4<f32>, fog: vec4<f32>, controls: vec4<f32>, range: vec4<f32>,
    u_hdEnabled: f32, u_hdpsWaterEnabled: f32, u_hdpsPointLightsEnabled: f32, padding: f32,
};
@group(1) @binding(6) var<uniform> hd: HdpsUniforms;
@group(1) @binding(7) var u_hdpsMaterialColors: texture_2d<f32>;
@group(1) @binding(${HDPS_TEXTURE_BINDING}) var u_hdpsFilteredTextures: texture_2d_array<f32>;
@group(1) @binding(${HDPS_TEXTURE_SAMPLER_BINDING}) var u_hdpsTextureSampler: sampler;
fn hdpsPaletteBytes(hsl: i32, gamma: f32) -> vec3<f32> {
    let rgb = floor(hslToRgb(hsl, gamma) * 256.0);
    return select(rgb, vec3<f32>(0.0, 0.0, 1.0), all(rgb == vec3<f32>(0.0)));
}
fn hdpsTint(material: vec4<f32>, hsl: i32, light: f32, fallback: vec3<f32>, gamma: f32) -> vec3<f32> {
    if (material.r < 0.5) { return fallback; }
    let tint = floor(mix(hdpsPaletteBytes(hsl, gamma), vec3<f32>(light), material.g));
    return min(floor(tint * material.b), vec3<f32>(255.0)) / 255.0;
}
fn hdpsTextureUv(uv: vec2<f32>, flags: i32) -> vec2<f32> {
    let maximum = vec2<f32>(1.0) - 0.5 / vec2<f32>(textureDimensions(u_textures).xy);
    return vec2<f32>(select(uv.x, clamp(uv.x, 0.0, maximum.x), (flags & 4096) != 0),
        select(uv.y, clamp(uv.y, 0.0, maximum.y), (flags & 8192) != 0));
}
`;

const LIGHTING_WGSL = `
${HDPS_SPECULAR_WGSL}
${HDPS_WATER_WGSL}
${HDPS_UNDERWATER_WGSL}
${HDPS_POINT_LIGHT_WGSL}
fn hdosFog(position: vec3<f32>) -> f32 {
    if (hd.range.y < 0.0) { return 0.0; }
    let distance = length(position.xz - hd.camera.xz);
    let boundary = smoothstep(hd.range.x, hd.range.y, distance);
    if (hd.controls.w <= 0.0 || hd.controls.y <= 0.0 || boundary >= 1.0) { return boundary; }
    let haze = 1.0 - exp(-pow(max(distance * hd.controls.y, 0.0), hd.controls.z));
    return clamp(boundary + haze * hd.controls.w, 0.0, 1.0);
}
fn hdosShade(surface: vec3<f32>, position: vec3<f32>, normalIn: vec4<f32>, dx: vec3<f32>, dy: vec3<f32>, front: bool,
    texel: vec4<f32>, tint: vec3<f32>, reflectionMask: f32, packedEffect: i32, coverage: f32,
    waterColor: vec3<f32>, waterDepth: vec2<f32>, plane: i32, world: bool) -> vec4<f32> {
    // WebGPU framebuffer Y increases downward, opposite to WebGL's dFdy.
    let face = cross(dy, dx);
    var normal = face * inverseSqrt(max(dot(face, face), 1e-12)) * select(-0.66666667, 0.66666667, front);
    if (normalIn.w > 0.5) { normal = normalIn.xyz; }
    let positive = clamp(dot(normal, hd.sun.xyz), 0.0, 1.0);
    let negative = clamp(dot(normal, -hd.sun.xyz), 0.0, 1.0);
    var brightness = hd.ambient.xyz + hd.diffuse.xyz * positive - hd.negative.xyz * negative;
    var effect = packedEffect & 15;
    let argument = (packedEffect >> 4) & 255;
    if (hd.u_hdpsWaterEnabled < 0.5 && (effect == 2 || effect == 4 || effect == 5)) { effect = 0; }
    if (effect == 6) { brightness = vec3<f32>(1.0); }
    brightness += hdpsPointLight(position, normal, plane, normalIn.w > 1.5, world);
    var color = max(surface * brightness, vec3<f32>(0.0));
    var alpha = coverage;
    if (effect == 1) { color += texel.rgb * hdpsSpecular(normal, argument) * reflectionMask; }
    if (effect == 2) {
        let wave = hdpsFluidWaveAddition(position, argument);
        color = surface * select(vec3<f32>(1.0), hd.ambient.rgb, (argument & 64) == 0) + wave.rgb;
        alpha += wave.a;
    } else if (effect == 4) {
        color = 2.0 * (texel.rgb + vec3<f32>(0.1, 0.1, 0.15));
        alpha = texel.a + 0.1;
    } else if (effect == 5) {
        color = max(texel.rgb * tint * brightness, vec3<f32>(0.0));
    }
    let environmentLight = hd.ambient.rgb / 0.8 + hd.diffuse.rgb;
    if ((packedEffect & 32768) != 0) {
        color = hdpsUnderwaterBackground(waterColor, environmentLight);
        alpha = 1.0;
    } else if ((packedEffect & 16384) != 0) {
        let farFog = hd.controls.w * step(hd.range.y, length(position - hd.camera.xyz));
        color = hdpsUnderwaterShade(color, position, waterColor, waterDepth.x, waterDepth.y,
            environmentLight, hd.fog.rgb, farFog);
    }
    if (hd.controls.x < 0.5) { color /= max(1.0, length(color) / sqrt(3.0)); }
    return vec4<f32>(color, alpha);
}
`;

function shadeWgsl(underwater: boolean): string { return `
    let hdosDx = dpdx(input.v_hdPosition);
    let hdosDy = dpdy(input.v_hdPosition);
    let packedEffect = i32(input.v_hdpsEffect + 0.5);
    let hasVisualTint = input.v_hdpsTextureLayer >= -1${underwater ? ` || (packedEffect & ${VISUAL_FLOOR_TINT}) != 0` : ""};
    let tint = select(paletteColor, input.v_color.rgb, hasVisualTint);
    if (hasVisualTint) { surface = textureColor.rgb * tint; }
    let shaded = hdosShade(surface, input.v_hdPosition, input.v_hdNormal, hdosDx, hdosDy, front_facing,
        textureColor, tint, hdpsReflectionMask, packedEffect, alpha,
        ${underwater ? "input.v_hdpsWaterColor, input.v_hdpsWaterDepth, i32(input.v_plane), true" : "vec3<f32>(0.0), vec2<f32>(0.0), i32(input.v_hdpsPlane), false"});
    surface = shaded.rgb;
    alpha = shaded.a;
    fog = max(fog, hdosFog(input.v_hdPosition));
    ${underwater ? `if (hd.ambient.w > 0.5 && input.v_hdNormal.w > 1.5 && input.v_plane < 0.5 && (packedEffect & 49152) == 0) {
        let size = textureDimensions(u_hdpsTerrainShadow);
        if (size.x > 1u) {
            let uv = ((input.v_hdPosition.xz - mapU.u_mapPos * 64.0) * 16.0 + 2.0) / vec2<f32>(size);
            let opacity = textureSampleLevel(u_hdpsTerrainShadow, u_hdpsTextureSampler, uv, 0.0).r;
            surface *= 1.0 - opacity * (1.0 - fog);
        }
    }` : ""}
    fogColor = hd.fog.rgb;
    if (hd.u_hdpsWaterEnabled > 0.5 && (i32(input.v_hdpsEffect + 0.5) & 15) == 4) { alpha = min(1.0, alpha + fog); }
`; }

const SAMPLE_WGSL = `
    let hdpsFlags = i32(input.v_hdpsEffect + 0.5);
    let hdpsEffect = hdpsFlags & 15;
    let hdpsArgument = (hdpsFlags >> 4) & 255;
    let nativeUv = select(input.v_texCoord, clamp(input.v_texCoord, vec2<f32>(0.0), vec2<f32>(1.0)),
        vec2<bool>((hdpsFlags & 4096) != 0, (hdpsFlags & 8192) != 0));
    let nativeDx = dpdx(nativeUv);
    let nativeDy = dpdy(nativeUv);
    if (input.v_hdpsTextureLayer >= 0) {
        textureColor = textureSampleGrad(u_hdpsFilteredTextures, u_hdpsTextureSampler, nativeUv, input.v_hdpsTextureLayer, nativeDx, nativeDy).bgra;
    } else {
        textureColor = sampleModelTexture(input.v_texId, hdpsTextureUv(input.v_texCoord, hdpsFlags));
    }
    if (hd.u_hdpsWaterEnabled > 0.5) {
        if (hdpsEffect == 2) { textureColor = sampleModelTexture(input.v_texId, hdpsFluidUv(input.v_hdPosition, hdpsArgument)); }
        else if (hdpsEffect == 4) { textureColor = hdpsWaveTexel(input.v_hdPosition, hdpsArgument); }
        else if (hdpsEffect == 5) { textureColor = hdpsWaterfallTexel(input.v_hdPosition, hdpsArgument); }
    }
    if ((hdpsFlags & ${HDPS_MATERIAL_TRANSFER}) != 0 && (hd.u_hdpsWaterEnabled <= 0.5 || (hdpsEffect != 4 && hdpsEffect != 5))) {
        let gains = textureLoad(u_hdpsMaterialColors, vec2<i32>(i32(input.v_texId), 1), 0).rg;
        let gain = select(gains.x, gains.y, hd.controls.x > 0.5);
        textureColor = vec4<f32>(pow(textureColor.rgb, vec3<f32>(1.0 / ${HDOS_PALETTE_GAMMA})) * gain, textureColor.a);
    }
    let hdpsReflectionMask = textureColor.a;
    if (hdpsEffect == 1) { textureColor.a = 1.0; }`;

export const HDPS_SCENE_SHADERS: WebGPUSceneShaders = {
    world: {
        declarations: HDPS_BINDINGS_WGSL + HDPS_TERRAIN_NORMAL_WGSL + HDPS_STATIC_NORMAL_WGSL + HDPS_WATER_COLUMN_WGSL + HDPS_DEPTH_WGSL + LIGHTING_WGSL +
            "@group(3) @binding(5) var u_hdpsTerrainShadow: texture_2d<f32>;",
        varyings: "@location(8) v_hdPosition: vec3<f32>, @location(9) v_hdNormal: vec4<f32>, @location(10) @interpolate(flat) v_hdpsEffect: f32, @location(11) v_hdpsWaterColor: vec3<f32>, @location(12) v_hdpsWaterDepth: vec2<f32>, @location(13) @interpolate(flat) v_hdpsTextureLayer: i32,",
        vertex: `
    if (modelInfo.contourGround == 3.0 && modelInfo.priority == 0u && vertex.priority == 1u) {
        viewPos = worldViewPosition(localPos);
        viewPos.z += f32(modelInfo.plane) * PLANE_LAYER_EPSILON;
        let terrainClip = scene.u_projectionMatrix * viewPos;
        let terrainDepth = hdpsTerrainBlendDepth(terrainClip.z, viewPos.z, terrainClip.w, scene.u_projectionMatrix[3].z);
        out.position = vec4<f32>(terrainClip.xy, (terrainDepth + terrainClip.w) * 0.5, terrainClip.w);
    } else if (modelInfo.contourGround != 3.0 &&
        vertex.textureId == 0u && vertex.color.a == 1.0 && (a_nativeData & 0x0b000000u) == 0u) {
        out.position.z += hdpsFallbackSceneryOffset(out.position.w, scene.u_projectionMatrix) * 0.5;
    }
    out.v_hdPosition = select(localPos, (hd.u_hdInverseView * viewPos).xyz, mapU.u_isWorldEntity != 0u);
    out.v_hdNormal = vec4<f32>(0.0);
    let hdpsMaterial = textureLoad(u_hdpsMaterialColors, vec2<i32>(i32(vertex.textureId), 0), 0);
    out.v_hdpsEffect = hdpsMaterial.a;
    out.v_hdpsTextureLayer = i32(hdpsMaterial.r) - 2;
    if ((i32(hdpsMaterial.a) & ${HDPS_FILTERED_ALPHA_CUTOUT}) != 0) { out.v_alphaCutOff = 0.000001; }
    out.v_hdpsWaterColor = vec3<f32>(0.0);
    out.v_hdpsWaterDepth = vec2<f32>(0.0);
    let visualPass = (a_nativeData >> 24u) & 3u;
    out.v_hdpsEffect += f32(visualPass * 16384u);
    if (visualPass != 0u) {
        let column = hdpsWaterColumn(out.v_hdPosition);
        let packedWater = i32(column.a);
        out.v_hdpsWaterColor = select(column.rgb, vec3<f32>(0.073, 0.169, 0.24), visualPass == 2u && packedWater == 0);
        out.v_hdpsWaterDepth = vec2<f32>(f32((packedWater >> 16) & 65535), f32(packedWater & 65535) * 8.0);
    }
    if (modelInfo.contourGround == 3.0) { out.v_hdNormal = vec4<f32>(hdpsTerrainNormal(localPos.xz - mapU.u_mapPos * 64.0, modelInfo.plane), 2.0); }
    var hdpsHsl = applyHslOverride(i32(a_nativeData & 0xffffu), scene.u_sceneHslOverride);
    var hdpsBaseLight = floor(vertex.color.r * 255.0);
    var hdpsGamma = scene.u_brightness;
    if ((a_nativeData & 0x04000000u) != 0u) {
        out.v_hdpsEffect += ${VISUAL_FLOOR_TINT}.0;
        hdpsGamma = ${HDOS_PALETTE_GAMMA};
        hdpsBaseLight = min(f32((a_nativeData >> 16u) & 255u) * 2.0, 255.0);
    }
    if (a_nativeNormal != 0u) {
        let matrix = hd.u_hdInverseView * mapU.u_worldEntityTransform * scene.u_viewMatrix;
        out.v_hdNormal = vec4<f32>(mat3x3<f32>(matrix[0].xyz, matrix[1].xyz, matrix[2].xyz) * hdpsNativeNormal(a_nativeNormal),
            select(1.0, 2.0, modelInfo.contourGround == 3.0));
        let ambient = i32((a_nativeData >> 16u) & 255u);
        hdpsHsl = hdpsAmbientHsl(hdpsHsl, ambient, true);
        hdpsBaseLight = min(f32(ambient) * 2.0, 255.0);
        hdpsGamma = ${HDOS_PALETTE_GAMMA};
        if (vertex.textureId == 0u) { out.v_color = vec4<f32>(hdpsPaletteBytes(hdpsHsl, hdpsGamma) / 255.0, out.v_color.a); }
    }
    out.v_color = vec4<f32>(hdpsTint(hdpsMaterial, hdpsHsl, hdpsBaseLight, out.v_color.rgb, hdpsGamma), out.v_color.a);
`,
        textureSample: SAMPLE_WGSL,
        animateTexture: "true",
        palette: "",
        floorWater: "false",
        shade: shadeWgsl(true),
    },
    actor: {
        declarations: HDPS_BINDINGS_WGSL + HDPS_NORMALS_WGSL + HDPS_STATIC_NORMAL_WGSL + HDPS_DEPTH_WGSL + LIGHTING_WGSL,
        varyings: "@location(5) v_hdPosition: vec3<f32>, @location(6) v_hdNormal: vec4<f32>, @location(7) @interpolate(flat) v_hdpsEffect: f32, @location(8) @interpolate(flat) v_hdpsPlane: u32, @location(9) @interpolate(flat) v_hdpsTextureLayer: i32,",
        vertex: `
    out.v_hdPosition = (hd.u_hdInverseView * viewPos).xyz;
    out.v_hdNormal = vec4<f32>(0.0);
    out.v_hdpsPlane = info.plane;
    let hdpsMaterial = textureLoad(u_hdpsMaterialColors, vec2<i32>(i32(vertex.textureId), 0), 0);
    out.v_hdpsEffect = hdpsMaterial.a;
    out.v_hdpsTextureLayer = i32(hdpsMaterial.r) - 2;
    if ((i32(hdpsMaterial.a) & ${HDPS_FILTERED_ALPHA_CUTOUT}) != 0) { out.v_alphaCutOff = 0.000001; }
    if ((extraWord >> 16u) != 0u) { out.v_hdNormal = vec4<f32>(hdpsActorWorldNormal(poseLinear * hdpsActorNormal(extraWord), actorRotation), 1.0); }
    var hdpsHsl = applyHslOverride(applyHslOverride(i32(extraWord & 0xffffu), actorHslOverride), scene.u_sceneHslOverride);
    var hdpsBaseLight = floor(vertex.color.r * 255.0);
    var hdpsGamma = scene.u_brightness;
    if ((extraWord >> 16u) != 0u && vertex.textureId == 0u) { out.v_color = vec4<f32>(hslToRgb(hdpsHsl, scene.u_brightness), out.v_color.a); }
    if ((a_nativeAmbientFlags & 256u) != 0u) {
        out.v_hdNormal = vec4<f32>(hdpsNativeActorWorldNormal(hdpsNativeNormal(a_nativeNormal), actorRotation, poseLinear), 1.0);
        let ambient = i32(a_nativeAmbientFlags & 255u);
        hdpsHsl = hdpsAmbientHsl(hdpsHsl, ambient, false);
        hdpsBaseLight = min(f32(ambient) * 2.0, 255.0);
        hdpsGamma = ${HDOS_PALETTE_GAMMA};
        if (vertex.textureId == 0u) { out.v_color = vec4<f32>(hdpsPaletteBytes(hdpsHsl, hdpsGamma) / 255.0, out.v_color.a); }
    }
    out.v_color = vec4<f32>(hdpsTint(hdpsMaterial, hdpsHsl, hdpsBaseLight, out.v_color.rgb, hdpsGamma), out.v_color.a);
    if (nativeActorLayout && (a_positionFraction & 0x80000000u) != 0u) {
        let nativePriority = vertex.priority | ((a_positionFraction >> 27u) & 8u);
        let nativeClip = hdpsPriorityProjection(unlayeredDepthViewPos, scene.u_projectionMatrix, nativePriority);
        let screenClip = scene.u_projectionMatrix * unlayeredViewPos;
        out.v_hdPosition = (hd.u_hdInverseView * unlayeredViewPos).xyz;
        out.position = vec4<f32>(screenClip.xy, (nativeClip.z / nativeClip.w + 1.0) * 0.5 * screenClip.w, screenClip.w);
    }
`,
        textureSample: SAMPLE_WGSL,
        animateTexture: "true",
        palette: "",
        shade: shadeWgsl(false),
    },
};
