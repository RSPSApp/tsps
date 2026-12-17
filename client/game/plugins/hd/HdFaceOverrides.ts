import type { Model } from "../../../rs/model/Model";
import { resolveInstanceSourceTile } from "../../../common/instance/InstanceTypes";
import type { HdAuthoredMaterialProfile } from "./HdAuthoredMaterials";
import overrides from "./hdFaceOverrides.json";

// RLHD 828a758, BSD-2-Clause. See textures/LICENSE-117HD.txt.
export const HD_FACE_RIPPLE = 1;
export const HD_FACE_BAKED_SHADOW = 2;
export const HD_FACE_PREFER_PVM_CASTER = 4;
export const HD_FACE_PRESERVE_SHADING = 8;
export const HD_FACE_FLAT_NORMALS = 16;
const HD_MODEL_HIDDEN = 1 << 5;
export const HD_FACE_DOUBLE_SIDED = 1 << 6;
export const HD_LOC_HIDDEN = 0x1000;
export const HD_LOC_HIDE_EXCEPT_WINTER = 0x0800;

export type HdModelKind = "loc" | "npc" | "gfx" | "projectile";

type Comparison = readonly [field: number, operator: number, value: number];
export type HdColorOverride<T = number> = readonly [result: T, alternatives: readonly (readonly Comparison[])[]];
type FaceProfile = readonly [
    flags: number,
    colors: readonly HdColorOverride[],
    material?: HdAuthoredMaterialProfile,
];
type AreaBounds = readonly [minX: number, minY: number, maxX: number, maxY: number, minPlane: number, maxPlane: number];
type AreaProfile = readonly [boundsIndex: number, profile: number];
type AreaProfiles = Readonly<Record<HdModelKind, Readonly<Record<number, readonly AreaProfile[]>>>>;

const profiles = overrides.profiles as unknown as readonly FaceProfile[];
const models = overrides.models as Readonly<Record<HdModelKind, Readonly<Record<number, number>>>>;
const areas = overrides.areas as unknown as AreaProfiles;
const areaBounds = overrides.areaBounds as unknown as readonly (readonly AreaBounds[])[];
const winterLocs = new Set(overrides.winterLocs);

function profileFor(kind: HdModelKind, id: number): FaceProfile | undefined {
    return profiles[models[kind][id]];
}

export function hdAuthoredModelFlags(kind: HdModelKind, id: number): number {
    return profileFor(kind, id)?.[0] ?? 0;
}

/** Use the profile index to keep different authored rules out of a shared mesh. */
export function hdAuthoredFaceProfileIndex(kind: HdModelKind, id: number): number {
    return models[kind][id] ?? -1;
}

export function hdAuthoredMaterialProfile(profileIndex: number): HdAuthoredMaterialProfile | undefined {
    return profiles[profileIndex]?.[2];
}

const authoredStockTextures = overrides.stockTextures as Readonly<Record<number, readonly number[] | undefined>>;
const authoredTransparentMaterials = new Set(overrides.transparentMaterials);
const authoredDoubleSidedMaterials = new Set(overrides.doubleSidedMaterials);
const doubleSidedStockTextures = new Set(overrides.doubleSidedTextures);

export function hdAuthoredMaterialTransparent(slotId: number): boolean {
    return authoredTransparentMaterials.has(slotId);
}

export function hdAuthoredMaterialDoubleSided(slotId: number): boolean {
    return authoredDoubleSidedMaterials.has(slotId);
}

export function hdStockTextureDoubleSided(textureId: number): boolean {
    return doubleSidedStockTextures.has(textureId);
}

export function hdFaceProfileCanBeDoubleSided(profileIndex: number): boolean {
    const profile = profiles[profileIndex];
    if (!profile) return false;
    const [flags, colors] = profile;
    return (flags & HD_FACE_DOUBLE_SIDED) !== 0 ||
        colors.some(([flags]) => (flags & HD_FACE_DOUBLE_SIDED) !== 0);
}

export function hdAuthoredStockTextures(slot: number): readonly number[] | undefined {
    return authoredStockTextures[slot];
}

