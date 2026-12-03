import { clamp } from "../../../common/utils/MathUtil";
import type { Model } from "../../../rs/model/Model";
import { firstHdColorOverride, type HdColorOverride } from "./HdFaceOverrides";
import { HD_FULL_UNLIT_HSL } from "./HdModelShading";
import authored from "./tzHaarReskin.json";

// The RLHD 828a758e model overrides and the gradient in ProceduralGenerator.
type ReskinRule = readonly [ids: readonly number[], mode: number, colors: readonly HdColorOverride[]];
const rules = authored as unknown as readonly ReskinRule[];
const profileByLoc = new Map(rules.flatMap(([ids], index) => ids.map(id => [id, index] as const)));

export function hdTzHaarProfileIndex(id: number): number {
    return profileByLoc.get(id) ?? -1;
}

const GRADIENT = 1;
const HUE_SHIFT = 2;
const GRADIENT_START = 3;
const LAST_VARIANT = GRADIENT_START + 16;

/** Faces with an authored child override use that override's own recolor mode. */
export function hdTzHaarFaceVariant(profile: number, model: Model, face: number, a: number, b: number, c: number): number {
    const [, base, colors] = rules[profile];
    const opacity = 255 - ((model.faceAlphas?.[face] ?? 0) & 255);
    const mode = firstHdColorOverride(colors, a & 0xffff, opacity) ?? base;
    if (mode !== GRADIENT || Math.min(a & 127, b & 127, c & 127) >= 20) return mode;

    // The gradient uses model-local Y, independent of the loc's placed height.
    const y = model.contourVerticesY ?? model.verticesY;
    const height = (y[model.indices1[face]] + y[model.indices2[face]] + y[model.indices3[face]]) / 3;
    return GRADIENT_START + Math.round(16 * clamp((height + 200) / 200, 0, 1));
}

export const HD_TZHAAR_FACE_UV_TAG = 0x400;
const COMPACT_COLOR_START = 0x190000;

// Preserve either form of the original model color beside the alternate palette.
// The gap between full and compact encodings excludes the raw zero-UV value (0x180000).
export function packHdTzHaarColor(original: number, variant: number): number {
    return original & HD_FULL_UNLIT_HSL ? (variant << 16) | (original & 0xffff)
        : (COMPACT_COLOR_START + (variant << 14)) | (original & 0x3fff);
}

export const HD_TZHAAR_COLOR_GLSL = `
bool hdHasTzHaarColor(uvec3 vertex, uint color) {
    return (vertex.y >> 31u) == 0u && (vertex.x & 0x600u) == ${HD_TZHAAR_FACE_UV_TAG}u &&
        ((color >> 16u) <= ${LAST_VARIANT}u || color >= ${COMPACT_COLOR_START}u);
}
uint hdTzHaarModelColor(uint color) {
    return color >= ${COMPACT_COLOR_START}u ? color & 0x3fffu : (color & 0xffffu) | ${HD_FULL_UNLIT_HSL}u;
}
int hdTzHaarHsl(uint color, int hsl) {
    uint variant = color >= ${COMPACT_COLOR_START}u ? (color - ${COMPACT_COLOR_START}u) >> 14u : color >> 16u;
    if (variant >= ${GRADIENT_START}u) return (3 << 10) | (4 << 7) | (10 + int(variant - ${GRADIENT_START}u));
    return (7 << 10) | (hsl & 0x380) | ((hsl & 127) + int(variant == ${HUE_SHIFT}u));
}
`;

export const HD_TZHAAR_COLOR_WGSL = `
fn hdHasTzHaarColor(vertex: vec3<u32>, color: u32) -> bool {
    return (vertex.y >> 31u) == 0u && (vertex.x & 0x600u) == ${HD_TZHAAR_FACE_UV_TAG}u &&
        ((color >> 16u) <= ${LAST_VARIANT}u || color >= ${COMPACT_COLOR_START}u);
}
fn hdTzHaarModelColor(color: u32) -> u32 {
    return select((color & 0xffffu) | ${HD_FULL_UNLIT_HSL}u, color & 0x3fffu, color >= ${COMPACT_COLOR_START}u);
}
fn hdTzHaarHsl(color: u32, hsl: i32) -> i32 {
    let variant = select(color >> 16u, (color - ${COMPACT_COLOR_START}u) >> 14u, color >= ${COMPACT_COLOR_START}u);
    if (variant >= ${GRADIENT_START}u) { return (3 << 10u) | (4 << 7u) | (10 + i32(variant - ${GRADIENT_START}u)); }
    return (7 << 10u) | (hsl & 0x380) | ((hsl & 127) + i32(variant == ${HUE_SHIFT}u));
}
`;
