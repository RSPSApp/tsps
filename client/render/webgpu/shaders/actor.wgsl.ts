/**
 * WGSL port of the WebGL actor shaders for the WebGPU backend:
 *   client/render/shaders/npc.vert.glsl        -> vs_npc, vs_gfx (spot animations)
 *   client/render/shaders/projectile.vert.glsl -> vs_projectile
 *   client/render/shaders/player.vert.glsl     -> vs_player
 *   client/render/shaders/main.frag.glsl       -> fs_actor (water path omitted; actors never
 *                                                 take the floor-water branch)
 *
 * Self-contained bind group layout (does not touch bindings.ts):
 *   group(0) binding 0  SceneUniforms, same byte layout as main.vert.wgsl (reuses
 *                       WorldResources.sceneBindGroup via a group-equivalent layout)
 *   group(1) bindings 0,1,5  world atlas, material lookup and sampler (reuses
 *                       WorldResources.worldTextureBindGroup via a group-equivalent layout)
 *   group(2) binding 0  ActorUniforms (dynamic offset) per draw entry
 *   group(2) binding 1  per-map r16sint height map, sampled for ground placement
 *   group(3) binding 0  RGBA16UI actor data texture (8 uint16 = 2 texels per actor)
 *   group(3) binding 1  RGBA32F player pose texture (3 texels per label, one row per pose)
 *
 * All kinds share the vertex decode, hsl/fog/height helpers, placement and the fragment shader;
 * players differ in their ground offset sign, depth-only priority bias and GPU posing.
 *
 * `ext` fills the scene-extension slots (../sceneExtension.ts) and `depth` emits the depth entries
 * (vs_*_depth + the extension's fs_depth) instead of the scene ones.
 *
 * Players can be posed on the GPU (port of player.vert.glsl's a_label/u_poseTexture path): the
 * rest-pose mesh carries each vertex's label + 1 at @location(1) and actorU.u_poseRow picks the
 * row of 3x4 label matrices in u_poseTexture (group(3) binding 1); a row < 0 means the mesh was
 * already posed on the CPU.
 */
import type { WebGPUSceneShaders } from "../sceneExtension";
import { SCENE_UNIFORMS_WGSL } from "./sceneUniforms.wgsl";
import { SCENE_FOG_WGSL } from "./sceneFog.wgsl";

