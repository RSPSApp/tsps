#version 300 es

#include "./includes/multi-draw.glsl";

#define TEXTURE_ANIM_UNIT (1.0f / 128.0f)

#define PI  3.141592653589793238462643383279
#define TAU 6.283185307179586476925286766559
// TAU / 2048.0
#define RS_TO_RADIANS 0.00306796157

#define FOG_CORNER_ROUNDING 0.0

#define NPC_INTERACT_TYPE 3.0

precision highp float;

layout(std140, column_major) uniform;

uniform highp isampler2D u_textureMaterials;

#include "./includes/scene-uniforms.glsl";

// Per map square
uniform vec2 u_mapPos;
uniform float u_timeLoaded;

uniform int u_npcDataOffset;

uniform highp usampler2D u_npcDataTexture;
uniform mediump isampler2DArray u_heightMap;
uniform float u_modelYOffset;
uniform mat4 u_worldEntityTransform;

layout(location = 0) in uvec3 a_vertex;
layout(location = 3) in uint a_positionFraction;
layout(location = 4) in uint a_nativeNormal;
layout(location = 5) in uint a_nativeAmbientFlags;
// Baked NPCs and effects omit these attributes. Float inputs retain their default zero;
// disabled integer inputs would instead require matching vertexAttribI4ui state.
layout(location = 2) in float a_label;
layout(location = 6) in float a_poseVertex;
uniform highp sampler2D u_poseTexture;
uniform highp sampler2D u_npcVertexPoses;
uniform int u_poseRow;
uniform bool u_npcVertexPose;
mat3 g_skinLinear = mat3(1.0);
vec3 skinNormal(vec3 normal) { return normalize(g_skinLinear * normal); }

out vec4 v_color;
// (hsl, 1) * w: dividing the two in the fragment shader gives the HSL interpolated in screen
// space, as the native rasteriser does (GLSL ES 3.00 has no noperspective).
centroid out vec2 v_hslScreen;
out vec2 v_texCoord;
out vec2 v_worldUv;
out vec3 v_worldPos;
flat out uint v_texId;
flat out float v_alphaCutOff;
out float v_fogAmount;
flat out float v_plane;
// Its fade (OSRS npc transparency): 0 opaque to 1 invisible.
flat out float v_transparency;

#include "./includes/branchless-logic.glsl";
#include "./includes/hsl-to-rgb.glsl";
#include "./includes/unpack-float.glsl";
#include "./includes/fog.glsl";

#include "./includes/material.glsl";
#include "./includes/height-map.glsl";
#include "./includes/priority-depth.glsl";

#include "./includes/vertex.glsl";

struct NpcInfo {
    float elevation;
    vec2 tilePos;
    uint plane;
    uint rotation;
    vec4 hslOverride; // per-actor HSL override (hue, sat, lum, amount)
    float footprintHalf; // half its footprint, in units (0: the ground under its centre)
    float transparency; // 0 opaque to 1 invisible
};

ivec2 getDataTexCoordFromIndex(int index) {
    return ivec2(index % 16, index / 16);
}

float decodeSignedU16(uint value) {
    return float((value & 0x8000u) != 0u ? int(value) - 65536 : int(value));
}

NpcInfo decodeNpcInfo(int offset) {
    int baseTexel = (offset + gl_InstanceID) * 2;
    uvec4 data = texelFetch(u_npcDataTexture, getDataTexCoordFromIndex(baseTexel), 0);
    uvec4 data1 = texelFetch(u_npcDataTexture, getDataTexCoordFromIndex(baseTexel + 1), 0);

    NpcInfo info;
    info.elevation = decodeSignedU16(data1.a);
    info.footprintHalf = float(data1.b >> 8);

    info.tilePos = vec2(decodeSignedU16(data.r), decodeSignedU16(data.g));
    info.plane = data.b & 0x3u;
    info.rotation = data.b >> 2;

    // Unpack per-actor HSL override from 2nd texel
    // R: hue(7) | sat(7) << 7,  G: lum(7) | amount(8) << 7
    info.hslOverride = vec4(
        float(int(data1.r) & 0x7F),           // hue (0-127)
        float((int(data1.r) >> 7) & 0x7F),    // sat (0-127)
        float(int(data1.g) & 0x7F),           // lum (0-127)
        float((int(data1.g) >> 7) & 0xFF)     // amount (0-255)
    );
    // B: its fade (0-255)
    info.transparency = float(data1.b & 0xFFu) / 255.0;

    return info;
}

mat4 rotationY( in float angle ) {
    return mat4(cos(angle),        0,        sin(angle),    0,
                         0,        1.0,             0,    0,
                -sin(angle),    0,        cos(angle),    0,
                        0,         0,                0,    1);
}

