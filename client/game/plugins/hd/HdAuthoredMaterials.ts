import { FloatUtil } from "../../../common/utils/FloatUtil";
import { clamp } from "../../../common/utils/MathUtil";
import type { Model } from "../../../rs/model/Model";
import { firstHdColorOverride, type HdColorOverride } from "./HdFaceOverrides";

// UV equations follow RLHD 828a758. See textures/LICENSE-117HD.txt.
const TILE_SIZE = 128;
const ANGLE_TO_RADIANS = 2 * Math.PI / 2048;
const NO_AUTHORED_MATERIAL = 0;

const modelUvAxes = {
    MODEL_XY: [0, 1, 0],
    MODEL_XY_MIRROR_A: [0, 1, 1],
    MODEL_XY_MIRROR_B: [0, 1, 2],
    MODEL_XZ: [0, 2, 0],
    MODEL_XZ_MIRROR_A: [0, 2, 1],
    MODEL_XZ_MIRROR_B: [0, 2, 2],
    MODEL_YZ: [1, 2, 0],
    MODEL_YZ_MIRROR_A: [1, 2, 1],
    MODEL_YZ_MIRROR_B: [1, 2, 2],
} as const;

export type HdUvType =
    | "VANILLA" | "GEOMETRY" | "BOX"
    | "WORLD_XY" | "WORLD_XZ" | "WORLD_YZ"
    | keyof typeof modelUvAxes;

export type HdAuthoredMaterialRule = readonly [
    baseMaterial: number, textureMaterial: number, uvType: HdUvType, uvScale: number,
    uvOrientation: number, uvOrientationX: number, uvOrientationY: number, uvOrientationZ: number,
    retainVanillaUvs: boolean, forceMaterialChanges: boolean,
];

export type HdAuthoredMaterialProfile = readonly [
    base: HdAuthoredMaterialRule,
    colors: readonly HdColorOverride<HdAuthoredMaterialRule>[],
    textures: Readonly<Record<number, HdAuthoredMaterialRule>>,
    customUvs?: readonly number[] | null,
    orderedFaces?: readonly (HdAuthoredMaterialRule | null)[] | null,
    stockUvMaterial?: number,
];

export interface HdSelectedFaceMaterial {
    /** Nonzero slot in the authored section of the material lookup. */
    slot: number;
    uvType: HdUvType;
    uvScale: number;
    uvOrientation: number;
    uvOrientationX: number;
    uvOrientationY: number;
    uvOrientationZ: number;
    customUvs?: readonly number[];
}

/** Face rules take precedence over texture and color matching. */
export function selectHdMaterialFromProfile(
    profile: HdAuthoredMaterialProfile | undefined,
    stockTextureIndex: number,
    textureId: number,
    sourceHsl: number,
    opacity: number,
    faceIndex: number,
    faceCount: number,
): HdSelectedFaceMaterial | undefined {
    if (!profile) return undefined;
    const [base, colors, textures, authoredUvs, orderedFaces, stockUvMaterial] = profile;
    const hasStockTexture = textureId >= 0;
    const customUvs = authoredUvs?.length === faceCount * 6 ? authoredUvs : undefined;

    const perFace = orderedFaces?.[faceIndex];
    let rule = perFace ?? base;
    let slot: number;
    if (perFace) {
        slot = perFace[0];
    } else if (hasStockTexture) {
        if (base[1] !== NO_AUTHORED_MATERIAL) {
            slot = base[1];
        } else {
            const replacement = textures[textureId];
            if (replacement) {
                rule = replacement;
                slot = replacement[1];
            } else {
                // The lookup retains the stock texture and changes only its projection.
                if (stockTextureIndex < 0 || (!customUvs && (base[8] || base[2] === "VANILLA"))) return undefined;
                slot = stockUvMaterial ?? NO_AUTHORED_MATERIAL;
            }
        }
    } else {
        if (colors.length) rule = firstHdColorOverride(colors, sourceHsl & 0xffff, opacity) ?? base;
        slot = rule[0];
    }

    if (slot === NO_AUTHORED_MATERIAL) return undefined;
    const [, , authoredUv, uvScale, uvOrientation, uvX, uvY, uvZ, retainVanillaUvs] = rule;
    const uvType = customUvs ? "GEOMETRY"
        : hasStockTexture && retainVanillaUvs ? "VANILLA"
        : !hasStockTexture && authoredUv === "VANILLA" ? "GEOMETRY" : authoredUv;
    return {
        slot, uvType, uvScale, uvOrientation,
        uvOrientationX: uvX || uvOrientation, uvOrientationY: uvY || uvOrientation,
        uvOrientationZ: uvZ || uvOrientation,
        customUvs,
    };
}

const GEOMETRY_UVS = new Float32Array([0, 0, 1, 0, 0, 1]);
// Model positions are read synchronously in the same worker that packs the vertices.
const projectionVertices = new Float64Array(9);

function copyFaceUvs(out: Float32Array, source: ArrayLike<number>, start: number): void {
    for (let i = 0; i < 6; i++) out[i] = source[start + i];
}