const ACTOR_COMMON_WGSL = `
${SCENE_UNIFORMS_WGSL}

@group(1) @binding(0) var u_textures: texture_2d_array<f32>;
@group(1) @binding(1) var u_textureMaterials: texture_2d<u32>;
@group(1) @binding(5) var u_sampler: sampler;

struct ActorUniforms {
    u_mapPos: vec2<f32>,        // 0
    u_timeLoaded: f32,          // 8
    u_modelYOffset: f32,        // 12
    u_dataOffset: u32,          // 16 absolute actor-data index of this draw's first actor
    u_drawId: u32,              // 20 index within the group (0 for per-actor draws)
    u_subOffset: vec2<f32>,     // 24 projectile fractional tile offset
    u_sceneBorderSize: i32,     // 32
    u_worldEntityOpacity: f32,  // 36
    u_poseRow: i32,             // 40 GPU pose row, -1 when posed on the CPU
    // 1 when this draw is placed through u_worldEntityTransform (a boat deck): its local
    // coordinates can't be measured against the player, so fog is skipped like main.vert.wgsl.
    u_isWorldEntity: u32,       // 44
    u_pad2: vec4<f32>,          // 48..64
    // View-space deck placement for actors aboard a world entity (identity for normal maps):
    // the map-side twin of main.vert.wgsl's mapU.u_worldEntityTransform.
    u_worldEntityTransform: mat4x4<f32>, // 64..128
};

@group(2) @binding(0) var<storage, read> actorRows: array<ActorUniforms>;
var<private> actorU: ActorUniforms;
@group(2) @binding(1) var u_mapHeight: texture_2d_array<i32>;

@group(3) @binding(0) var u_actorData: texture_2d<u32>;
@group(3) @binding(1) var u_poseTexture: texture_2d<f32>;

const IDENTITY3: mat3x3<f32> = mat3x3<f32>(1.0, 0.0, 0.0, 0.0, 1.0, 0.0, 0.0, 0.0, 1.0);

const TEXTURE_ANIM_UNIT: f32 = 1.0 / 128.0;
const RS_TO_RADIANS: f32 = 0.00306796157;
const FOG_CORNER_ROUNDING: f32 = 0.0;

const PLANE_LAYER_EPSILON: f32 = 0.01;
const PRIORITY_LAYER_EPSILON: f32 = 0.015;
const TOP_PRIORITY_EXTRA_BIAS: f32 = 0.01;
// priority-depth.glsl: a worn item's decal (vertex alpha 255 - rank) lifts one layer step per rank.
const DECAL_RANK_BIAS: f32 = 0.015;

const tileSize: i32 = 128;
const tileSizeShift: u32 = 7u;

// branchless-logic.glsl
fn glslMod(x: f32, y: f32) -> f32 {
    return x - y * floor(x / y);
}

fn glslModVec2(x: vec2<f32>, y: vec2<f32>) -> vec2<f32> {
    return x - y * floor(x / y);
}

fn when_eq(x: f32, y: f32) -> f32 {
    return 1.0 - abs(sign(x - y));
}

fn when_neq(x: f32, y: f32) -> f32 {
    return abs(sign(x - y));
}

fn when_lt(x: f32, y: f32) -> f32 {
    return max(sign(y - x), 0.0);
}

fn when_gt(x: f32, y: f32) -> f32 {
    return max(sign(x - y), 0.0);
}

// hsl-to-rgb.glsl
fn hslToRgb(hsl: i32, brightness: f32) -> vec3<f32> {
    let onethird: f32 = 1.0 / 3.0;
    let twothird: f32 = 2.0 / 3.0;
    let rcpsixth: f32 = 6.0;

    let hue = f32(hsl >> 10) / 64.0 + 0.0078125;
    let sat = f32((hsl >> 7) & 0x7) / 8.0 + 0.0625;
    let lum = f32(hsl & 0x7f) / 128.0;

    var xt = vec3<f32>(
        rcpsixth * (hue - twothird),
        0.0,
        rcpsixth * (1.0 - hue),
    );

    xt = mix(xt, vec3<f32>(
        0.0,
        rcpsixth * (twothird - hue),
        rcpsixth * (hue - onethird),
    ), when_lt(hue, twothird));

    xt = mix(xt, vec3<f32>(
        rcpsixth * (onethird - hue),
        rcpsixth * hue,
        0.0,
    ), when_lt(hue, onethird));

    xt = min(xt, vec3<f32>(1.0));

    let sat2 = 2.0 * sat;
    let satinv = 1.0 - sat;
    let luminv = 1.0 - lum;
    let lum2m1 = (2.0 * lum) - 1.0;
    let ct = (sat2 * xt) + satinv;

    let rgb = mix((luminv * ct) + lum2m1, lum * ct, when_lt(lum, 0.5));

    return pow(rgb, vec3<f32>(brightness));
}

// unpack-float.glsl (GLSL int/uint overloads become distinct names)
fn unpackFloat11(v: u32) -> f32 {
    return 16.0 - f32(v) / 64.0;
}

// material.glsl
struct Material {
    animU: i32,
    animV: i32,
    alphaCutOff: f32,
    frameCount: i32,
    animSpeed: i32,
};

fn getMaterial(textureId: u32) -> Material {
    let data = textureLoad(u_textureMaterials, vec2<i32>(i32(textureId), 0), 0);
    let data1 = textureLoad(u_textureMaterials, vec2<i32>(i32(textureId), 1), 0);

    var material: Material;
    // The atlas is rgba8uint, but scroll velocities are signed bytes.
    material.animU = i32(data.r ^ 128u) - 128;
    material.animV = i32(data.g ^ 128u) - 128;
    material.alphaCutOff = f32(data.b & 0xFFu) / 255.0;
    material.frameCount = i32(data.a & 0xFFu);
    material.animSpeed = i32(data1.r & 0xFFu);
    if (material.frameCount == 0) {
        material.frameCount = 1;
    }
    return material;
}

// height-map.glsl
fn getTileHeight(x: i32, z: i32, plane: u32) -> i32 {
    return textureLoad(
        u_mapHeight,
        vec2<i32>(actorU.u_sceneBorderSize + x, actorU.u_sceneBorderSize + z),
        i32(plane),
        0,
    ).r * 8;
}

fn getHeightInterp(pos: vec2<f32>, plane: u32) -> f32 {
    let ipos = vec2<i32>(pos);
    let tileX = ipos.x >> tileSizeShift;
    let tileZ = ipos.y >> tileSizeShift;
    let offsetX = ipos.x & (tileSize - 1);
    let offsetZ = ipos.y & (tileSize - 1);
    let hSW = getTileHeight(tileX, tileZ, plane);
    let hSE = getTileHeight(tileX + 1, tileZ, plane);
    let hNW = getTileHeight(tileX, tileZ + 1, plane);
    let hNE = getTileHeight(tileX + 1, tileZ + 1, plane);

    var h0: i32;
    if (offsetX + offsetZ <= tileSize) {
        h0 = (hSW * tileSize + (hSE - hSW) * offsetX + (hNW - hSW) * offsetZ) >> tileSizeShift;
    } else {
        let rx = tileSize - offsetX;
        let rz = tileSize - offsetZ;
        h0 = (hNE * tileSize + (hNW - hNE) * rx + (hSE - hNE) * rz) >> tileSizeShift;
    }

    var h1: i32;
    if (offsetX <= offsetZ) {
        h1 = (hSW * tileSize + (hNW - hSW) * offsetZ + (hNE - hNW) * offsetX) >> tileSizeShift;
    } else {
        h1 = (hSW * tileSize + (hSE - hSW) * offsetX + (hNE - hSE) * offsetZ) >> tileSizeShift;
    }

    return f32(max(h0, h1));
}

// A tile's surface entry (TileSurface.ts), stored behind the four height layers: the kind in the
// low byte, TILE_SURFACE_WATER (0x100) on a water floor.
fn getTileSurfaceEntry(x: i32, z: i32, plane: u32) -> i32 {
    return textureLoad(
        u_mapHeight,
        vec2<i32>(actorU.u_sceneBorderSize + x, actorU.u_sceneBorderSize + z),
        i32(plane) + 4,
        0,
    ).r;
}

/** height-map.glsl getTileSurface: the kind is the entry's low byte. */
fn getTileSurface(x: i32, z: i32, plane: u32) -> i32 {
    return getTileSurfaceEntry(x, z, plane) & 0xFF;
}

/** height-map.glsl isWaterFloor: TileSurface.ts TILE_SURFACE_WATER on the tile under x/z. */
fn isWaterFloor(xz: vec2<f32>, plane: u32) -> bool {
    let tile = vec2<i32>(floor(xz / 128.0));
    return (getTileSurfaceEntry(tile.x, tile.y, plane) & 0x100) != 0;
}

// The ground of one tile at offset (0-1 across it), from its corners (SW, SE, NW, NE), as the
// native getTileHeight: on a plain tile the two triangles it is drawn with (split south-east to
// north-west), otherwise the smooth blend of its four corners.
fn actorTileHeight(h: vec4<f32>, surface: i32, offset: vec2<f32>) -> f32 {
    if (surface == 1) {
        if (offset.x + offset.y <= 1.0) {
            return h.x + (h.y - h.x) * offset.x + (h.z - h.x) * offset.y;
        }
        return h.w + (h.z - h.w) * (1.0 - offset.x) + (h.y - h.w) * (1.0 - offset.y);
    }
    return mix(mix(h.x, h.y, offset.x), mix(h.z, h.w, offset.x), offset.y);
}

fn getTileCornerHeights(tile: vec2<i32>, plane: u32) -> vec4<f32> {
    return vec4<f32>(
        f32(getTileHeight(tile.x, tile.y, plane)),
        f32(getTileHeight(tile.x + 1, tile.y, plane)),
        f32(getTileHeight(tile.x, tile.y + 1, plane)),
        f32(getTileHeight(tile.x + 1, tile.y + 1, plane)),
    );
}

// The ground under one point, for an actor. Terrain-depth correction keeps the rendered floor.
fn getActorHeightInterp(pos: vec2<f32>, plane: u32) -> f32 {
    let tilePos = pos / f32(tileSize);
    let tile = vec2<i32>(floor(tilePos));
    return actorTileHeight(getTileCornerHeights(tile, plane), getTileSurface(tile.x, tile.y, plane), fract(tilePos));
}

// Where an actor stands, as the native getMinTileHeightInRadius: on the highest ground under
// its footprint. That is its centre, the four points halfSize units out on each diagonal, and
// every tile corner inside that square. On a slope it stands on the high side, clear of the
// ground under its centre. halfSize 0 is the ground under the centre alone.
fn getActorFootprintHeight(pos: vec2<f32>, plane: u32, halfSize: f32) -> f32 {
    if (halfSize < 0.5) {
        return getActorHeightInterp(pos, plane);
    }
    let low = (pos - vec2<f32>(halfSize)) / f32(tileSize);
    let high = (pos + vec2<f32>(halfSize)) / f32(tileSize);
    let lowTile = vec2<i32>(floor(low));
    let highTile = vec2<i32>(floor(high));
    if (lowTile.x == highTile.x && lowTile.y == highTile.y) {
        // The whole footprint is on one tile: its corners serve all five points.
        let h = getTileCornerHeights(lowTile, plane);
        let surface = getTileSurface(lowTile.x, lowTile.y, plane);
        let a = fract(low);
        let b = fract(high);
        var one = actorTileHeight(h, surface, fract(pos / f32(tileSize)));
        one = max(one, actorTileHeight(h, surface, a));
        one = max(one, actorTileHeight(h, surface, vec2<f32>(a.x, b.y)));
        one = max(one, actorTileHeight(h, surface, vec2<f32>(b.x, a.y)));
        return max(one, actorTileHeight(h, surface, b));
    }
    var height = getActorHeightInterp(pos, plane);
    height = max(height, getActorHeightInterp(pos + vec2<f32>(-halfSize, -halfSize), plane));
    height = max(height, getActorHeightInterp(pos + vec2<f32>(-halfSize, halfSize), plane));
    height = max(height, getActorHeightInterp(pos + vec2<f32>(halfSize, -halfSize), plane));
    height = max(height, getActorHeightInterp(pos + vec2<f32>(halfSize, halfSize), plane));
    for (var x = lowTile.x + 1; x <= highTile.x; x++) {
        for (var z = lowTile.y + 1; z <= highTile.y; z++) {
            height = max(height, f32(getTileHeight(x, z, plane)));
        }
    }
    return height;
}

${SCENE_FOG_WGSL}

// vertex.glsl
struct Vertex {
    pos: vec3<f32>,
    color: vec4<f32>,
    // The packed HSL after overrides, for the per-pixel palette lookup.
    hsl: f32,
    texCoord: vec2<f32>,
    textureId: u32,
    priority: u32,
};

fn applyHslOverride(hsl: i32, hslOverride: vec4<f32>) -> i32 {
    // Native: a signed byte amount, and -1 components (127 once packed in 7 bits) are left alone.
    if (hslOverride.w <= 0.0 || hslOverride.w > 127.0) {
        return hsl;
    }

    var hue = (hsl >> 10) & 63;
    var sat = (hsl >> 7) & 7;
    var lum = hsl & 127;
    let iAmount = i32(hslOverride.w);

    if (hslOverride.x >= 0.0 && hslOverride.x < 127.0) {
        hue += (iAmount * (i32(hslOverride.x) - hue)) >> 7;
    }
    if (hslOverride.y >= 0.0 && hslOverride.y < 127.0) {
        sat += (iAmount * (i32(hslOverride.y) - sat)) >> 7;
    }
    if (hslOverride.z >= 0.0 && hslOverride.z < 127.0) {
        lum += (iAmount * (i32(hslOverride.z) - lum)) >> 7;
    }

    return (hue << 10) | (sat << 7) | lum;
}

fn decodeVertex(v0: u32, v1: u32, v2: u32, brightness: f32, actorHslOverride: vec4<f32>) -> Vertex {
    let x = f32(i32((v0 >> 17u) & 0x7FFFu) - 0x4000);
    let u = unpackFloat11(((v0 >> 11u) & 0x3Fu) | ((v2 & 0x1Fu) << 6u));
    let v = unpackFloat11(v0 & 0x7FFu);

    let y = -f32(i32(v1 & 0x7FFFu) - 0x4000);
    var hsl = i32((v1 >> 15u) & 0xFFFFu);
    let isTextured = f32((v1 >> 31u) & 0x1u);
    let textureId = f32((hsl >> 7) | i32(((v2 >> 5u) & 0x1u) << 9u)) * isTextured;

    // Actor override first, then scene override, then hslToRgb (OSRS order).
    // Textured faces are never overridden natively, and one override applies, not both.
    let texturedLight = hsl & 0x7F;
    let sceneOverride = scene.u_sceneHslOverride.w > 0.0 && scene.u_sceneHslOverride.w <= 127.0;
    if (sceneOverride) {
        hsl = applyHslOverride(hsl, scene.u_sceneHslOverride);
    } else {
        hsl = applyHslOverride(hsl, actorHslOverride);
    }

    let z = f32(i32((v2 >> 17u) & 0x7FFFu) - 0x4000);
    let alpha = f32((v2 >> 9u) & 0xFFu) / 255.0;
    let priority = (v2 >> 6u) & 0x7u;

    let color = vec4<f32>(when_eq(textureId, 0.0)) * vec4<f32>(hslToRgb(hsl, brightness), alpha)
        + vec4<f32>(when_neq(textureId, 0.0)) * vec4<f32>(vec3<f32>(f32(texturedLight) / 128.0), alpha);

    return Vertex(vec3<f32>(x, y, z), color, f32(hsl), vec2<f32>(u, v), u32(textureId), priority);
}

fn getDataTexCoordFromIndex(index: i32) -> vec2<i32> {
    return vec2<i32>(index % 16, index / 16);
}

fn decodeSignedU16(value: u32) -> f32 {
    if ((value & 0x8000u) != 0u) {
        return f32(i32(value) - 65536);
    }
    return f32(i32(value));
}

struct ActorInfo {
    elevation: f32,
    tilePos: vec2<f32>,
    plane: u32,
    rotation: u32,
    hslOverride: vec4<f32>,
    // Its fade (OSRS npc transparency): 0 opaque to 1 invisible.
    transparency: f32,
    // Drawn as the water's surface (ActorWaterFade.ts).
    noWaterFade: bool,
    // Drawn flat under a boat (ActorFlatten.ts).
    flattened: bool,
    // Half its footprint, in units (0: the ground under its centre).
    footprintHalf: f32,
};

fn decodeActorInfo(index: i32) -> ActorInfo {
    let baseTexel = index * 2;
    let data = textureLoad(u_actorData, getDataTexCoordFromIndex(baseTexel), 0);
    let data1 = textureLoad(u_actorData, getDataTexCoordFromIndex(baseTexel + 1), 0);

    var info: ActorInfo;
    info.elevation = decodeSignedU16(data1.a);
    info.tilePos = vec2<f32>(decodeSignedU16(data.r), decodeSignedU16(data.g));
    info.plane = data.b & 0x3u;
    info.rotation = data.b >> 2u;
    info.hslOverride = vec4<f32>(
        f32(i32(data1.r) & 0x7F),
        f32((i32(data1.r) >> 7) & 0x7F),
        f32(i32(data1.g) & 0x7F),
        f32((i32(data1.g) >> 7) & 0xFF),
    );
    info.noWaterFade = (data1.g & 0x8000u) != 0u;
    info.flattened = (data1.r & 0x4000u) != 0u;
    info.transparency = f32(data1.b & 0xFFu) / 255.0;
    info.footprintHalf = f32(data1.b >> 8u);
    return info;
}

struct ProjectileInfo {
    tilePos: vec2<f32>,
    plane: u32,
    yaw: u32,
    pitch: u32,
    roll: u32,
};

fn decodeProjectileInfo(index: i32) -> ProjectileInfo {
    let data = textureLoad(u_actorData, getDataTexCoordFromIndex(index * 2), 0);
    let pitchHi = (data.b >> 13u) & 0x7u;
    let pitchLo = (data.a >> 9u) & 0xfu;
    return ProjectileInfo(
        vec2<f32>(decodeSignedU16(data.r), decodeSignedU16(data.g)) + actorU.u_subOffset,
        data.b & 0x3u,
        (data.b >> 2u) & 0x7ffu,
        ((pitchHi << 4u) | pitchLo) << 4u,
        ((data.a >> 13u) & 0x7u) << 8u,
    );
}

// GLSL row-vector matrix multiply (v * M) reproduced with WGSL matrices, which are
// also column-major: result[j] = dot(v, M[j]).
fn glslRowMul(v: vec4<f32>, m: mat4x4<f32>) -> vec4<f32> {
    return vec4<f32>(dot(v, m[0]), dot(v, m[1]), dot(v, m[2]), dot(v, m[3]));
}

fn rotationY(angle: f32) -> mat4x4<f32> {
    let c = cos(angle);
    let s = sin(angle);
    return mat4x4<f32>(
        vec4<f32>(c, 0.0, s, 0.0),
        vec4<f32>(0.0, 1.0, 0.0, 0.0),
        vec4<f32>(-s, 0.0, c, 0.0),
        vec4<f32>(0.0, 0.0, 0.0, 1.0),
    );
}

fn rotationX(angle: f32) -> mat4x4<f32> {
    let c = cos(angle);
    let s = sin(angle);
    return mat4x4<f32>(
        vec4<f32>(1.0, 0.0, 0.0, 0.0),
        vec4<f32>(0.0, c, -s, 0.0),
        vec4<f32>(0.0, s, c, 0.0),
        vec4<f32>(0.0, 0.0, 0.0, 1.0),
    );
}

fn rotationZ(angle: f32) -> mat4x4<f32> {
    let c = cos(angle);
    let s = sin(angle);
    return mat4x4<f32>(
        vec4<f32>(c, -s, 0.0, 0.0),
        vec4<f32>(s, c, 0.0, 0.0),
        vec4<f32>(0.0, 0.0, 1.0, 0.0),
        vec4<f32>(0.0, 0.0, 0.0, 1.0),
    );
}

fn applyPriorityDepthBias(viewPos: vec4<f32>, priority: u32) -> vec4<f32> {
    let priorityBand = priority & 0x7u;
    if (priorityBand == 0u) {
        return viewPos;
    }
    var layer = f32(priorityBand);
    if (priorityBand == 7u) {
        layer += TOP_PRIORITY_EXTRA_BIAS / PRIORITY_LAYER_EPSILON;
    }
    var out = viewPos;
    out.z += layer * PRIORITY_LAYER_EPSILON;
    return out;
}

/** height-map.glsl actorFloorY: the floor's y under a local x/z, with the actor's ground offset. */
fn actorFloorY(xz: vec2<f32>, plane: u32, groundOffset: f32) -> f32 {
    return -getHeightInterp(xz, plane) + groundOffset;
}

/** height-map.glsl actorWaterDepth: how far a point lies under its water's surface, 0 off water. */
fn actorWaterDepth(localPos: vec4<f32>, plane: u32) -> f32 {
    if (!isWaterFloor(localPos.xz, plane)) {
        return 0.0;
    }
    return max(localPos.y + getHeightInterp(localPos.xz, plane), 0.0);
}

// main.frag.glsl ACTOR_WATER_VISIBILITY / actorWaterVisibility.
const ACTOR_WATER_VISIBILITY: f32 = 0.6 * 128.0;
fn actorWaterVisibility(depth: f32) -> f32 {
    return clamp(1.0 - depth / ACTOR_WATER_VISIBILITY, 0.0, 1.0);
}

// The floor a spot animation sinks under, as an offset from the terrain (y is down, so
// negative is up). A graphic drawn on the floor itself (offset 0: one attached to a player) has
// faces lying exactly in the terrain; they and anything under them take the depth of a plane
// this far above it, the clearance NPCs stand at. A graphic lowered on purpose keeps its floor.
const GFX_FLOOR_CLEARANCE: f32 = 10.0;
fn gfxGroundOffset(modelYOffset: f32) -> f32 {
    if (modelYOffset < 0.0) {
        return -modelYOffset;
    }
    return -max(modelYOffset, GFX_FLOOR_CLEARANCE);
}

const ACTOR_FLOOR_MARCH_STEP: f32 = 8.0;
const ACTOR_FLOOR_MARCH_STEPS: i32 = 128;
const ACTOR_FLOOR_BISECTIONS: i32 = 10;
const ACTOR_SUNK_SPREAD: f32 = 0.75;
const ACTOR_SUNK_SPREAD_DEPTH: f32 = 128.0;
const ACTOR_SUNK_CLEARANCE: f32 = 10.0;

/** height-map.glsl sunkFloorShift: how far under the floor a sunk vertex comes up (deck heights not counted). */
fn sunkFloorShift(depth: f32, groundOffset: f32) -> f32 {
    let clearance = clamp(-groundOffset, 0.0, ACTOR_SUNK_CLEARANCE);
    return clearance * ACTOR_SUNK_SPREAD * depth / (depth + ACTOR_SUNK_SPREAD_DEPTH);
}

/**
 * height-map.glsl actorFloorViewPos: for an actor vertex below the floor, the view-space point
 * where its line of sight first comes up through the floor (marched to a bracket, then bisected),
 * a little under it for a deeper vertex so the sunk parts keep their order.
 */
fn actorFloorViewPos(viewPos: vec4<f32>, localPos: vec4<f32>, plane: u32, floorOffset: f32,
        worldToView: mat4x4<f32>, projection: mat4x4<f32>) -> vec4<f32> {
    let sunkDepth = localPos.y - actorFloorY(localPos.xz, plane, floorOffset);
    if (sunkDepth <= 0.0) {
        return viewPos;
    }
    let groundOffset = floorOffset + sunkFloorShift(sunkDepth, floorOffset);
    let ortho = projection[3][3] > 0.5;
    let towardEye = select(-viewPos.xyz, vec3<f32>(0.0, 0.0, 1.0), ortho);
    let ray = transpose(mat3x3<f32>(worldToView[0].xyz, worldToView[1].xyz, worldToView[2].xyz)) * towardEye * 128.0;
    let stepT = ACTOR_FLOOR_MARCH_STEP / max(length(ray), 0.001);
    let maxT = select(0.999, 1.0e6, ortho);
    var under = 0.0;
    var over = -1.0;
    for (var i = 1; i <= ACTOR_FLOOR_MARCH_STEPS; i++) {
        let t = min(f32(i) * stepT, maxT);
        let p = localPos.xyz + ray * t;
        if (p.y <= actorFloorY(p.xz, plane, groundOffset)) {
            over = t;
            break;
        }
        under = t;
        if (t >= maxT) {
            break;
        }
    }
    if (over < 0.0) {
        return viewPos;
    }
    for (var i = 0; i < ACTOR_FLOOR_BISECTIONS; i++) {
        let mid = 0.5 * (under + over);
        let p = localPos.xyz + ray * mid;
        if (p.y <= actorFloorY(p.xz, plane, groundOffset)) {
            over = mid;
        } else {
            under = mid;
        }
    }
    return vec4<f32>(viewPos.xyz + towardEye * over, viewPos.w);
}

// How far a scrolling texture has moved, in texture widths (animU, animV from its material).
fn textureScroll(animation: vec2<f32>) -> vec2<f32> {
    if (scene.u_isNewTextureAnim > 0.5) {
        return glslModVec2(glslMod(scene.u_currentTime, 128.0) * animation / 64.0, vec2<f32>(1.0));
    }
    return (scene.u_currentTime / 0.02) * animation * TEXTURE_ANIM_UNIT;
}

fn actorTextureAnimation(vertex: Vertex) -> vec2<f32> {
    let material = getMaterial(vertex.textureId);
    let textureAnimation = vec2<f32>(f32(material.animU), f32(material.animV));
    return vertex.texCoord + textureScroll(textureAnimation);
}

fn actorFogAmount(localPos: vec4<f32>) -> f32 {
    if (actorU.u_isWorldEntity != 0u) {
        return 0.0;
    }
    let loadAlpha = smoothstep(0.0, 1.0, min(scene.u_currentTime - actorU.u_timeLoaded, 1.0));
    let isLoading = when_neq(loadAlpha, 1.0);
    var fogAmount = sceneFogFactor(localPos.xyz);
    fogAmount = isLoading * max(1.0 - loadAlpha, fogAmount) + (1.0 - isLoading) * fogAmount;
    return fogAmount;
}
`;