void main() {
    NpcInfo npcInfo = decodeNpcInfo(getDrawId() + u_npcDataOffset);
    Vertex vertex = decodeVertex(a_vertex.x, a_vertex.y, a_vertex.z, u_brightness, npcInfo.hslOverride);
    vertex.pos += vec3(float(a_positionFraction & 1023u), -float((a_positionFraction >> 10u) & 1023u), float((a_positionFraction >> 20u) & 1023u)) / 1024.0;
    if (a_label > 0.5) {
        int texel = (int(a_label + 0.5) - 1) * 3;
        vec4 r0 = texelFetch(u_poseTexture, ivec2(texel, u_poseRow), 0);
        vec4 r1 = texelFetch(u_poseTexture, ivec2(texel + 1, u_poseRow), 0);
        vec4 r2 = texelFetch(u_poseTexture, ivec2(texel + 2, u_poseRow), 0);
        g_skinLinear = transpose(mat3(r0.xyz, r1.xyz, r2.xyz));
        if (u_npcVertexPose) {
            vertex.pos = texelFetch(u_npcVertexPoses, ivec2(int(a_poseVertex), u_poseRow), 0).xyz;
        } else {
            vec3 p = vertex.pos;
            vertex.pos = vec3(dot(r0.xyz, p) + r0.w, dot(r1.xyz, p) + r1.w, dot(r2.xyz, p) + r2.w);
        }
    }

    v_color = vertex.color;

    Material material = getMaterial(vertex.textureId);
    vec2 textureAnimation = vec2(material.animU, material.animV);

    if (u_isNewTextureAnim > 0.5) {
        v_texCoord = vertex.texCoord + mod(mod(u_currentTime, 128.0) * textureAnimation / 64.0, 1.0);
    } else {
        v_texCoord = vertex.texCoord + (u_currentTime / 0.02) * textureAnimation * TEXTURE_ANIM_UNIT;
    }
    v_texId = vertex.textureId;
    v_alphaCutOff = material.alphaCutOff;

    vec4 localPos = vec4(vertex.pos, 1.0) * rotationY(float(npcInfo.rotation) * RS_TO_RADIANS) + vec4(npcInfo.tilePos.x, 0, npcInfo.tilePos.y, 0.0);

    localPos.y -= getActorFootprintHeight(npcInfo.tilePos, npcInfo.plane, npcInfo.footprintHalf);
    localPos.y -= u_modelYOffset;
    localPos.y -= npcInfo.elevation;
    vec4 groundedPos = localPos;

    localPos /= vec4(vec3(128.0), 1.0);

    localPos += vec4(vec3(u_mapPos.x, 0, u_mapPos.y) * vec3(64), 0);
    v_worldUv = localPos.xz;
    v_worldPos = localPos.xyz;

    float loadAlpha = smoothstep(0.0, 1.0, min((u_currentTime - u_timeLoaded), 1.0));
    float isLoading = when_neq(loadAlpha, 1.0);

    // Boat decks are drawn from their own deck coordinates, so their distance to the player
    // can't be measured here; decks are always around the player, so leave them unfogged.
    bool isWorldEntityDraw = u_worldEntityTransform != mat4(1.0);
    v_fogAmount = isWorldEntityDraw ? 0.0 : sceneFogFactor(localPos.xyz);
    v_fogAmount = isLoading * max(1.0 - loadAlpha, v_fogAmount) +
        (1.0 - isLoading) * v_fogAmount;

    // View-space position
    vec4 viewPos = u_worldEntityTransform * (u_viewMatrix * localPos);

    // Depth layering (pre-projection)
    const float PLANE_LAYER_EPSILON      = 0.01;     // plane separation
    // Plane-based separation
    viewPos.z += float(npcInfo.plane) * PLANE_LAYER_EPSILON;

    applyPriorityDepthBias(viewPos, vertex.priority);

    // This program draws spot animations too. One drawn on the floor itself (no offset: a
    // graphic attached to a player, such as the Fishing cape's pool) has faces lying exactly in
    // the terrain; they and anything under them take the depth of a plane just above it, the
    // clearance NPCs stand at (actor.wgsl.ts gfxGroundOffset is the WebGPU side of this).
    const float GFX_FLOOR_CLEARANCE = 10.0;
    float floorOffset = u_modelYOffset == 0.0 ? -GFX_FLOOR_CLEARANCE : -u_modelYOffset;
    vec4 floorViewPos = actorFloorViewPos(viewPos, groundedPos, npcInfo.plane, floorOffset,
        u_worldEntityTransform * u_viewMatrix, u_projectionMatrix);
    vec4 floorClipPos = u_projectionMatrix * floorViewPos;
    gl_Position = u_projectionMatrix * viewPos;
    gl_Position.z = floorClipPos.z * gl_Position.w / floorClipPos.w;
    v_hslScreen = vec2(vertex.hsl, 1.0) * gl_Position.w;
    v_plane = float(npcInfo.plane);
    v_transparency = npcInfo.transparency;
}
