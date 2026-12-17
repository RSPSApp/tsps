import type { Model } from "../../../rs/model/Model";
import { HD_FACE_BAKED_SHADOW, HD_FACE_PREFER_PVM_CASTER, HD_FACE_PRESERVE_SHADING, HD_FACE_RIPPLE } from "./HdFaceOverrides";

export const HD_SHADING_MODES = { DEFAULT: 0, VANILLA: 1, NONE: 2, UNLIT: 3 } as const;
export type HdShadingMode = keyof typeof HD_SHADING_MODES;

const MAX_UNDO_LIGHTNESS = [127, 61, 59, 57, 56, 56, 55, 55];
export const HD_LEGACY_GREY_COLORS = 4;
const HD_HIDE_RIPPLES = 8;
const HD_HIDE_BAKED_SHADOWS = 16;
const HD_PREFER_PVM_SHADOWS = 32;
export const HD_FULL_UNLIT_HSL = 1 << 16;
export const HD_LIGHT_SOURCE_FACE = 1 << 17;
const HD_MODEL_RIPPLE = 1 << 18;
const HD_MODEL_BAKED_SHADOW = 1 << 19;
const HD_MODEL_PRESERVE_SHADING = 1 << 20;
const HD_ACTOR_RIPPLE = 1 << 30;
const HD_ACTOR_PVM_CASTER = 2 ** 31;

export function hdModelShadingSettings(options: {
    shadingMode: HdShadingMode;
    legacyGreyColors: boolean;
    hideVanillaWaterEffects: boolean;
    vanillaShadowMode: "SHOW" | "SHOW_IN_PVM" | "PREFER_IN_PVM";
}): number {
    return HD_SHADING_MODES[options.shadingMode] |
        (options.legacyGreyColors ? HD_LEGACY_GREY_COLORS : 0) |
        (options.hideVanillaWaterEffects ? HD_HIDE_RIPPLES : 0) |
        (options.vanillaShadowMode !== "SHOW" ? HD_HIDE_BAKED_SHADOWS : 0) |
        (options.vanillaShadowMode === "PREFER_IN_PVM" ? HD_PREFER_PVM_SHADOWS : 0);
}

export function packHdActorFaceFlags(flags: number): number {
    return (flags & HD_FACE_RIPPLE ? HD_ACTOR_RIPPLE : 0) |
        (flags & HD_FACE_PREFER_PVM_CASTER ? HD_ACTOR_PVM_CASTER : 0);
}

/** 117HD's inverse-lighting approximation, using the source triangle normal. */
export function hdFaceShadeCorrection(model: Model, a: number, b: number, c: number): number {
    const { verticesX: x, verticesY: y, verticesZ: z } = model;
    const abX = x[b] - x[a], abY = y[b] - y[a], abZ = z[b] - z[a];
    const acX = x[c] - x[a], acY = y[c] - y[a], acZ = z[c] - z[a];
    const nx = abY * acZ - abZ * acY;
    const ny = abZ * acX - abX * acZ;
    const nz = abX * acY - abY * acX;
    const length = Math.sqrt(nx * nx + ny * ny + nz * nz);
    return length > 0 ? Math.max(0, (nx + ny + nz) / (Math.sqrt(3) * length)) : 0;
}

export function packHdModelColor(baked: number, unlit: number, correction: number, emitter: boolean, authored = 0): number {
    const flags = (emitter ? HD_LIGHT_SOURCE_FACE : 0) |
        (authored & HD_FACE_RIPPLE ? HD_MODEL_RIPPLE : 0) |
        (authored & HD_FACE_BAKED_SHADOW ? HD_MODEL_BAKED_SHADOW : 0) |
        (authored & HD_FACE_PRESERVE_SHADING ? HD_MODEL_PRESERVE_SHADING : 0);
    // Normally shading changes lightness alone. Keep the full raw color when the
    // model's render type or an override also changes the hue or saturation.
    if ((baked & 0xff80) !== (unlit & 0xff80)) return flags | HD_FULL_UNLIT_HSL | unlit;
    const lightness = baked & 127;
    const adjustment = 10 - lightness + Math.max(0, lightness - 3) * 3;
    const corrected = Math.min(MAX_UNDO_LIGHTNESS[(baked >> 7) & 7],
        lightness + Math.trunc(adjustment * correction));
    return flags | (corrected << 7) | (unlit & 127);
}