function projectModelCorners(model: Model, face: number, orientation: number, scale: number): void {
    const radians = orientation * ANGLE_TO_RADIANS;
    const sin = Math.sin(radians), cos = Math.cos(radians);
    const { indices1, indices2, indices3, verticesX, verticesY, verticesZ } = model;
    for (let corner = 0; corner < 3; corner++) {
        const vertex = corner === 0 ? indices1[face] : corner === 1 ? indices2[face] : indices3[face];
        const x = verticesX[vertex], z = verticesZ[vertex];
        const offset = corner * 3;
        projectionVertices[offset] = ((x * cos - z * sin) / TILE_SIZE + 0.5) / scale;
        projectionVertices[offset + 1] = (verticesY[vertex] / TILE_SIZE + 0.5) / scale;
        projectionVertices[offset + 2] = ((x * sin + z * cos) / TILE_SIZE + 0.5) / scale;
    }
}

function boxProjection(selection: HdSelectedFaceMaterial): readonly [u: number, v: number, flipU: number, angle: number] {
    const p = projectionVertices;
    const aX = p[3] - p[0], aY = p[4] - p[1], aZ = p[5] - p[2];
    const bX = p[6] - p[0], bY = p[7] - p[1], bZ = p[8] - p[2];
    const nx = aY * bZ - aZ * bY, ny = aZ * bX - aX * bZ, nz = aX * bY - aY * bX;
    const x = Math.abs(nx), y = Math.abs(ny), z = Math.abs(nz);
    if (x > y && x > z) return [2, 1, -Math.sign(nx), selection.uvOrientationX];
    if (y > x && y > z) return [0, 2, -Math.sign(ny), selection.uvOrientationY];
    return [0, 1, Math.sign(nz), selection.uvOrientationZ];
}

/** Write model-local UV pairs for a face. WORLD modes use the final world position instead. */
export function fillHdFaceUvs(
    out: Float32Array,
    selection: HdSelectedFaceMaterial,
    model: Model,
    face: number,
    bakedOrientation = model.hdUvOrientation,
): void {
    const { uvType, customUvs } = selection;
    const start = face * 6;
    if (customUvs) {
        copyFaceUvs(out, customUvs, start);
    } else if (uvType === "GEOMETRY" || uvType === "VANILLA") {
        const mapping = model.textureCoords?.[face] ?? -1;
        const vanillaUvs = uvType === "VANILLA" && mapping !== -1 ? model.uvs : undefined;
        copyFaceUvs(out, vanillaUvs ?? GEOMETRY_UVS, vanillaUvs ? start : 0);
    } else if (uvType === "WORLD_XY" || uvType === "WORLD_XZ" || uvType === "WORLD_YZ") {
        out.fill(0, 0, 6);
    } else {
        projectHdFaceUvs(out, selection, uvType, model, face, bakedOrientation);
    }
}

function projectHdFaceUvs(
    out: Float32Array,
    selection: HdSelectedFaceMaterial,
    uvType: "BOX" | keyof typeof modelUvAxes,
    model: Model,
    face: number,
    bakedOrientation: number,
): void {
    projectModelCorners(model, face, bakedOrientation, selection.uvScale);
    let uAxis: number, vAxis: number, mirror = 0, flipU = 1, angle = selection.uvOrientation;
    if (uvType === "BOX") {
        [uAxis, vAxis, flipU, angle] = boxProjection(selection);
    } else {
        [uAxis, vAxis, mirror] = modelUvAxes[uvType];
    }
    const radians = angle * ANGLE_TO_RADIANS;
    const sin = Math.sin(radians), cos = Math.cos(radians);
    for (let corner = 0; corner < 3; corner++) {
        let u = projectionVertices[corner * 3 + uAxis] * flipU;
        let v = projectionVertices[corner * 3 + vAxis];
        if (mirror === 2) v = 1 - v;
        if (mirror !== 0 && u < v) [u, v] = [v, u];
        u -= 0.5;
        v -= 0.5;
        out[corner * 2] = u * cos - v * sin + 0.5;
        out[corner * 2 + 1] = u * sin + v * cos + 0.5;
    }
}

/** Translate the whole triangle by a repeated texture period before packing. */
export function fitHdFaceUvsForPacking(uvs: Float32Array): void {
    for (let axis = 0; axis < 2; axis++) {
        const min = Math.min(uvs[axis], uvs[axis + 2], uvs[axis + 4]);
        const max = Math.max(uvs[axis], uvs[axis + 2], uvs[axis + 4]);
        if (min >= -15.984375 && max <= 16) continue;
        const offset = Math.round((min + max) / 2);
        for (let corner = axis; corner < 6; corner += 2) uvs[corner] -= offset;
    }
}

export function packHdAuthoredVertex(slot: number, u: number, v: number): number {
    const packedU = clamp(FloatUtil.packFloat11(u), 0, 0x7ff);
    const packedV = clamp(FloatUtil.packFloat11(v), 0, 0x7ff);
    return ((slot << 22) | (packedV << 11) | packedU) >>> 0;
}