export function hdLocVisibilityFlags(id: number, profileIndex = hdAuthoredFaceProfileIndex("loc", id)): number {
    if (!((profiles[profileIndex]?.[0] ?? 0) & HD_MODEL_HIDDEN)) return 0;
    return HD_LOC_HIDDEN | (winterLocs.has(id) ? HD_LOC_HIDE_EXCEPT_WINTER : 0);
}

export function hasHdFaceScopes(kind: HdModelKind, id: number): boolean {
    return areas[kind][id] !== undefined;
}

/** The first matching scope supplies the whole profile, including an explicitly neutral one. */
export function resolveHdFaceProfile(kind: HdModelKind, id: number, x: number, y: number, plane: number): number {
    const matching = areas[kind][id]?.find(([boundsIndex]) =>
        areaBounds[boundsIndex].some(([minX, minY, maxX, maxY, minPlane, maxPlane]) =>
            x >= minX && x <= maxX && y >= minY && y <= maxY && plane >= minPlane && plane <= maxPlane));
    return matching?.[1] ?? hdAuthoredFaceProfileIndex(kind, id);
}

export function resolveHdLocFaceProfile(id: number, x: number, y: number, plane: number): number {
    return resolveHdFaceProfile("loc", id, x, y, plane);
}

export type HdLocFaceProfileResolver = (id: number, localX: number, localY: number, originalPlane: number) => number;

export function createHdLocFaceProfileResolver(
    baseX: number,
    baseY: number,
    templateChunks?: number[][][],
): HdLocFaceProfileResolver {
    if (!templateChunks) return (id, x, y, plane) => resolveHdLocFaceProfile(id, baseX + x, baseY + y, plane);
    return (id, x, y, plane) => {
        const source = hasHdFaceScopes("loc", id) && resolveInstanceSourceTile(templateChunks, x, y, plane);
        return source ? resolveHdLocFaceProfile(id, ...source) : hdAuthoredFaceProfileIndex("loc", id);
    };
}

export function firstHdColorOverride<T>(colors: readonly HdColorOverride<T>[], hsl: number, alpha: number): T | undefined {
    const values = [alpha, hsl >> 10 & 63, hsl >> 7 & 7, hsl & 127, alpha << 16 | hsl, hsl];
    for (const [result, alternatives] of colors) {
        const matches = alternatives.some(conditions => conditions.every(([field, operator, value]) => {
            const input = values[field];
            switch (operator) {
                case 0: return input === value;
                case 1: return input !== value;
                case 2: return input < value;
                case 3: return input <= value;
                case 4: return input > value;
                case 5: return input >= value;
                default: return false;
            }
        }));
        if (matches) return result;
    }
}

/** RLHD identifies a baked shadow by its transparency, local height and flat, untextured geometry. */
export function hdIsBakedGroundShading(model: Model, face: number): boolean {
    if (((model.faceAlphas?.[face] ?? 0) & 255) <= 100 || (model.faceTextures?.[face] ?? -1) !== -1) return false;
    const y = model.verticesY;
    const height = y[model.indices1[face]];
    return height >= -8 && height === y[model.indices2[face]] && height === y[model.indices3[face]];
}

export function hdAuthoredFaceFlags(
    kind: HdModelKind, id: number, model: Model, face: number, sourceHsl: number, alpha?: number,
): number {
    return hdFaceFlagsForProfile(hdAuthoredFaceProfileIndex(kind, id), model, face, sourceHsl, alpha);
}

export function hdFaceFlagsForProfile(
    profileIndex: number, model: Model, face: number, sourceHsl: number, alpha?: number,
): number {
    const profile = profiles[profileIndex];
    if (!profile) return 0;
    const [base, colors] = profile;
    const untextured = (model.faceTextures?.[face] ?? -1) === -1;
    const opacity = alpha ?? (255 - ((model.faceAlphas?.[face] ?? 0) & 255));
    let flags = base;
    if (untextured && colors.length) {
        flags = firstHdColorOverride(colors, sourceHsl & 65535, opacity) ?? base;
    }
    flags |= base & HD_FACE_PREFER_PVM_CASTER;
    if (flags & HD_FACE_BAKED_SHADOW && !hdIsBakedGroundShading(model, face)) flags &= ~HD_FACE_BAKED_SHADOW;
    return flags;
}