type ActorKind = "npc" | "gfx" | "player" | "projectile";

/** Actor geometry carries normal/base HSL and fractional position words. */
const WIDE_KINDS: ReadonlySet<ActorKind> = new Set(["npc", "player", "gfx", "projectile"]);

/**
 * WGSL statements that decode and place one actor vertex. Defines `vertex`, `actorRotation`,
 * `actorHslOverride`, `poseLinear`, `localPos`, `viewPos` and `clipPosition` (the scene pass's
 * WebGPU clip position); the depth entries reuse everything but `clipPosition`.
 */
function placement(kind: ActorKind): string {
    const player = kind === "player";
    const projectile = kind === "projectile";
    const info = projectile
        ? `
    let info = decodeProjectileInfo(i32(actorU.u_dataOffset + actorU.u_drawId));
    let actorRotation = info.yaw;
    let actorHslOverride = vec4<f32>(-1.0, -1.0, -1.0, 0.0);
    let actorTransparency = 0.0;`
        : `
    let info = decodeActorInfo(i32(actorU.u_dataOffset + actorU.u_drawId));
    let actorRotation = info.rotation;
    let actorHslOverride = info.hslOverride;
    let actorTransparency = info.transparency;`;
    const localVertex = projectile
        ? `glslRowMul(glslRowMul(vec4<f32>(vertex.pos, 1.0),
            rotationZ(f32(info.roll) * RS_TO_RADIANS)), rotationX(f32(info.pitch) * RS_TO_RADIANS))`
        : "vec4<f32>(vertex.pos, 1.0)";
    // player.vert.glsl: GPU-posed vertices are moved by their label's pose matrix, whose
    // rotation also turns their rest-pose normals (poseLinear).
    const fraction = WIDE_KINDS.has(kind)
        ? `vertex.pos += vec3<f32>(f32(a_positionFraction & 1023u), -f32((a_positionFraction >> 10u) & 1023u), f32((a_positionFraction >> 20u) & 1023u)) / 1024.0;` : "";
    const pose = (player || kind === "npc")
        ? `
    var vertex = decodeVertex(a_vertex.x, a_vertex.y, a_vertex.z, scene.u_brightness, actorHslOverride);
    ${fraction}
    var poseLinear = IDENTITY3;
    if (a_label > 0u && actorU.u_poseRow >= 0) {
        let texel = i32(a_label - 1u) * 3;
        let r0 = textureLoad(u_poseTexture, vec2<i32>(texel, actorU.u_poseRow), 0);
        let r1 = textureLoad(u_poseTexture, vec2<i32>(texel + 1, actorU.u_poseRow), 0);
        let r2 = textureLoad(u_poseTexture, vec2<i32>(texel + 2, actorU.u_poseRow), 0);
        let p = vertex.pos;
        vertex.pos = vec3<f32>(dot(r0.xyz, p) + r0.w, dot(r1.xyz, p) + r1.w, dot(r2.xyz, p) + r2.w);
        poseLinear = transpose(mat3x3<f32>(r0.xyz, r1.xyz, r2.xyz));
    }`
        : `
    var vertex = decodeVertex(a_vertex.x, a_vertex.y, a_vertex.z, scene.u_brightness, actorHslOverride);
    ${fraction}
    let poseLinear = IDENTITY3;`;
    // npc/player.vert.glsl: parts sunk below the floor take the floor's depth where they show
    // (actorFloorViewPos), and the player's equipment face layer biases projected depth only;
    // both keep the original screen position and perspective.
    // Spot animations sink too. OSRS paints a graphic over the floor whatever lies under
    // it (the Fishing cape's pool is drawn on the floor and below it), so a graphic's parts on
    // or under the floor take the depth of a plane just above it (gfxGroundOffset).
    const gfx = kind === "gfx";
    const sinks = player || kind === "npc" || gfx;
    const groundOffset = player
        ? "actorU.u_modelYOffset"
        : gfx
        ? "gfxGroundOffset(actorU.u_modelYOffset)"
        : "-actorU.u_modelYOffset";
    const floorView = (pos: string) =>
        `actorFloorViewPos(${pos}, groundedPos, info.plane, ${groundOffset},
        actorU.u_worldEntityTransform * scene.u_viewMatrix, scene.u_projectionMatrix)`;
    const clip = player
        ? `
    var depthViewPos = applyPriorityDepthBias(${floorView("viewPos")}, vertex.priority);
    let decalRank = 255u - ((a_vertex.z >> 9u) & 0xFFu);
    if (decalRank >= 1u && decalRank <= 3u) {
        vertex.color.a = 1.0;
        depthViewPos.z += f32(decalRank) * DECAL_RANK_BIAS;
    }
    let clip = scene.u_projectionMatrix * viewPos;
    let depthClip = scene.u_projectionMatrix * depthViewPos;
    let playerZ = depthClip.z * clip.w / depthClip.w;
    let clipPosition = vec4<f32>(clip.x, clip.y, (playerZ + clip.w) * 0.5, clip.w);`
        : sinks
        ? `
    viewPos = applyPriorityDepthBias(viewPos, vertex.priority);
    let clip = scene.u_projectionMatrix * viewPos;
    let floorClip = scene.u_projectionMatrix * ${floorView("viewPos")};
    let floorZ = floorClip.z * clip.w / floorClip.w;
    let clipPosition = vec4<f32>(clip.x, clip.y, (floorZ + clip.w) * 0.5, clip.w);`
        : `
    viewPos = applyPriorityDepthBias(viewPos, vertex.priority);
    let clip = scene.u_projectionMatrix * viewPos;
    let clipPosition = vec4<f32>(clip.x, clip.y, (clip.z + clip.w) * 0.5, clip.w);`;
    return `
    actorU = actorRows[a_instance];
${info}${pose}${kind === "npc" || kind === "gfx" ? `
    // OSRS scales a flattened NPC to a hundredth of its height, five units up.
    if (info.flattened) {
        vertex.pos.y = vertex.pos.y * 0.01 - 5.0;
    }` : ""}

    var localPos = glslRowMul(
        ${localVertex},
        rotationY(f32(actorRotation) * RS_TO_RADIANS),
    ) + vec4<f32>(info.tilePos.x, 0.0, info.tilePos.y, 0.0);

    localPos.y -= getActorFootprintHeight(info.tilePos, info.plane, ${projectile ? "0.0" : "info.footprintHalf"});
    localPos.y ${player ? "+=" : "-="} actorU.u_modelYOffset;${!projectile ? `
    localPos.y -= info.elevation;` : ""}${sinks ? `
    let groundedPos = localPos;` : ""}

    localPos /= vec4<f32>(128.0, 128.0, 128.0, 1.0);
    localPos += vec4<f32>(actorU.u_mapPos.x * 64.0, 0.0, actorU.u_mapPos.y * 64.0, 0.0);

    var viewPos = actorU.u_worldEntityTransform * (scene.u_viewMatrix * localPos);
    viewPos.z += f32(info.plane) * PLANE_LAYER_EPSILON;${clip}`;
}