export const HD_MODEL_COLOR_GLSL = `
bool hdHasModelColor(uvec3 vertex) {
    return (vertex.y >> 31u) == 0u && (vertex.x & 0x600u) != 0x400u;
}
uint hdModelColorData(uvec3 vertex) {
    uint u = ((vertex.x >> 11u) & 63u) | ((vertex.z & 31u) << 6u);
    return (u << 9u) | (vertex.x & 511u) | ((vertex.z & 32u) << 15u);
}
bool hdPreserveModelShading(uvec3 vertex) {
    return hdHasModelColor(vertex) && (hdModelColorData(vertex) & ${HD_MODEL_PRESERVE_SHADING}u) != 0u;
}
bool hdHideModelFace(uvec3 vertex, uint actorFlags, int settings, bool shadowPass) {
    uint data = hdHasModelColor(vertex) ? hdModelColorData(vertex) : 0u;
    bool bakedShadow = (data & ${HD_MODEL_BAKED_SHADOW}u) != 0u;
    bool ripple = (data & ${HD_MODEL_RIPPLE}u) != 0u || (actorFlags & ${HD_ACTOR_RIPPLE}u) != 0u;
    return (bakedShadow && (settings & ${HD_HIDE_BAKED_SHADOWS}) != 0) ||
        (ripple && (settings & ${HD_HIDE_RIPPLES}) != 0) ||
        (shadowPass && (actorFlags & ${HD_ACTOR_PVM_CASTER}u) != 0u && (settings & ${HD_PREFER_PVM_SHADOWS}) != 0);
}
int hdModelHsl(uint data, int baked, int settings) {
    int mode = settings & 3;
    bool fullUnlit = (data & ${HD_FULL_UNLIT_HSL}u) != 0u;
    if (mode == ${HD_SHADING_MODES.DEFAULT}) {
        if ((data & ${HD_MODEL_PRESERVE_SHADING}u) != 0u) return baked;
        int lightness = fullUnlit ? baked & 127 : int((data >> 7u) & 127u);
        if ((settings & ${HD_LEGACY_GREY_COLORS}) != 0) lightness = min(lightness, 55);
        return (baked & 0xff80) | lightness;
    }
    return fullUnlit ? int(data & 0xffffu) : (baked & 0xff80) | int(data & 127u);
}
int hdUndoActorShading(int baked, vec3 normal, int settings) {
    const int maxLightness[8] = int[8](${MAX_UNDO_LIGHTNESS.join(", ")});
    int lightness = baked & 127;
    int adjustment = 10 - lightness + max(0, lightness - 3) * 3;
    int cap = (settings & ${HD_LEGACY_GREY_COLORS}) != 0 ? 55 : maxLightness[(baked >> 7) & 7];
    int corrected = min(cap,
        lightness + int(float(adjustment) * max(0.0, dot(normal, vec3(0.57735026)))));
    return (baked & 0xff80) | corrected;
}
`;

export const HD_MODEL_COLOR_WGSL = `
fn hdHasModelColor(vertex: vec3<u32>) -> bool {
    return (vertex.y >> 31u) == 0u && (vertex.x & 0x600u) != 0x400u;
}
fn hdModelColorData(vertex: vec3<u32>) -> u32 {
    let u = ((vertex.x >> 11u) & 63u) | ((vertex.z & 31u) << 6u);
    return (u << 9u) | (vertex.x & 511u) | ((vertex.z & 32u) << 15u);
}
fn hdPreserveModelShading(vertex: vec3<u32>) -> bool {
    return hdHasModelColor(vertex) && (hdModelColorData(vertex) & ${HD_MODEL_PRESERVE_SHADING}u) != 0u;
}
fn hdHideModelFace(vertex: vec3<u32>, actorFlags: u32, settings: i32, shadowPass: bool) -> bool {
    let data = select(0u, hdModelColorData(vertex), hdHasModelColor(vertex));
    let bakedShadow = (data & ${HD_MODEL_BAKED_SHADOW}u) != 0u;
    let ripple = (data & ${HD_MODEL_RIPPLE}u) != 0u || (actorFlags & ${HD_ACTOR_RIPPLE}u) != 0u;
    return (bakedShadow && (settings & ${HD_HIDE_BAKED_SHADOWS}) != 0) ||
        (ripple && (settings & ${HD_HIDE_RIPPLES}) != 0) ||
        (shadowPass && (actorFlags & ${HD_ACTOR_PVM_CASTER}u) != 0u && (settings & ${HD_PREFER_PVM_SHADOWS}) != 0);
}
fn hdModelHsl(data: u32, baked: i32, settings: i32) -> i32 {
    let mode = settings & 3;
    let fullUnlit = (data & ${HD_FULL_UNLIT_HSL}u) != 0u;
    if (mode == ${HD_SHADING_MODES.DEFAULT}) {
        if ((data & ${HD_MODEL_PRESERVE_SHADING}u) != 0u) { return baked; }
        var lightness = select(i32((data >> 7u) & 127u), baked & 127, fullUnlit);
        if ((settings & ${HD_LEGACY_GREY_COLORS}) != 0) { lightness = min(lightness, 55); }
        return (baked & 0xff80) | lightness;
    }
    return select((baked & 0xff80) | i32(data & 127u), i32(data & 0xffffu), fullUnlit);
}
fn hdUndoActorShading(baked: i32, normal: vec3<f32>, settings: i32) -> i32 {
    let maxLightness = array<i32, 8>(${MAX_UNDO_LIGHTNESS.join(", ")});
    let lightness = baked & 127;
    let adjustment = 10 - lightness + max(0, lightness - 3) * 3;
    let cap = select(maxLightness[(baked >> 7) & 7], 55, (settings & ${HD_LEGACY_GREY_COLORS}) != 0);
    let corrected = min(cap,
        lightness + i32(f32(adjustment) * max(0.0, dot(normal, vec3<f32>(0.57735026)))));
    return (baked & 0xff80) | corrected;
}
`;