function vertexParams(kind: ActorKind, ext?: WebGPUSceneShaders): string {
    const wide = WIDE_KINDS.has(kind);
    const fraction = wide ? ", @location(3) a_positionFraction: u32" : "";
    const pose = kind === "player" || kind === "npc" ? ", @location(1) a_label: u32" : "";
    const material = ext?.actor.materialAttribute ? ", @location(4) a_hdMaterial: u32" : "";
    return `@builtin(instance_index) a_instance: u32, @location(0) a_vertex: vec${wide ? 4 : 3}<u32>${fraction}${pose}${material}`;
}

function sceneVertexEntry(kind: ActorKind, alpha: boolean, ext?: WebGPUSceneShaders): string {
    return `
@vertex
fn vs_${kind}(${vertexParams(kind, ext)}${ext?.actor.vertexIndex ? ', @builtin(vertex_index) vertex_index: u32' : ''}) -> ActorVertexOutput {${placement(kind)}
    let extraWord = ${WIDE_KINDS.has(kind) ? "a_vertex.w" : "0u"};

    var out: ActorVertexOutput;
    out.position = clipPosition;
    out.v_color = vertex.color;
    out.v_hsl = vertex.hsl;
    out.v_texCoord = actorTextureAnimation(vertex);
    out.v_texId = vertex.textureId;
    out.v_alphaCutOff = getMaterial(vertex.textureId).alphaCutOff;
    out.v_fogAmount = actorFogAmount(localPos);
    out.v_transparency = ${kind === "gfx" && !alpha
        // npc.vert.glsl u_opaqueGraphic: opaque faces blend for the water, not for their NPC's fade.
        ? "0.0"
        : "actorTransparency"};
    out.v_waterDepth = ${kind === "npc" || kind === "gfx"
        ? "select(actorWaterDepth(groundedPos, info.plane), 0.0, actorU.u_isWorldEntity != 0u || info.noWaterFade)"
        : "0.0"};
    out.v_visualHueShift = actorU.u_pad2.x;
${ext?.actor.vertex ?? ""}
    return out;
}
`;
}

function depthVertexEntry(kind: ActorKind, ext?: WebGPUSceneShaders): string {
    return `
@vertex
fn vs_${kind}_depth(${vertexParams(kind, ext)}) -> DepthVertexOutput {${placement(kind)}
    var out: DepthVertexOutput;
    out.position = sceneDepthPosition(viewPos);
    out.v_color = vertex.color;
    out.v_texCoord = actorTextureAnimation(vertex);
    out.v_texId = vertex.textureId;
    out.v_terrain = 0u;
${ext?.actor.depthVertex ?? ""}
    return out;
}
`;
}

function fragmentWgsl(alpha: boolean, ext?: WebGPUSceneShaders): string {
    const slots = ext?.actor;
    const textureId = slots?.textureId ?? "input.v_texId";
    const textureUv = slots?.textureUv ?? "nativeTextureUv(input.v_texId, input.v_texCoord)";
    const textureAlpha = slots?.textureAlpha ?? "textureColor.a * input.v_color.a";
    const alphaTest = alpha
        ? slots?.transparentAlphaTest ?? `(${textureId} == 0u && alpha < 0.01) || (textureColor.a < input.v_alphaCutOff)`
        : slots?.opaqueAlphaTest;
    const discardBlock = alphaTest ? `    if (${alphaTest}) { discard; }` : "";

    return `
// brightness.glsl: textures are uploaded at gamma 1.0; apply native gamma once,
// then ordinary vertex lighting. White untextured samples preserve the HSL palette.
fn applyBrightness(texel: vec3<f32>, lit: vec3<f32>) -> vec3<f32> {
    return pow(max(texel, vec3<f32>(0.0)), vec3<f32>(scene.u_brightness)) * lit;
}


fn shiftVisualHue(rgb:vec3<f32>,turns:f32)->vec3<f32>{
    if(turns==0.0){return rgb;}
    let high=max(rgb.r,max(rgb.g,rgb.b));let low=min(rgb.r,min(rgb.g,rgb.b));let chroma=high-low;
    if(chroma<0.000001){return rgb;}
    var hue=(rgb.r-rgb.g)/chroma+4.0;
    if(high==rgb.r){hue=(rgb.g-rgb.b)/chroma;}else if(high==rgb.g){hue=(rgb.b-rgb.r)/chroma+2.0;}
    hue=glslMod(hue+turns*6.0,6.0);let x=chroma*(1.0-abs(glslMod(hue,2.0)-1.0));
    var shifted=vec3<f32>(chroma,0.0,x);
    if(hue<1.0){shifted=vec3<f32>(chroma,x,0.0);}else if(hue<2.0){shifted=vec3<f32>(x,chroma,0.0);}else if(hue<3.0){shifted=vec3<f32>(0.0,chroma,x);}else if(hue<4.0){shifted=vec3<f32>(0.0,x,chroma);}else if(hue<5.0){shifted=vec3<f32>(x,0.0,chroma);}
    return shifted+vec3<f32>(low);
}

// The native rasterizer clamps a texture's U to its first and last column and repeats only V, so
// a face that runs past the edge keeps the edge column (the leaf texture's transparent fringe)
// instead of starting the texture again. Scrolling textures move their pixels after that clamp:
// v_texCoord already carries the scroll, so take it off, clamp, and put it back.
fn nativeTextureUv(textureId: u32, texCoord: vec2<f32>) -> vec2<f32> {
    if (textureId == 0u) {
        return texCoord;
    }
    // The atlas is rgba8uint, but scroll velocities are signed bytes.
    let animU = i32(textureLoad(u_textureMaterials, vec2<i32>(i32(textureId), 0), 0).r ^ 128u) - 128;
    var scrollU = 0.0;
    if (animU != 0) {
        scrollU = textureScroll(vec2<f32>(f32(animU), 0.0)).x;
    }
    let halfTexel = 0.5 / f32(textureDimensions(u_textures).x);
    var u = texCoord.x - scrollU;
    if (u < 0.0 || u >= 1.0) {
        u = clamp(u, halfTexel, 1.0 - halfTexel);
    }
    return vec2<f32>(u + scrollU, texCoord.y);
}

// World textures are read texel-exact (nearest, repeat-wrapped), like the software rasterizer and
// the WebGL renderer's default filter: linear sampling blurs texels on close-up walls and floors.
// The shared u_sampler stays linear for the water textures.
fn loadWorldTexel(texCoord: vec2<f32>, layer: i32) -> vec4<f32> {
    let size = vec2<i32>(textureDimensions(u_textures).xy);
    let texel = min(vec2<i32>(fract(texCoord) * vec2<f32>(size)), size - vec2<i32>(1));
    return textureLoad(u_textures, texel, layer, 0);
}

fn sampleModelTexture(textureId: u32, texCoord: vec2<f32>) -> vec4<f32> {
    if (textureId == 0u) {
        return vec4<f32>(1.0);
    }
    return loadWorldTexel(texCoord, i32(textureId)).bgra;
}

@fragment
fn fs_actor(input: ActorVertexOutput, @builtin(front_facing) front_facing: bool) -> @location(0) vec4<f32> {
    var textureColor = vec4<f32>(1.0);
${slots?.textureSample ?? "    textureColor = sampleModelTexture(input.v_texId, nativeTextureUv(input.v_texId, input.v_texCoord));"}
    var alpha = ${textureAlpha};
${discardBlock}
    let material = getMaterial(${textureId});
    let frameCount = max(material.frameCount, 1);
    if (${textureId} != 0u && frameCount > 1 && (${slots?.animateTexture ?? "true"})) {
        let frameSpeed = f32(max(material.animSpeed, 1));
        let frameT = glslMod(scene.u_currentTime * frameSpeed, f32(frameCount));
        let frame0 = floor(frameT);
        let frame1 = glslMod(frame0 + 1.0, f32(frameCount));
        let tMix = fract(frameT);
        let tex0 = loadWorldTexel(${textureUv}, i32(f32(${textureId}) + frame0)).bgra;
        let tex1 = loadWorldTexel(${textureUv}, i32(f32(${textureId}) + frame1)).bgra;
        textureColor = mix(tex0, tex1, tMix);
        alpha = ${textureAlpha};
    }

    let banding = max(scene.u_colorBanding, 1.0);
    var vertexRgb = input.v_color.rgb;
    if (input.v_texId == 0u && scene.u_smoothBanding < 0.5) {
        // Native interpolates the packed HSL across the face in screen space and reads the
        // palette per pixel.
        vertexRgb = hslToRgb(i32(input.v_hsl + 0.02), scene.u_brightness);
    }
    var paletteColor = round(vertexRgb * banding) / banding;
${slots?.palette ?? ""}
    var surface = applyBrightness(textureColor.rgb, paletteColor);

    surface = shiftVisualHue(surface, input.v_visualHueShift);
    var fog = clamp(input.v_fogAmount, 0.0, 1.0);
    fog = smoothstep(0.0, 1.0, fog);
    var fogColor = scene.u_skyColor.rgb;
${slots?.shade ?? ""}
    let finalRgb = mix(surface, fogColor, fog);

    // A fading NPC is alpha blended as a whole, as the native client: every face's transparency
    // moves toward 253 of 255 by the model's fade. The NPC pipelines blend in the opaque pass too.
    let fade = input.v_transparency * 255.0 / 256.0;
    alpha -= fade * max(alpha - 2.0 / 255.0, 0.0);
    // main.frag.glsl: under water an NPC shows only as far as the water lets it.
    if (input.v_waterDepth > 0.0) {
        alpha *= actorWaterVisibility(input.v_waterDepth);
        if (alpha < 1.0 / 255.0) {
            discard;
        }
    }

    // The extended pipeline feeds the extension's offscreen HDR target and must not clip;
    // the base pipeline writes the canvas display-referred as before.
    return vec4<f32>(${ext ? "finalRgb" : "clamp(finalRgb, vec3<f32>(0.0), vec3<f32>(1.0))"}, alpha);
}
`;
}

const ACTOR_KINDS: ActorKind[] = ["npc", "gfx", "player", "projectile"];

export const ACTOR_FRAGMENT_ENTRY = "fs_actor";
/** Writes 1 wherever a model covers the pixel: the Shader Effects prayer aura's player silhouette. */
export const ACTOR_MASK_FRAGMENT_ENTRY = "fs_mask";
const ACTOR_MASK_WGSL = `
@fragment
fn fs_mask(input: ActorVertexOutput) -> @location(0) vec4<f32> {
    var coverage = input.v_color.a;
    if (input.v_texId != 0u) {
        coverage = coverage * sampleModelTexture(input.v_texId, nativeTextureUv(input.v_texId, input.v_texCoord)).a;
    }
    if (coverage < 0.3) {
        discard;
    }
    return vec4<f32>(1.0);
}
`;
export const ACTOR_DEPTH_FRAGMENT_ENTRY = "fs_depth";

/** Vertex entry for an actor kind; `depth` picks the depth-pass entry. */
export function actorVertexEntry(kind: ActorKind, depth: boolean = false): string {
    return depth ? `vs_${kind}_depth` : `vs_${kind}`;
}

export type { ActorKind };

export interface ActorShaderOptions {
    /** Adds the WebGL actor alpha-program early-discard behaviour. */
    alpha: boolean;
    /** A scene extension's WGSL slots (../sceneExtension.ts). */
    ext?: WebGPUSceneShaders;
    /** Emits the depth entries instead of the scene ones; needs `ext.depth`. */
    depth?: boolean;
}

export function createActorShaderModule(
    device: GPUDevice,
    options: ActorShaderOptions,
): GPUShaderModule {
    const ext = options.ext;
    const depth = !!options.depth && !!ext?.depth;
    const outputs = `
struct ActorVertexOutput {
    @builtin(position) position: vec4<f32>,
    @location(0) v_color: vec4<f32>,
    @location(1) v_texCoord: vec2<f32>,
    @location(2) @interpolate(flat) v_texId: u32,
    @location(3) @interpolate(flat) v_alphaCutOff: f32,
    @location(4) v_fogAmount: f32,
    // How far under the water's surface (npc and gfx; 0 otherwise), just above the extensions'
    // locations (5 to 11).
    @location(12) v_waterDepth: f32,
    // Screen-space (noperspective) like the native rasteriser.
    @location(13) @interpolate(linear, centroid) v_hsl: f32,
    @location(14) @interpolate(flat) v_visualHueShift: f32,
    // The fade sits at the last location, clear of the extensions'.
    @location(15) @interpolate(flat) v_transparency: f32,${ext?.actor.varyings ?? ""}
};

struct DepthVertexOutput {
    @builtin(position) position: vec4<f32>,
    @location(0) v_color: vec4<f32>,
    @location(1) v_texCoord: vec2<f32>,
    @location(2) @interpolate(flat) v_texId: u32,
    @location(3) @interpolate(flat) v_terrain: u32,
${ext?.actor.depthVaryings ?? ""}
};
`;
    const entries = depth
        ? ACTOR_KINDS.map(kind => depthVertexEntry(kind, ext)).join("") + ext!.depth!(options.alpha)
        : ACTOR_KINDS.map((kind) => sceneVertexEntry(kind, options.alpha, ext)).join("");
    const code =
        (ext?.actor.declarations ?? "") +
        ACTOR_COMMON_WGSL +
        outputs +
        fragmentWgsl(options.alpha, ext) +
        (depth || ext ? "" : ACTOR_MASK_WGSL) +
        entries;
    return device.createShaderModule({
        code,
        label: `actor${options.alpha ? "-alpha" : ""}${ext ? "-ext" : ""}${depth ? "-depth" : ""}`,
    });
}
